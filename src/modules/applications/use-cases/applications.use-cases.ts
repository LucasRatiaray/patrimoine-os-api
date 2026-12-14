import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  IsNull,
  QueryFailedError,
  Repository,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';
import { MailService } from '../../../core/mail/mail.service';
import { NotificationType } from '../../notifications/entities/notification.entity';
import { PushNotificationService } from '../../notifications/services/push-notification.service';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import {
  ALLOWED_FILE_TYPES,
  detectFileType,
  sanitizeFileName,
  type AllowedMimeType,
} from '../../../core/storage/file-type';
import { err, ok, type Result } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User, UserRole } from '../../users/entities/user.entity';
import type {
  SubmitApplicationDto,
  UpdateApplicationStatusDto,
} from '../dto/application.dto';
import { ApplicationDocument } from '../entities/application-document.entity';
import {
  ApplicationDocumentCategory,
  ApplicationStatus,
  REQUIRED_DOCUMENT_CATEGORIES,
} from '../entities/application.enums';
import { RentalApplication } from '../entities/rental-application.entity';

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const WITH_DETAILS = { property: true, documents: true } as const;

/** Fichier reçu (sous-ensemble de `Express.Multer.File`). */
export interface UploadedDocument {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export type DocumentsByCategory = Partial<
  Record<ApplicationDocumentCategory, UploadedDocument[]>
>;

export type ApplicationNotFound = { code: 'APPLICATION_NOT_FOUND' };

export type SubmitApplicationError =
  | { code: 'LISTING_NOT_FOUND' }
  | { code: 'ALREADY_APPLIED' }
  | { code: 'MISSING_DOCUMENT'; category: ApplicationDocumentCategory }
  | { code: 'UNSUPPORTED_FILE_TYPE'; fileName: string };

export type UpdateApplicationError =
  | ApplicationNotFound
  | { code: 'APPLICATION_CLOSED' }
  | { code: 'TRANSITION_NOT_ALLOWED' }
  | { code: 'PROPERTY_NOT_AVAILABLE' };

const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: string } | undefined)?.code === '23505';

/** Annonces : biens libres que leur propriétaire a publiés. */
@Injectable()
export class ListListingsUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  execute(): Promise<Property[]> {
    return this.properties.find({
      where: { listed: true, status: PropertyStatus.Vacant },
      relations: { owner: true, files: true },
      order: { createdAt: 'DESC', files: { createdAt: 'ASC' } },
    });
  }
}

/**
 * Périmètre visible : le propriétaire voit les dossiers reçus sur ses biens,
 * le candidat ses propres dossiers.
 */
function scopeFor(
  user: AuthenticatedUser,
): FindOptionsWhere<RentalApplication> | null {
  if (user.role === UserRole.Owner) return { ownerId: user.id };
  if (user.role === UserRole.Tenant) return { applicantId: user.id };
  return null;
}

@Injectable()
export class ListApplicationsUseCase {
  constructor(
    @InjectRepository(RentalApplication)
    private readonly applications: Repository<RentalApplication>,
  ) {}

  async execute(user: AuthenticatedUser): Promise<RentalApplication[]> {
    const where = scopeFor(user);
    if (where === null) return [];
    return this.applications.find({
      where,
      relations: WITH_DETAILS,
      withDeleted: true,
      order: { createdAt: 'DESC' },
    });
  }
}

@Injectable()
export class GetApplicationUseCase {
  constructor(
    @InjectRepository(RentalApplication)
    private readonly applications: Repository<RentalApplication>,
  ) {}

  async execute(
    user: AuthenticatedUser,
    id: string,
  ): Promise<Result<RentalApplication, ApplicationNotFound>> {
    const where = scopeFor(user);
    const application =
      where === null
        ? null
        : await this.applications.findOne({
            where: { ...where, id },
            relations: WITH_DETAILS,
            withDeleted: true,
          });
    return application === null
      ? err({ code: 'APPLICATION_NOT_FOUND' })
      : ok(application);
  }
}

@Injectable()
export class SubmitApplicationUseCase {
  private readonly logger = new Logger(SubmitApplicationUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorageService,
    private readonly mail: MailService,
    private readonly notifications: PushNotificationService,
  ) {}

  /**
   * Le candidat dépose son dossier sur une annonce publiée. Pièce d'identité et
   * justificatif de domicile sont obligatoires ; le type des fichiers est
   * vérifié sur leur contenu.
   */
  async execute(
    userId: string,
    dto: SubmitApplicationDto,
    files: DocumentsByCategory,
  ): Promise<Result<string, SubmitApplicationError>> {
    for (const category of REQUIRED_DOCUMENT_CATEGORIES) {
      if (!files[category]?.length) {
        return err({ code: 'MISSING_DOCUMENT', category });
      }
    }

    const documents: {
      category: ApplicationDocumentCategory;
      file: UploadedDocument;
      name: string;
      mimeType: AllowedMimeType;
    }[] = [];
    for (const category of Object.values(ApplicationDocumentCategory)) {
      const file = files[category]?.[0];
      if (!file) continue;
      const name = sanitizeFileName(file.originalname);
      const mimeType = detectFileType(file.buffer);
      if (mimeType === null) {
        return err({ code: 'UNSUPPORTED_FILE_TYPE', fileName: name });
      }
      documents.push({ category, file, name, mimeType });
    }

    const property = await this.dataSource.getRepository(Property).findOne({
      where: {
        id: dto.propertyId,
        listed: true,
        status: PropertyStatus.Vacant,
      },
      relations: { owner: true },
    });
    if (property === null) {
      return err({ code: 'LISTING_NOT_FOUND' });
    }

    const applicant = await this.dataSource
      .getRepository(User)
      .findOneOrFail({ where: { id: userId } });

    const stored: string[] = [];
    const removeStored = () =>
      Promise.all(stored.map((key) => this.storage.remove(key)));

    let applicationId: string;
    try {
      for (const { file, mimeType } of documents) {
        stored.push(
          await this.storage.save(
            'applications',
            file.buffer,
            ALLOWED_FILE_TYPES[mimeType],
          ),
        );
      }

      applicationId = await this.dataSource.transaction(async (manager) => {
        const application = await manager.save(
          manager.create(RentalApplication, {
            ownerId: property.ownerId,
            propertyId: property.id,
            applicantId: applicant.id,
            applicantFirstName: applicant.firstName,
            applicantLastName: applicant.lastName,
            applicantEmail: applicant.email.toLowerCase(),
            occupation: dto.occupation,
            monthlyIncome: dto.monthlyIncome,
            comment: dto.comment ?? '',
            status: ApplicationStatus.Pending,
          }),
        );
        await manager.save(
          documents.map(({ category, file, name, mimeType }, i) =>
            manager.create(ApplicationDocument, {
              applicationId: application.id,
              category,
              storageKey: stored[i],
              originalName: name,
              mimeType,
              sizeBytes: file.size,
            }),
          ),
        );
        return application.id;
      });
    } catch (error) {
      await removeStored();
      if (isUniqueViolation(error)) {
        return err({ code: 'ALREADY_APPLIED' });
      }
      throw error;
    }

    if (property.owner) {
      await this.notifications.notifyInApp([property.owner.id], {
        type: NotificationType.Application,
        title: `Nouvelle candidature : ${property.name}`,
        body: `${applicant.firstName} ${applicant.lastName} · ${dto.occupation}`,
        target: { applicationId, propertyId: property.id },
      });
      await this.mail.sendNewApplicationEmail(property.owner.email, {
        ownerFirstName: property.owner.firstName,
        applicantName: `${applicant.firstName} ${applicant.lastName}`,
        propertyName: property.name,
        occupation: dto.occupation,
        monthlyIncome: dto.monthlyIncome,
      });
    }
    this.logger.log(`Application ${applicationId} submitted`);
    return ok(applicationId);
  }
}

@Injectable()
export class UpdateApplicationStatusUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorageService,
    private readonly mail: MailService,
    private readonly notifications: PushNotificationService,
  ) {}

  /**
   * Propriétaire : accepte ou refuse un dossier en attente. L'acceptation crée
   * (ou retrouve, par e-mail) la fiche locataire, retire l'annonce et refuse
   * les autres dossiers du bien. Candidat : retire son dossier en attente.
   * Les justificatifs des dossiers refusés ou retirés sont supprimés.
   */
  async execute(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateApplicationStatusDto,
  ): Promise<Result<string, UpdateApplicationError>> {
    const allowed =
      user.role === UserRole.Owner
        ? dto.status === ApplicationStatus.Accepted ||
          dto.status === ApplicationStatus.Rejected
        : user.role === UserRole.Tenant &&
          dto.status === ApplicationStatus.Withdrawn;

    const result = await this.dataSource.transaction(async (manager) => {
      const where = scopeFor(user);
      const application =
        where === null
          ? null
          : await manager.findOne(RentalApplication, {
              where: { ...where, id },
              lock: { mode: 'pessimistic_write' },
            });
      if (application === null) {
        return err({ code: 'APPLICATION_NOT_FOUND' as const });
      }
      if (!allowed) {
        return err({ code: 'TRANSITION_NOT_ALLOWED' as const });
      }
      if (!application.isPending()) {
        return err({ code: 'APPLICATION_CLOSED' as const });
      }

      const now = new Date();
      const closed: RentalApplication[] = [];

      if (dto.status === ApplicationStatus.Accepted) {
        const property = await manager.findOne(Property, {
          where: { id: application.propertyId },
          lock: { mode: 'pessimistic_write' },
        });
        if (property === null || property.status !== PropertyStatus.Vacant) {
          return err({ code: 'PROPERTY_NOT_AVAILABLE' as const });
        }

        application.tenantId = await this.tenantRecordFor(manager, application);
        property.listed = false;
        await manager.save(property);

        const others = await manager.find(RentalApplication, {
          where: {
            propertyId: application.propertyId,
            status: ApplicationStatus.Pending,
          },
        });
        for (const other of others.filter((o) => o.id !== application.id)) {
          other.status = ApplicationStatus.Rejected;
          other.decidedAt = now;
          closed.push(other);
        }
      } else {
        closed.push(application);
      }

      application.status = dto.status;
      application.decidedAt = now;
      await manager.save([application, ...closed]);
      const keys = await this.purgeDocuments(manager, closed, now);

      return ok({ application, closed, keys });
    });

    if (!result.ok) {
      return result;
    }

    const { application, closed, keys } = result.value;
    await Promise.all(keys.map((key) => this.storage.remove(key)));
    await this.notifyApplicants(
      user.role === UserRole.Owner
        ? applicationsToNotify(application, closed)
        : [],
    );
    return ok(application.id);
  }

  private async tenantRecordFor(
    manager: EntityManager,
    application: RentalApplication,
  ): Promise<string> {
    const existing = await manager.findOne(Tenant, {
      where: {
        ownerId: application.ownerId,
        email: application.applicantEmail,
        deletedAt: IsNull(),
      },
    });
    if (existing) return existing.id;

    const applicant = await manager.findOne(User, {
      where: { id: application.applicantId },
    });
    const created = await manager.save(
      manager.create(Tenant, {
        ownerId: application.ownerId,
        firstName: application.applicantFirstName,
        lastName: application.applicantLastName,
        email: application.applicantEmail,
        phone: applicant?.phoneNumber ?? '',
      }),
    );
    return created.id;
  }

  /** Supprime les lignes de justificatifs et renvoie les clés des fichiers à effacer. */
  private async purgeDocuments(
    manager: EntityManager,
    applications: RentalApplication[],
    now: Date,
  ): Promise<string[]> {
    if (applications.length === 0) return [];
    const ids = applications.map((a) => a.id);
    const documents = await manager.find(ApplicationDocument, {
      where: { applicationId: In(ids) },
    });
    await manager.delete(ApplicationDocument, { applicationId: In(ids) });
    await manager.update(
      RentalApplication,
      { id: In(ids) },
      { documentsPurgedAt: now },
    );
    return documents.map((d) => d.storageKey);
  }

  /** Best-effort : un échec d'envoi n'annule pas la décision. */
  private async notifyApplicants(
    applications: RentalApplication[],
  ): Promise<void> {
    if (applications.length === 0) return;
    const properties = await this.dataSource.getRepository(Property).find({
      where: { id: In([...new Set(applications.map((a) => a.propertyId))]) },
      withDeleted: true,
    });
    const nameOf = new Map(properties.map((p) => [p.id, p.name]));

    await Promise.all(
      applications.map((application) => {
        const accepted = application.status === ApplicationStatus.Accepted;
        const propertyName = nameOf.get(application.propertyId) ?? '';
        return this.notifications.notifyInApp([application.applicantId], {
          type: NotificationType.Application,
          title: accepted
            ? `Candidature acceptée : ${propertyName}`
            : `Candidature non retenue : ${propertyName}`,
          body: accepted
            ? 'Le propriétaire a retenu votre dossier. Il vous contactera pour la signature du bail.'
            : 'Le propriétaire n’a pas retenu votre dossier. Vos justificatifs ont été supprimés.',
          target: { applicationId: application.id },
        });
      }),
    );

    await Promise.all(
      applications.map((application) =>
        this.mail.sendApplicationDecisionEmail(application.applicantEmail, {
          applicantFirstName: application.applicantFirstName,
          propertyName: nameOf.get(application.propertyId) ?? '',
          accepted: application.status === ApplicationStatus.Accepted,
        }),
      ),
    );
  }
}

/**
 * Candidats à prévenir après une décision du propriétaire : le dossier décidé
 * et ceux fermés par la même occasion. Lors d'un refus, le dossier figure déjà
 * parmi les dossiers fermés (pour la suppression des justificatifs) : sans
 * dédoublonnage, le candidat recevait deux notifications et deux e-mails.
 */
export function applicationsToNotify(
  decided: RentalApplication,
  closed: RentalApplication[],
): RentalApplication[] {
  return [decided, ...closed.filter((other) => other.id !== decided.id)];
}

@Injectable()
export class GetApplicationDocumentUseCase {
  constructor(
    @InjectRepository(ApplicationDocument)
    private readonly documents: Repository<ApplicationDocument>,
    private readonly getApplication: GetApplicationUseCase,
  ) {}

  async execute(
    user: AuthenticatedUser,
    applicationId: string,
    documentId: string,
  ): Promise<Result<ApplicationDocument, { code: 'DOCUMENT_NOT_FOUND' }>> {
    const application = await this.getApplication.execute(user, applicationId);
    if (!application.ok) {
      return err({ code: 'DOCUMENT_NOT_FOUND' });
    }
    const document = await this.documents.findOne({
      where: { id: documentId, applicationId },
    });
    return document === null
      ? err({ code: 'DOCUMENT_NOT_FOUND' })
      : ok(document);
  }
}

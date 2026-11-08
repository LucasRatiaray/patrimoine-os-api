import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { todayInParis } from '../../shared/time/calendar';
import { ApplicationResponseDto } from '../applications/dto/application.dto';
import { ApplicationDocument } from '../applications/entities/application-document.entity';
import { RentalApplication } from '../applications/entities/rental-application.entity';
import { ChatMessageDto } from '../chat/dto/chat.dto';
import { ChatMessage } from '../chat/entities/chat-message.entity';
import { Conversation } from '../chat/entities/conversation.entity';
import { IncidentResponseDto } from '../incidents/dto/incident.dto';
import { IncidentAttachment } from '../incidents/entities/incident-attachment.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { LeaseResponseDto } from '../leases/dto/lease-response.dto';
import { Lease } from '../leases/entities/lease.entity';
import { PushDevice } from '../notifications/entities/push-device.entity';
import { PropertyResponseDto } from '../properties/dto/property-response.dto';
import { PropertyComparison } from '../properties/entities/property-comparison.entity';
import { PropertyFile } from '../properties/entities/property-file.entity';
import { Property } from '../properties/entities/property.entity';
import { ReminderResponseDto, RentResponseDto } from '../rents/dto/rent.dto';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { RentReminder } from '../rents/entities/rent-reminder.entity';
import { TenantAccountResolver } from '../tenant-portal/services/tenant-account.resolver';
import { TenantResponseDto } from '../tenants/dto/tenant-response.dto';
import { Tenant } from '../tenants/entities/tenant.entity';
import { User, UserRole } from '../users/entities/user.entity';

export interface ConversationExport {
  id: string;
  propertyName: string;
  ownerName: string;
  tenantName: string;
  messages: ChatMessageDto[];
}

/** Données métier liées au compte, dans le format des réponses de l'API. */
export interface BusinessDataExport {
  /**
   * Biens du propriétaire, supprimés compris (`deletedAt`), avec leurs photos
   * et documents (`files`, chemin de téléchargement dans `url`) et leurs
   * comparatifs avant/après (`comparisons`).
   */
  properties: (PropertyResponseDto & { deletedAt: string | null })[];
  /**
   * Propriétaire : ses fiches locataires. Locataire : les fiches que des
   * propriétaires tiennent à son sujet (reliées par l'e-mail du compte).
   */
  tenantRecords: TenantResponseDto[];
  leases: LeaseResponseDto[];
  rents: RentResponseDto[];
  reminders: ReminderResponseDto[];
  /** Pièces jointes : métadonnées et chemin de téléchargement (`url`). */
  incidents: IncidentResponseDto[];
  /** Propriétaire : dossiers reçus. Locataire : dossiers déposés. */
  applications: ApplicationResponseDto[];
  conversations: ConversationExport[];
  /** Téléphones qui reçoivent les notifications push du compte. */
  pushDevices: PushDeviceExport[];
}

export interface PushDeviceExport {
  platform: string;
  registeredAt: string;
  updatedAt: string;
}

const emptyExport = (): BusinessDataExport => ({
  properties: [],
  tenantRecords: [],
  leases: [],
  rents: [],
  reminders: [],
  incidents: [],
  applications: [],
  conversations: [],
  pushDevices: [],
});

/**
 * Rassemble les données métier d'un compte pour le droit à la portabilité
 * (Art. 20 RGPD), et les fichiers à effacer avec lui (Art. 17).
 */
@Injectable()
export class PersonalDataCollector {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
    @InjectRepository(RentReminder)
    private readonly reminders: Repository<RentReminder>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentAttachment)
    private readonly attachments: Repository<IncidentAttachment>,
    @InjectRepository(RentalApplication)
    private readonly applications: Repository<RentalApplication>,
    @InjectRepository(ApplicationDocument)
    private readonly documents: Repository<ApplicationDocument>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(ChatMessage)
    private readonly messages: Repository<ChatMessage>,
    @InjectRepository(PushDevice)
    private readonly devices: Repository<PushDevice>,
    @InjectRepository(PropertyFile)
    private readonly propertyFiles: Repository<PropertyFile>,
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
    private readonly accounts: TenantAccountResolver,
  ) {}

  async collect(user: User): Promise<BusinessDataExport> {
    const data =
      user.role === UserRole.Owner
        ? await this.collectForOwner(user.id)
        : user.role === UserRole.Tenant
          ? await this.collectForTenant(user.id)
          : emptyExport();
    return { ...data, pushDevices: await this.pushDevicesOf(user.id) };
  }

  /** Le jeton lui-même n'est pas exporté : il ne sert qu'au service d'envoi. */
  private async pushDevicesOf(userId: string): Promise<PushDeviceExport[]> {
    const devices = await this.devices.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return devices.map((d) => ({
      platform: d.platform,
      registeredAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    }));
  }

  /**
   * Fichiers déposés qui disparaissent avec le compte : photos, documents et
   * comparatifs des biens et pièces jointes des incidents du propriétaire, justificatifs
   * des dossiers reçus (comme propriétaire) ou déposés (comme candidat).
   */
  async storageKeysToErase(userId: string): Promise<string[]> {
    const [propertyFiles, comparisons, attachments, documents] =
      await Promise.all([
        this.propertyFiles
          .createQueryBuilder('f')
          .innerJoin('f.property', 'p')
          .withDeleted()
          .where('p.owner_id = :userId', { userId })
          .getMany(),
        this.comparisons
          .createQueryBuilder('c')
          .innerJoin('c.property', 'p')
          .withDeleted()
          .where('p.owner_id = :userId', { userId })
          .getMany(),
        this.attachments
          .createQueryBuilder('a')
          .innerJoin('a.incident', 'i')
          .where('i.owner_id = :userId', { userId })
          .getMany(),
        this.documents
          .createQueryBuilder('d')
          .innerJoin('d.application', 'app')
          .where('app.owner_id = :userId OR app.applicant_id = :userId', {
            userId,
          })
          .getMany(),
      ]);
    return [
      ...[...propertyFiles, ...attachments, ...documents].map(
        (f) => f.storageKey,
      ),
      ...comparisons.flatMap((c) => c.storageKeys()),
    ];
  }

  // --- propriétaire ---

  private async collectForOwner(
    ownerId: string,
  ): Promise<Omit<BusinessDataExport, 'pushDevices'>> {
    const today = todayInParis();
    const [
      properties,
      tenants,
      leases,
      rents,
      reminders,
      incidents,
      applications,
    ] = await Promise.all([
      this.properties.find({
        where: { ownerId },
        relations: { files: true, comparisons: true },
        withDeleted: true,
        order: {
          createdAt: 'ASC',
          files: { createdAt: 'ASC' },
          comparisons: { createdAt: 'ASC' },
        },
      }),
      this.tenants.find({
        where: { ownerId },
        withDeleted: true,
        order: { createdAt: 'ASC' },
      }),
      this.leases.find({
        where: { ownerId },
        relations: { property: true, tenant: true },
        withDeleted: true,
        order: { startDate: 'ASC' },
      }),
      this.rents.find({
        where: { ownerId },
        relations: { lease: { property: true, tenant: true } },
        withDeleted: true,
        order: { periodStart: 'ASC' },
      }),
      this.reminders.find({ where: { ownerId }, order: { createdAt: 'ASC' } }),
      this.incidents.find({
        where: { ownerId },
        relations: {
          property: true,
          tenant: true,
          events: true,
          attachments: true,
        },
        withDeleted: true,
        order: { createdAt: 'ASC' },
      }),
      this.applications.find({
        where: { ownerId },
        relations: { property: true, documents: true },
        withDeleted: true,
        order: { createdAt: 'ASC' },
      }),
    ]);

    return {
      properties: properties.map((p) => ({
        ...PropertyResponseDto.fromEntity(p),
        deletedAt: p.deletedAt?.toISOString() ?? null,
      })),
      tenantRecords: tenants.map((t) =>
        TenantResponseDto.fromEntity(
          t,
          leases.filter((l) => l.tenantId === t.id),
        ),
      ),
      leases: leases.map((l) => LeaseResponseDto.fromEntity(l)),
      rents: rents.map((r) => RentResponseDto.fromEntity(r, today)),
      reminders: reminders.map((r) => ReminderResponseDto.fromEntity(r)),
      incidents: incidents.map((i) => IncidentResponseDto.fromEntity(i)),
      applications: applications.map((a) =>
        ApplicationResponseDto.fromEntity(a),
      ),
      conversations: await this.conversationsWhere({ ownerId }),
    };
  }

  // --- locataire ---

  private async collectForTenant(
    userId: string,
  ): Promise<Omit<BusinessDataExport, 'pushDevices'>> {
    const today = todayInParis();
    const account = await this.accounts.resolve(userId);
    const tenantRecords = account?.tenants ?? [];
    const tenantIds = tenantRecords.map((t) => t.id);

    const applications = await this.applications.find({
      where: { applicantId: userId },
      relations: { property: true, documents: true },
      withDeleted: true,
      order: { createdAt: 'ASC' },
    });
    if (tenantIds.length === 0) {
      return {
        ...emptyExport(),
        applications: applications.map((a) =>
          ApplicationResponseDto.fromEntity(a),
        ),
      };
    }

    const leases = await this.leases.find({
      where: { tenantId: In(tenantIds) },
      relations: { property: true, tenant: true },
      withDeleted: true,
      order: { startDate: 'ASC' },
    });
    const leaseIds = leases.map((l) => l.id);
    const [rents, incidents] = await Promise.all([
      leaseIds.length === 0
        ? []
        : this.rents.find({
            where: { leaseId: In(leaseIds) },
            relations: { lease: { property: true, tenant: true } },
            withDeleted: true,
            order: { periodStart: 'ASC' },
          }),
      this.incidents.find({
        where: { tenantId: In(tenantIds) },
        relations: {
          property: true,
          tenant: true,
          events: true,
          attachments: true,
        },
        withDeleted: true,
        order: { createdAt: 'ASC' },
      }),
    ]);
    const reminders =
      rents.length === 0
        ? []
        : await this.reminders.find({
            where: { rentId: In(rents.map((r) => r.id)) },
            order: { createdAt: 'ASC' },
          });

    return {
      properties: [],
      tenantRecords: tenantRecords.map((t) =>
        TenantResponseDto.fromEntity(
          t,
          leases.filter((l) => l.tenantId === t.id),
        ),
      ),
      leases: leases.map((l) => LeaseResponseDto.fromEntity(l)),
      rents: rents.map((r) => RentResponseDto.fromEntity(r, today)),
      reminders: reminders.map((r) => ReminderResponseDto.fromEntity(r)),
      incidents: incidents.map((i) => IncidentResponseDto.fromEntity(i)),
      applications: applications.map((a) =>
        ApplicationResponseDto.fromEntity(a),
      ),
      conversations: await this.conversationsWhere({ tenantId: In(tenantIds) }),
    };
  }

  private async conversationsWhere(
    where: { ownerId: string } | { tenantId: ReturnType<typeof In> },
  ): Promise<ConversationExport[]> {
    const conversations = await this.conversations.find({
      where,
      relations: { property: true, tenant: true, owner: true },
      withDeleted: true,
      order: { createdAt: 'ASC' },
    });
    if (conversations.length === 0) return [];

    const messages = await this.messages.find({
      where: { conversationId: In(conversations.map((c) => c.id)) },
      order: { createdAt: 'ASC' },
    });
    return conversations.map((c) => ({
      id: c.id,
      propertyName: c.property?.name ?? '',
      ownerName: c.owner ? `${c.owner.firstName} ${c.owner.lastName}` : '',
      tenantName: c.tenant ? `${c.tenant.firstName} ${c.tenant.lastName}` : '',
      messages: messages
        .filter((m) => m.conversationId === c.id)
        .map((m) => ChatMessageDto.fromEntity(m)),
    }));
  }
}

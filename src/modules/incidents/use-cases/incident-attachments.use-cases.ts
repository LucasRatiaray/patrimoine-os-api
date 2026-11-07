import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import {
  ALLOWED_FILE_TYPES,
  type AllowedMimeType,
  detectFileType,
  sanitizeFileName,
} from '../../../core/storage/file-type';
import { err, ok, type Result } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { User } from '../../users/entities/user.entity';
import { IncidentAttachment } from '../entities/incident-attachment.entity';
import { Incident } from '../entities/incident.entity';
import {
  GetIncidentUseCase,
  type IncidentNotFound,
} from './incidents.use-cases';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 5;
export const MAX_ATTACHMENTS_PER_INCIDENT = 10;

/** Fichier reçu (sous-ensemble de `Express.Multer.File`). */
export interface UploadedFileInput {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export type AddAttachmentsError =
  | IncidentNotFound
  | { code: 'NO_FILE' }
  | { code: 'INCIDENT_CLOSED' }
  | { code: 'UNSUPPORTED_FILE_TYPE'; fileName: string }
  | { code: 'TOO_MANY_ATTACHMENTS'; remaining: number };

export type AttachmentNotFound = { code: 'ATTACHMENT_NOT_FOUND' };

@Injectable()
export class AddIncidentAttachmentsUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly getIncident: GetIncidentUseCase,
    private readonly storage: FileStorageService,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  /**
   * Le locataire ou le propriétaire joint des photos ou des PDF à un incident
   * encore ouvert. Le type est vérifié sur le contenu, pas sur le nom.
   */
  async execute(
    user: AuthenticatedUser,
    incidentId: string,
    files: UploadedFileInput[],
  ): Promise<Result<string, AddAttachmentsError>> {
    if (files.length === 0) {
      return err({ code: 'NO_FILE' });
    }

    const found = await this.getIncident.execute(user, incidentId);
    if (!found.ok) {
      return found;
    }
    if (found.value.isClosed()) {
      return err({ code: 'INCIDENT_CLOSED' });
    }

    const typed: {
      file: UploadedFileInput;
      name: string;
      mimeType: AllowedMimeType;
    }[] = [];
    for (const file of files) {
      const mimeType = detectFileType(file.buffer);
      const name = sanitizeFileName(file.originalname);
      if (mimeType === null) {
        return err({ code: 'UNSUPPORTED_FILE_TYPE', fileName: name });
      }
      typed.push({ file, name, mimeType });
    }

    const author = await this.users.findOneOrFail({ where: { id: user.id } });
    const stored: string[] = [];

    try {
      for (const { file, mimeType } of typed) {
        stored.push(
          await this.storage.save(
            'incidents',
            file.buffer,
            ALLOWED_FILE_TYPES[mimeType],
          ),
        );
      }

      const result = await this.dataSource.transaction(async (manager) => {
        // Verrou sur l'incident : deux dépôts simultanés ne dépassent pas la limite.
        const incident = await manager.findOne(Incident, {
          where: { id: incidentId },
          lock: { mode: 'pessimistic_write' },
        });
        if (incident === null) {
          return err({ code: 'INCIDENT_NOT_FOUND' as const });
        }
        if (incident.isClosed()) {
          return err({ code: 'INCIDENT_CLOSED' as const });
        }

        const existing = await manager.count(IncidentAttachment, {
          where: { incidentId },
        });
        const remaining = MAX_ATTACHMENTS_PER_INCIDENT - existing;
        if (typed.length > remaining) {
          return err({
            code: 'TOO_MANY_ATTACHMENTS' as const,
            remaining: Math.max(remaining, 0),
          });
        }

        await manager.save(
          typed.map(({ file, name, mimeType }, i) =>
            manager.create(IncidentAttachment, {
              incidentId,
              storageKey: stored[i],
              originalName: name,
              mimeType,
              sizeBytes: file.size,
              uploadedByName: `${author.firstName} ${author.lastName}`,
            }),
          ),
        );
        return ok(incidentId);
      });

      if (!result.ok) {
        await Promise.all(stored.map((key) => this.storage.remove(key)));
      }
      return result;
    } catch (error) {
      await Promise.all(stored.map((key) => this.storage.remove(key)));
      throw error;
    }
  }
}

@Injectable()
export class GetIncidentAttachmentUseCase {
  constructor(
    @InjectRepository(IncidentAttachment)
    private readonly attachments: Repository<IncidentAttachment>,
    private readonly getIncident: GetIncidentUseCase,
  ) {}

  /** Pièce jointe d'un incident visible par l'utilisateur. */
  async execute(
    user: AuthenticatedUser,
    incidentId: string,
    attachmentId: string,
  ): Promise<Result<IncidentAttachment, AttachmentNotFound>> {
    const incident = await this.getIncident.execute(user, incidentId);
    if (!incident.ok) {
      return err({ code: 'ATTACHMENT_NOT_FOUND' });
    }

    const attachment = await this.attachments.findOne({
      where: { id: attachmentId, incidentId },
    });
    return attachment === null
      ? err({ code: 'ATTACHMENT_NOT_FOUND' })
      : ok(attachment);
  }
}

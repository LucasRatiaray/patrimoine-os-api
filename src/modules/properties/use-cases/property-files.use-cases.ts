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
import {
  PropertyFile,
  PropertyFileKind,
} from '../entities/property-file.entity';
import { Property, PropertyStatus } from '../entities/property.entity';
import type { PropertyNotFound } from './get-property.use-case';

export const MAX_PROPERTY_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 10;
export const MAX_FILES_PER_KIND: Record<PropertyFileKind, number> = {
  [PropertyFileKind.Photo]: 20,
  [PropertyFileKind.Document]: 30,
};

/** Fichier reçu (sous-ensemble de `Express.Multer.File`). */
export interface UploadedFileInput {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export type AddPropertyFilesError =
  | PropertyNotFound
  | { code: 'NO_FILE' }
  | { code: 'UNSUPPORTED_FILE_TYPE'; fileName: string; kind: PropertyFileKind }
  | { code: 'TOO_MANY_FILES'; kind: PropertyFileKind; remaining: number };

export type PropertyFileNotFound = { code: 'FILE_NOT_FOUND' };

const isImage = (mimeType: AllowedMimeType) => mimeType.startsWith('image/');

@Injectable()
export class AddPropertyFilesUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorageService,
  ) {}

  /**
   * Le propriétaire dépose des photos (JPEG, PNG, WebP) ou des documents
   * (PDF ou images scannées) sur l'un de ses biens. Le type est vérifié sur
   * le contenu, pas sur le nom.
   */
  async execute(
    ownerId: string,
    propertyId: string,
    kind: PropertyFileKind,
    files: UploadedFileInput[],
  ): Promise<Result<void, AddPropertyFilesError>> {
    if (files.length === 0) {
      return err({ code: 'NO_FILE' });
    }

    const typed: {
      file: UploadedFileInput;
      name: string;
      mimeType: AllowedMimeType;
    }[] = [];
    for (const file of files) {
      const mimeType = detectFileType(file.buffer);
      const name = sanitizeFileName(file.originalname);
      if (
        mimeType === null ||
        (kind === PropertyFileKind.Photo && !isImage(mimeType))
      ) {
        return err({ code: 'UNSUPPORTED_FILE_TYPE', fileName: name, kind });
      }
      typed.push({ file, name, mimeType });
    }

    // Bien d'un autre propriétaire : refusé avant d'écrire quoi que ce soit.
    const owned = await this.dataSource
      .getRepository(Property)
      .exists({ where: { id: propertyId, ownerId } });
    if (!owned) {
      return err({ code: 'PROPERTY_NOT_FOUND' });
    }

    const stored: string[] = [];
    const removeStored = () =>
      Promise.all(stored.map((key) => this.storage.remove(key)));

    try {
      for (const { file, mimeType } of typed) {
        stored.push(
          await this.storage.save(
            'properties',
            file.buffer,
            ALLOWED_FILE_TYPES[mimeType],
          ),
        );
      }

      const result = await this.dataSource.transaction(async (manager) => {
        // Verrou sur le bien : deux dépôts simultanés ne dépassent pas la limite.
        const property = await manager.findOne(Property, {
          where: { id: propertyId, ownerId },
          lock: { mode: 'pessimistic_write' },
        });
        if (property === null) {
          return err({ code: 'PROPERTY_NOT_FOUND' as const });
        }

        const existing = await manager.count(PropertyFile, {
          where: { propertyId, kind },
        });
        const remaining = MAX_FILES_PER_KIND[kind] - existing;
        if (typed.length > remaining) {
          return err({
            code: 'TOO_MANY_FILES' as const,
            kind,
            remaining: Math.max(remaining, 0),
          });
        }

        // Une milliseconde d'écart par fichier : l'ordre de dépôt est conservé
        // (dans une transaction, now() donnerait la même date à tout l'envoi).
        const uploadedAt = Date.now();
        await manager.save(
          typed.map(({ file, name, mimeType }, i) =>
            manager.create(PropertyFile, {
              propertyId,
              kind,
              storageKey: stored[i],
              originalName: name,
              mimeType,
              sizeBytes: file.size,
              createdAt: new Date(uploadedAt + i),
            }),
          ),
        );
        return ok(undefined);
      });

      if (!result.ok) {
        await removeStored();
      }
      return result;
    } catch (error) {
      await removeStored();
      throw error;
    }
  }
}

@Injectable()
export class GetPropertyFileUseCase {
  constructor(
    @InjectRepository(PropertyFile)
    private readonly files: Repository<PropertyFile>,
  ) {}

  /** Fichier d'un bien du propriétaire ; celui d'un autre est introuvable. */
  async execute(
    ownerId: string,
    propertyId: string,
    fileId: string,
  ): Promise<Result<PropertyFile, PropertyFileNotFound>> {
    const file = await this.files.findOne({
      where: { id: fileId, propertyId, property: { ownerId } },
    });
    return file === null ? err({ code: 'FILE_NOT_FOUND' }) : ok(file);
  }
}

@Injectable()
export class DeletePropertyFileUseCase {
  constructor(
    @InjectRepository(PropertyFile)
    private readonly files: Repository<PropertyFile>,
    private readonly getFile: GetPropertyFileUseCase,
    private readonly storage: FileStorageService,
  ) {}

  async execute(
    ownerId: string,
    propertyId: string,
    fileId: string,
  ): Promise<Result<void, PropertyFileNotFound>> {
    const found = await this.getFile.execute(ownerId, propertyId, fileId);
    if (!found.ok) {
      return found;
    }

    await this.files.delete({ id: fileId });
    await this.storage.remove(found.value.storageKey);
    return ok(undefined);
  }
}

@Injectable()
export class GetListingPhotoUseCase {
  constructor(
    @InjectRepository(PropertyFile)
    private readonly files: Repository<PropertyFile>,
  ) {}

  /**
   * Photo d'une annonce publiée, visible des candidats. Les documents du
   * coffre-fort et les photos d'un bien retiré restent privés.
   */
  async execute(
    propertyId: string,
    fileId: string,
  ): Promise<Result<PropertyFile, PropertyFileNotFound>> {
    const file = await this.files.findOne({
      where: {
        id: fileId,
        propertyId,
        kind: PropertyFileKind.Photo,
        property: { listed: true, status: PropertyStatus.Vacant },
      },
    });
    return file === null ? err({ code: 'FILE_NOT_FOUND' }) : ok(file);
  }
}

@Injectable()
export class PropertyFilesReader {
  constructor(
    @InjectRepository(PropertyFile)
    private readonly files: Repository<PropertyFile>,
  ) {}

  /** Fichiers des biens donnés, du plus ancien au plus récent. */
  async byProperty(
    propertyIds: string[],
  ): Promise<Map<string, PropertyFile[]>> {
    const grouped = new Map<string, PropertyFile[]>();
    if (propertyIds.length === 0) return grouped;

    const files = await this.files
      .createQueryBuilder('f')
      .where('f.property_id IN (:...ids)', { ids: propertyIds })
      .orderBy('f.created_at', 'ASC')
      .getMany();
    for (const file of files) {
      grouped.set(file.propertyId, [
        ...(grouped.get(file.propertyId) ?? []),
        file,
      ]);
    }
    return grouped;
  }
}

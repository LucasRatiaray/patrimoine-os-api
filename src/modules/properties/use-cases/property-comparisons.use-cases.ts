import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import {
  ALLOWED_FILE_TYPES,
  type AllowedMimeType,
  detectFileType,
} from '../../../core/storage/file-type';
import { err, ok, type Result } from '../../../shared/result';
import { PropertyComparison } from '../entities/property-comparison.entity';
import { Property } from '../entities/property.entity';
import type { PropertyNotFound } from './get-property.use-case';
import {
  MAX_PROPERTY_FILE_BYTES,
  type UploadedFileInput,
} from './property-files.use-cases';

export const MAX_COMPARISONS_PER_PROPERTY = 20;
export const MAX_COMPARISON_IMAGE_BYTES = MAX_PROPERTY_FILE_BYTES;

export type ComparisonSide = 'before' | 'after';

export interface ComparisonInput {
  title: string;
  category: string;
  doneOn?: string;
}

export type AddComparisonError =
  | PropertyNotFound
  | { code: 'MISSING_IMAGE'; side: ComparisonSide }
  | { code: 'UNSUPPORTED_FILE_TYPE'; side: ComparisonSide }
  | { code: 'TOO_MANY_COMPARISONS' };

export type ComparisonNotFound = { code: 'COMPARISON_NOT_FOUND' };

export interface ComparisonImage {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}

const isImage = (mimeType: AllowedMimeType | null) =>
  mimeType !== null && mimeType.startsWith('image/');

@Injectable()
export class AddComparisonUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorageService,
  ) {}

  /**
   * Le propriétaire enregistre un comparatif : une photo avant et une photo
   * après travaux (JPEG, PNG ou WebP, reconnues sur leur contenu).
   */
  async execute(
    ownerId: string,
    propertyId: string,
    input: ComparisonInput,
    before: UploadedFileInput | undefined,
    after: UploadedFileInput | undefined,
  ): Promise<Result<string, AddComparisonError>> {
    const images = { before, after };
    const types = {} as Record<ComparisonSide, AllowedMimeType>;
    for (const side of ['before', 'after'] as const) {
      const file = images[side];
      if (!file) {
        return err({ code: 'MISSING_IMAGE', side });
      }
      const mimeType = detectFileType(file.buffer);
      if (!isImage(mimeType)) {
        return err({ code: 'UNSUPPORTED_FILE_TYPE', side });
      }
      types[side] = mimeType as AllowedMimeType;
    }
    const beforeFile = before as UploadedFileInput;
    const afterFile = after as UploadedFileInput;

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
      stored.push(
        await this.storage.save(
          'comparisons',
          beforeFile.buffer,
          ALLOWED_FILE_TYPES[types.before],
        ),
        await this.storage.save(
          'comparisons',
          afterFile.buffer,
          ALLOWED_FILE_TYPES[types.after],
        ),
      );

      const result = await this.dataSource.transaction(async (manager) => {
        // Verrou sur le bien : deux ajouts simultanés ne dépassent pas la limite.
        const property = await manager.findOne(Property, {
          where: { id: propertyId, ownerId },
          lock: { mode: 'pessimistic_write' },
        });
        if (property === null) {
          return err({ code: 'PROPERTY_NOT_FOUND' as const });
        }
        const existing = await manager.count(PropertyComparison, {
          where: { propertyId },
        });
        if (existing >= MAX_COMPARISONS_PER_PROPERTY) {
          return err({ code: 'TOO_MANY_COMPARISONS' as const });
        }

        const saved = await manager.save(
          manager.create(PropertyComparison, {
            propertyId,
            title: input.title,
            category: input.category,
            doneOn: input.doneOn ?? null,
            beforeStorageKey: stored[0],
            beforeMimeType: types.before,
            beforeSizeBytes: beforeFile.size,
            afterStorageKey: stored[1],
            afterMimeType: types.after,
            afterSizeBytes: afterFile.size,
          }),
        );
        return ok(saved.id);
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
export class GetComparisonUseCase {
  constructor(
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
  ) {}

  /** Comparatif d'un bien du propriétaire ; celui d'un autre est introuvable. */
  async execute(
    ownerId: string,
    propertyId: string,
    comparisonId: string,
  ): Promise<Result<PropertyComparison, ComparisonNotFound>> {
    const comparison = await this.comparisons.findOne({
      where: { id: comparisonId, propertyId, property: { ownerId } },
    });
    return comparison === null
      ? err({ code: 'COMPARISON_NOT_FOUND' })
      : ok(comparison);
  }

  /** Image d'un côté du comparatif, prête à servir. */
  static image(
    comparison: PropertyComparison,
    side: ComparisonSide,
  ): ComparisonImage {
    const before = side === 'before';
    const mimeType = before
      ? comparison.beforeMimeType
      : comparison.afterMimeType;
    const extension = ALLOWED_FILE_TYPES[mimeType as AllowedMimeType] ?? 'img';
    return {
      storageKey: before
        ? comparison.beforeStorageKey
        : comparison.afterStorageKey,
      mimeType,
      sizeBytes: before
        ? comparison.beforeSizeBytes
        : comparison.afterSizeBytes,
      fileName: `${before ? 'avant' : 'apres'}.${extension}`,
    };
  }
}

@Injectable()
export class DeleteComparisonUseCase {
  constructor(
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
    private readonly getComparison: GetComparisonUseCase,
    private readonly storage: FileStorageService,
  ) {}

  async execute(
    ownerId: string,
    propertyId: string,
    comparisonId: string,
  ): Promise<Result<void, ComparisonNotFound>> {
    const found = await this.getComparison.execute(
      ownerId,
      propertyId,
      comparisonId,
    );
    if (!found.ok) {
      return found;
    }

    await this.comparisons.delete({ id: comparisonId });
    await Promise.all(
      found.value.storageKeys().map((key) => this.storage.remove(key)),
    );
    return ok(undefined);
  }
}

@Injectable()
export class PropertyComparisonsReader {
  constructor(
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
  ) {}

  /** Comparatifs des biens donnés, du plus ancien au plus récent. */
  async byProperty(
    propertyIds: string[],
  ): Promise<Map<string, PropertyComparison[]>> {
    const grouped = new Map<string, PropertyComparison[]>();
    if (propertyIds.length === 0) return grouped;

    const comparisons = await this.comparisons.find({
      where: { propertyId: In(propertyIds) },
      order: { createdAt: 'ASC' },
    });
    for (const comparison of comparisons) {
      grouped.set(comparison.propertyId, [
        ...(grouped.get(comparison.propertyId) ?? []),
        comparison,
      ]);
    }
    return grouped;
  }
}

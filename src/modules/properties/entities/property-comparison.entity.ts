import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Property } from './property.entity';

/**
 * Comparatif avant/après travaux : deux photos d'une même pièce. Le contenu
 * des images est sur le stockage de fichiers.
 */
@Entity('property_comparisons')
@Index('IDX_property_comparisons_property', ['propertyId', 'createdAt'])
export class PropertyComparison {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, (property) => property.comparisons, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_property_comparisons_property',
  })
  property?: Property;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'varchar', length: 60 })
  category!: string;

  /** Date de fin des travaux, si le propriétaire l'a indiquée. */
  @Column({ name: 'done_on', type: 'date', nullable: true })
  doneOn!: string | null;

  @Column({ name: 'before_storage_key', type: 'varchar', length: 255 })
  beforeStorageKey!: string;

  @Column({ name: 'before_mime_type', type: 'varchar', length: 100 })
  beforeMimeType!: string;

  @Column({ name: 'before_size_bytes', type: 'integer' })
  beforeSizeBytes!: number;

  @Column({ name: 'after_storage_key', type: 'varchar', length: 255 })
  afterStorageKey!: string;

  @Column({ name: 'after_mime_type', type: 'varchar', length: 100 })
  afterMimeType!: string;

  @Column({ name: 'after_size_bytes', type: 'integer' })
  afterSizeBytes!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  storageKeys(): string[] {
    return [this.beforeStorageKey, this.afterStorageKey];
  }
}

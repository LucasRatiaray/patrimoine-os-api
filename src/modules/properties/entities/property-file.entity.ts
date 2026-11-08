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

/** Photo de la galerie ou document du coffre-fort d'un bien. */
export enum PropertyFileKind {
  Photo = 'photo',
  Document = 'document',
}

/** Fichier déposé sur un bien. Le contenu est sur le stockage de fichiers. */
@Entity('property_files')
@Index('IDX_property_files_property', ['propertyId', 'kind', 'createdAt'])
export class PropertyFile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, (property) => property.files, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_property_files_property',
  })
  property?: Property;

  @Column({
    type: 'enum',
    enum: PropertyFileKind,
    enumName: 'property_file_kind',
  })
  kind!: PropertyFileKind;

  @Column({ name: 'storage_key', type: 'varchar', length: 255 })
  storageKey!: string;

  @Column({ name: 'original_name', type: 'varchar', length: 200 })
  originalName!: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

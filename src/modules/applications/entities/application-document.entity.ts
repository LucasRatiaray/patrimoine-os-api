import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ApplicationDocumentCategory } from './application.enums';
import { RentalApplication } from './rental-application.entity';

/** Justificatif d'un dossier de candidature. Le contenu est sur le stockage de fichiers. */
@Entity('application_documents')
@Index('UQ_application_documents_category', ['applicationId', 'category'], {
  unique: true,
})
export class ApplicationDocument {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId!: string;

  @ManyToOne(() => RentalApplication, (application) => application.documents, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'application_id',
    foreignKeyConstraintName: 'FK_application_documents_application',
  })
  application?: RentalApplication;

  @Column({
    type: 'enum',
    enum: ApplicationDocumentCategory,
    enumName: 'application_document_category',
  })
  category!: ApplicationDocumentCategory;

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

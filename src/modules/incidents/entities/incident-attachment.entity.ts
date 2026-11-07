import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Incident } from './incident.entity';

/** Photo ou document joint à un incident. Le contenu est sur le stockage de fichiers. */
@Entity('incident_attachments')
@Index('IDX_incident_attachments_incident', ['incidentId', 'createdAt'])
export class IncidentAttachment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'incident_id', type: 'uuid' })
  incidentId!: string;

  @ManyToOne(() => Incident, (incident) => incident.attachments, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'incident_id',
    foreignKeyConstraintName: 'FK_incident_attachments_incident',
  })
  incident?: Incident;

  @Column({ name: 'storage_key', type: 'varchar', length: 255 })
  storageKey!: string;

  @Column({ name: 'original_name', type: 'varchar', length: 200 })
  originalName!: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes!: number;

  @Column({ name: 'uploaded_by_name', type: 'varchar', length: 200 })
  uploadedByName!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

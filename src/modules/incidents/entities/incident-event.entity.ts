import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { UserRole } from '../../users/entities/user.entity';
import { Incident } from './incident.entity';
import { IncidentStatus } from './incident.enums';

/** Étape de l'historique d'un incident (changement de statut commenté). */
@Entity('incident_events')
@Index('IDX_incident_events_incident', ['incidentId', 'createdAt'])
export class IncidentEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'incident_id', type: 'uuid' })
  incidentId!: string;

  @ManyToOne(() => Incident, (incident) => incident.events, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'incident_id',
    foreignKeyConstraintName: 'FK_incident_events_incident',
  })
  incident?: Incident;

  @Column({
    type: 'enum',
    enum: IncidentStatus,
    enumName: 'incident_status',
  })
  status!: IncidentStatus;

  @Column({ type: 'varchar', length: 1000 })
  comment!: string;

  /** Nom figé au moment de l'action (l'historique ne change pas si le compte est renommé). */
  @Column({ name: 'author_name', type: 'varchar', length: 201 })
  authorName!: string;

  @Column({
    name: 'author_role',
    type: 'enum',
    enum: UserRole,
    enumName: 'user_role',
  })
  authorRole!: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

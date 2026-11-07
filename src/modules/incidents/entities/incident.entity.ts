import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { IncidentAttachment } from './incident-attachment.entity';
import { IncidentEvent } from './incident-event.entity';
import {
  IncidentCategory,
  IncidentStatus,
  IncidentUrgency,
  OPEN_INCIDENT_STATUSES,
} from './incident.enums';

export {
  IncidentCategory,
  IncidentStatus,
  IncidentUrgency,
  OPEN_INCIDENT_STATUSES,
} from './incident.enums';

/** Incident signalé par un locataire sur le logement de son bail en cours. */
@Entity('incidents')
@Index('IDX_incidents_owner_created', ['ownerId', 'createdAt'])
@Index('IDX_incidents_tenant', ['tenantId'])
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_incidents_owner',
  })
  owner?: User;

  @Column({ name: 'lease_id', type: 'uuid' })
  leaseId!: string;

  @ManyToOne(() => Lease, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lease_id',
    foreignKeyConstraintName: 'FK_incidents_lease',
  })
  lease?: Lease;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_incidents_property',
  })
  property?: Property;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_incidents_tenant',
  })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: 150 })
  title!: string;

  @Column({
    type: 'enum',
    enum: IncidentCategory,
    enumName: 'incident_category',
  })
  category!: IncidentCategory;

  @Column({
    type: 'enum',
    enum: IncidentUrgency,
    enumName: 'incident_urgency',
  })
  urgency!: IncidentUrgency;

  @Column({ type: 'text' })
  description!: string;

  @Column({
    type: 'enum',
    enum: IncidentStatus,
    enumName: 'incident_status',
    default: IncidentStatus.New,
  })
  status!: IncidentStatus;

  @OneToMany(() => IncidentEvent, (event) => event.incident)
  events?: IncidentEvent[];

  @OneToMany(() => IncidentAttachment, (attachment) => attachment.incident)
  attachments?: IncidentAttachment[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  // --- Règles de domaine ---

  isClosed(): boolean {
    return !OPEN_INCIDENT_STATUSES.includes(this.status);
  }
}

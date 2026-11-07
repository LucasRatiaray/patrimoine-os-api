import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';

/** Fil de discussion entre le propriétaire et le locataire d'un bail. */
@Entity('conversations')
@Index('UQ_conversations_lease', ['leaseId'], { unique: true })
@Index('IDX_conversations_owner', ['ownerId'])
@Index('IDX_conversations_tenant', ['tenantId'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_conversations_owner',
  })
  owner?: User;

  @Column({ name: 'lease_id', type: 'uuid' })
  leaseId!: string;

  @ManyToOne(() => Lease, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lease_id',
    foreignKeyConstraintName: 'FK_conversations_lease',
  })
  lease?: Lease;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_conversations_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_conversations_property',
  })
  property?: Property;

  /** Dernière lecture de chaque côté : les messages postérieurs sont non lus. */
  @Column({ name: 'owner_last_read_at', type: 'timestamptz', nullable: true })
  ownerLastReadAt!: Date | null;

  @Column({ name: 'tenant_last_read_at', type: 'timestamptz', nullable: true })
  tenantLastReadAt!: Date | null;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

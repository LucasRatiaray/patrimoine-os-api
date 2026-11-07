import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../../core/database/transformers/decimal.transformer';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';

/**
 * Bail entre un bien et un locataire. Un bail est « actif » tant qu'il n'a
 * pas été résilié ; la base garantit au plus un bail actif par bien et par
 * locataire (index uniques partiels).
 */
@Entity('leases')
@Index('UQ_leases_active_property', ['propertyId'], {
  unique: true,
  where: '"terminated_at" IS NULL',
})
@Index('UQ_leases_active_tenant', ['tenantId'], {
  unique: true,
  where: '"terminated_at" IS NULL',
})
@Index('IDX_leases_owner', ['ownerId'])
@Check(
  'CHK_leases_amounts_positive',
  '"monthly_rent" >= 0 AND "charges" >= 0 AND "deposit" >= 0',
)
@Check(
  'CHK_leases_dates_ordered',
  '"end_date" IS NULL OR "end_date" >= "start_date"',
)
export class Lease {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Dénormalisé pour filtrer chaque requête par propriétaire sans jointure. */
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'FK_leases_owner' })
  owner?: User;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_leases_property',
  })
  property?: Property;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_leases_tenant',
  })
  tenant?: Tenant;

  @Column({
    name: 'monthly_rent',
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  monthlyRent!: number;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  charges!: number;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  deposit!: number;

  /** Dates calendaires (YYYY-MM-DD) : pas de fuseau horaire. */
  @Column({ name: 'start_date', type: 'date' })
  startDate!: string;

  @Column({ name: 'end_date', type: 'date', nullable: true })
  endDate!: string | null;

  /** Libellé libre affiché au locataire, ex. « 3 ans (vide) ». */
  @Column({ name: 'duration_label', type: 'varchar', length: 50 })
  durationLabel!: string;

  @Column({ name: 'terminated_at', type: 'date', nullable: true })
  terminatedAt!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  // --- Règles de domaine ---

  isActive(): boolean {
    return this.terminatedAt === null;
  }
}

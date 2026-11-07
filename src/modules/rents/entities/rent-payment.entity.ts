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
import { daysBetween } from '../../../shared/time/calendar';
import { Lease } from '../../leases/entities/lease.entity';
import { User } from '../../users/entities/user.entity';

/** Statuts exposés au front. Ils sont calculés, jamais stockés. */
export enum RentStatus {
  Paid = 'payé',
  Upcoming = 'à venir',
  Late = 'en retard',
  Unpaid = 'impayé',
}

/** Au-delà de ce délai après l'échéance, un retard devient un impayé. */
export const UNPAID_AFTER_DAYS = 30;

/**
 * Échéance mensuelle d'un bail (loyer + charges). Générée automatiquement à
 * partir des baux ; seul le paiement est saisi par le propriétaire.
 */
@Entity('rent_payments')
@Index('UQ_rent_payments_lease_period', ['leaseId', 'periodStart'], {
  unique: true,
})
@Index('IDX_rent_payments_owner_due', ['ownerId', 'dueDate'])
@Check(
  'CHK_rent_payments_amounts_positive',
  '"amount" >= 0 AND ("amount_paid" IS NULL OR "amount_paid" >= 0)',
)
export class RentPayment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_rent_payments_owner',
  })
  owner?: User;

  @Column({ name: 'lease_id', type: 'uuid' })
  leaseId!: string;

  @ManyToOne(() => Lease, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lease_id',
    foreignKeyConstraintName: 'FK_rent_payments_lease',
  })
  lease?: Lease;

  /** Premier jour du mois couvert (YYYY-MM-01). */
  @Column({ name: 'period_start', type: 'date' })
  periodStart!: string;

  @Column({ name: 'due_date', type: 'date' })
  dueDate!: string;

  /** Loyer + charges, figés au moment de la génération de l'échéance. */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: number;

  @Column({
    name: 'amount_paid',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  amountPaid!: number | null;

  @Column({ name: 'payment_date', type: 'date', nullable: true })
  paymentDate!: string | null;

  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  paymentMethod!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  // --- Règles de domaine ---

  isPaid(): boolean {
    return this.paymentDate !== null;
  }

  daysOverdue(today: string): number {
    return this.isPaid() ? 0 : Math.max(0, daysBetween(this.dueDate, today));
  }

  statusOn(today: string): RentStatus {
    if (this.isPaid()) return RentStatus.Paid;
    if (this.dueDate >= today) return RentStatus.Upcoming;
    return this.daysOverdue(today) > UNPAID_AFTER_DAYS
      ? RentStatus.Unpaid
      : RentStatus.Late;
  }
}

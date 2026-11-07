import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { RentPayment } from './rent-payment.entity';

export enum ReminderType {
  Simple = 'simple',
  FormalNotice = 'mise_en_demeure',
}

export enum ReminderStatus {
  Sent = 'envoyé',
  Received = 'reçu',
  Paid = 'payé',
}

@Entity('rent_reminders')
@Index('IDX_rent_reminders_rent', ['rentId'])
export class RentReminder {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_rent_reminders_owner',
  })
  owner?: User;

  @Column({ name: 'rent_id', type: 'uuid' })
  rentId!: string;

  @ManyToOne(() => RentPayment, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'rent_id',
    foreignKeyConstraintName: 'FK_rent_reminders_rent',
  })
  rent?: RentPayment;

  @Column({
    type: 'enum',
    enum: ReminderType,
    enumName: 'rent_reminder_type',
  })
  type!: ReminderType;

  @Column({ name: 'sent_on', type: 'date' })
  sentOn!: string;

  @Column({
    type: 'enum',
    enum: ReminderStatus,
    enumName: 'rent_reminder_status',
    default: ReminderStatus.Sent,
  })
  status!: ReminderStatus;

  /** Faux si l'envoi de l'e-mail a échoué (la relance reste tracée). */
  @Column({ name: 'email_delivered', type: 'boolean' })
  emailDelivered!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

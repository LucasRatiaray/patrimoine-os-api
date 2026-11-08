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

export enum PushPlatform {
  Android = 'android',
  Ios = 'ios',
}

/**
 * Appareil mobile qui reçoit les notifications d'un compte. Le jeton est
 * attribué par le service de notifications Expo ; un appareil n'appartient
 * qu'à un compte à la fois (dernier compte connecté dessus).
 */
@Entity('push_devices')
export class PushDevice {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_push_devices_user')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_push_devices_user',
  })
  user?: User;

  @Index('UQ_push_devices_token', { unique: true })
  @Column({ type: 'varchar', length: 255 })
  token!: string;

  @Column({ type: 'varchar', length: 10 })
  platform!: PushPlatform;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum UserRole {
  Admin = 'admin',
  Owner = 'owner',
  Tenant = 'tenant',
}

export enum UserStatus {
  Active = 'active',
  Suspended = 'suspended',
  Blocked = 'blocked',
}

/** Politique CNIL : réinitialisation forcée du mot de passe tous les 60 jours. */
const PASSWORD_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({
    name: 'password_hash',
    type: 'varchar',
    length: 255,
    select: false,
  })
  passwordHash!: string;

  /**
   * Faux si le compte n'a pas de mot de passe connu de son titulaire (créé
   * avec Google, ou mot de passe invalidé) ; vrai dès qu'il en définit un.
   */
  @Column({ name: 'password_set', type: 'boolean', default: true })
  passwordSet!: boolean;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName!: string;

  @Column({ name: 'phone_number', type: 'varchar', length: 30, nullable: true })
  phoneNumber!: string | null;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role' })
  role!: UserRole;

  @Column({
    type: 'enum',
    enum: UserStatus,
    enumName: 'user_status',
    default: UserStatus.Active,
  })
  status!: UserStatus;

  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt!: Date | null;

  /** Identifiant du compte Google relié (connexion « Continuer avec Google »). */
  @Column({
    name: 'google_id',
    type: 'varchar',
    length: 255,
    nullable: true,
    unique: true,
  })
  googleId!: string | null;

  @Column({ name: 'two_factor_enabled', type: 'boolean', default: false })
  twoFactorEnabled!: boolean;

  @Column({
    name: 'two_factor_secret',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  twoFactorSecret!: string | null;

  /**
   * Codes TOTP faux d'affilée, compté à part des mots de passe faux : seul
   * quelqu'un qui a franchi le premier facteur peut le faire monter.
   */
  @Column({ name: 'two_factor_failed_count', type: 'int', default: 0 })
  twoFactorFailedCount!: number;

  @Column({
    name: 'two_factor_locked_until',
    type: 'timestamptz',
    nullable: true,
  })
  twoFactorLockedUntil!: Date | null;

  @Column({ name: 'failed_login_count', type: 'int', default: 0 })
  failedLoginCount!: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;

  @Column({ name: 'last_password_change_at', type: 'timestamptz' })
  lastPasswordChangeAt!: Date;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt!: Date | null;

  // --- Règles de domaine ---

  isLocked(now: Date = new Date()): boolean {
    return this.lockedUntil !== null && this.lockedUntil > now;
  }

  isEmailVerified(): boolean {
    return this.emailVerifiedAt !== null;
  }

  isActive(): boolean {
    return this.status === UserStatus.Active && this.deletedAt === null;
  }

  mustChangePassword(now: Date = new Date()): boolean {
    return (
      now.getTime() - this.lastPasswordChangeAt.getTime() > PASSWORD_MAX_AGE_MS
    );
  }
}

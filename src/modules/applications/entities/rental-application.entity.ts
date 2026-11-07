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
import { decimalTransformer } from '../../../core/database/transformers/decimal.transformer';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { ApplicationDocument } from './application-document.entity';
import { ApplicationStatus } from './application.enums';

export {
  ApplicationDocumentCategory,
  ApplicationStatus,
} from './application.enums';

/** Dossier de candidature déposé par un locataire sur une annonce publiée. */
@Entity('rental_applications')
@Index('IDX_rental_applications_owner_created', ['ownerId', 'createdAt'])
@Index('IDX_rental_applications_applicant', ['applicantId'])
// Un seul dossier en attente par candidat et par bien.
@Index('UQ_rental_applications_pending', ['propertyId', 'applicantId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
export class RentalApplication {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_rental_applications_owner',
  })
  owner?: User;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_rental_applications_property',
  })
  property?: Property;

  @Column({ name: 'applicant_id', type: 'uuid' })
  applicantId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'applicant_id',
    foreignKeyConstraintName: 'FK_rental_applications_applicant',
  })
  applicant?: User;

  /** Identité figée au dépôt : le bailleur voit ce qui lui a été transmis. */
  @Column({ name: 'applicant_first_name', type: 'varchar', length: 100 })
  applicantFirstName!: string;

  @Column({ name: 'applicant_last_name', type: 'varchar', length: 100 })
  applicantLastName!: string;

  @Column({ name: 'applicant_email', type: 'varchar', length: 255 })
  applicantEmail!: string;

  @Column({ type: 'varchar', length: 100 })
  occupation!: string;

  @Column({
    name: 'monthly_income',
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  monthlyIncome!: number;

  @Column({ type: 'varchar', length: 1000, default: '' })
  comment!: string;

  @Column({
    type: 'enum',
    enum: ApplicationStatus,
    enumName: 'application_status',
    default: ApplicationStatus.Pending,
  })
  status!: ApplicationStatus;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  /** Fiche locataire créée (ou retrouvée) à l'acceptation. */
  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId!: string | null;

  @ManyToOne(() => Tenant, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_rental_applications_tenant',
  })
  tenant?: Tenant | null;

  /** Justificatifs supprimés (dossier refusé ou retiré). */
  @Column({ name: 'documents_purged_at', type: 'timestamptz', nullable: true })
  documentsPurgedAt!: Date | null;

  @OneToMany(() => ApplicationDocument, (document) => document.application)
  documents?: ApplicationDocument[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  isPending(): boolean {
    return this.status === ApplicationStatus.Pending;
  }
}

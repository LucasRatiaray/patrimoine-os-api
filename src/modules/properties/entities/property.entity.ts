import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../../core/database/transformers/decimal.transformer';
import { User } from '../../users/entities/user.entity';
import { PropertyComparison } from './property-comparison.entity';
import { PropertyFile } from './property-file.entity';

/** Valeurs exposées telles quelles par l'API : c'est le contrat du front. */
export enum PropertyStatus {
  Vacant = 'libre',
  Occupied = 'occupé',
  UnderWorks = 'travaux',
}

@Entity('properties')
@Index('IDX_properties_owner_created', ['ownerId', 'createdAt'])
@Check(
  'CHK_properties_amounts_positive',
  '"monthly_rent" >= 0 AND "charges" >= 0 AND "deposit" >= 0',
)
export class Property {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'owner_id',
    foreignKeyConstraintName: 'FK_properties_owner',
  })
  owner?: User;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'varchar', length: 255 })
  address!: string;

  @Column({
    type: 'enum',
    enum: PropertyStatus,
    enumName: 'property_status',
    default: PropertyStatus.Vacant,
  })
  status!: PropertyStatus;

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
    default: 0,
    transformer: decimalTransformer,
  })
  charges!: number;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  deposit!: number;

  @Column({ type: 'varchar', length: 50, default: '' })
  dpe!: string;

  /** Annonce publiée : le bien libre est proposé aux candidats. */
  @Column({ name: 'is_listed', type: 'boolean', default: false })
  listed!: boolean;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ name: 'image_url', type: 'varchar', length: 2048, nullable: true })
  imageUrl!: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  photos!: string[];

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: decimalTransformer,
  })
  latitude!: number | null;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: decimalTransformer,
  })
  longitude!: number | null;

  /** Photos et documents déposés (chargés à la demande). */
  @OneToMany(() => PropertyFile, (file) => file.property)
  files?: PropertyFile[];

  /** Comparatifs avant/après travaux (chargés à la demande). */
  @OneToMany(() => PropertyComparison, (comparison) => comparison.property)
  comparisons?: PropertyComparison[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt!: Date | null;
}

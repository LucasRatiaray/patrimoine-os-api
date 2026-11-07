import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { monthLabel } from '../../../shared/time/calendar';
import { IsCalendarDate } from '../../../shared/validation/is-calendar-date.decorator';
import { RentPayment, RentStatus } from '../entities/rent-payment.entity';
import {
  ReminderStatus,
  ReminderType,
  type RentReminder,
} from '../entities/rent-reminder.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// ---------- Requêtes ----------

export const RENT_STATUS_FILTERS = [
  'all',
  ...Object.values(RentStatus),
] as const;
export type RentStatusFilter = (typeof RENT_STATUS_FILTERS)[number];

export class ListRentsQueryDto {
  @ApiPropertyOptional({ enum: RENT_STATUS_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(RENT_STATUS_FILTERS)
  status: RentStatusFilter = 'all';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @ApiPropertyOptional({ example: '2026-06', description: 'Mois AAAA-MM' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'period doit être un mois au format AAAA-MM.',
  })
  period?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder: 'asc' | 'desc' = 'desc';
}

/** Statuts acceptés en écriture : « payé » enregistre un paiement, les autres l'annulent. */
const WRITABLE_STATUSES = [
  RentStatus.Paid,
  RentStatus.Late,
  RentStatus.Unpaid,
] as const;

export class UpdateRentStatusDto {
  @ApiProperty({ enum: WRITABLE_STATUSES })
  @IsIn(WRITABLE_STATUSES)
  status!: (typeof WRITABLE_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Par défaut : montant de l’échéance' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999.99)
  amountPaid?: number;

  @ApiPropertyOptional({ default: 'Virement bancaire' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  paymentMethod?: string;

  @ApiPropertyOptional({ description: 'Par défaut : aujourd’hui' })
  @IsOptional()
  @IsCalendarDate()
  paymentDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  comment?: string;
}

export class CreateReminderDto {
  @ApiProperty({ enum: ReminderType, default: ReminderType.Simple })
  @IsOptional()
  @IsEnum(ReminderType)
  type: ReminderType = ReminderType.Simple;
}

export class UpdateReminderStatusDto {
  @ApiProperty({ enum: ReminderStatus })
  @IsEnum(ReminderStatus)
  status!: ReminderStatus;
}

// ---------- Réponses ----------

export class RentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() leaseId!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() tenantName!: string;
  @ApiProperty() propertyId!: string;
  @ApiProperty() propertyName!: string;
  @ApiProperty() propertyAddress!: string;
  @ApiProperty({ description: 'Loyer + charges' }) amount!: number;
  @ApiProperty({
    description: 'Provision pour charges incluse dans le montant (quittance)',
  })
  charges!: number;
  @ApiProperty({ example: '2026-06-05' }) dueDate!: string;
  @ApiProperty({ enum: RentStatus }) status!: RentStatus;
  @ApiProperty({ example: 'Juin 2026' }) period!: string;
  @ApiProperty({ example: '2026-06' }) periodKey!: string;
  @ApiProperty() daysOverdue!: number;
  @ApiPropertyOptional() paymentDate?: string;
  @ApiPropertyOptional() paymentMethod?: string;
  @ApiPropertyOptional() amountPaid?: number;
  @ApiPropertyOptional() comment?: string;

  /** `rent.lease.property` et `rent.lease.tenant` doivent être chargés. */
  static fromEntity(rent: RentPayment, today: string): RentResponseDto {
    const lease = rent.lease;
    const tenant = lease?.tenant;

    return {
      id: rent.id,
      leaseId: rent.leaseId,
      tenantId: lease?.tenantId ?? '',
      tenantName: tenant ? `${tenant.firstName} ${tenant.lastName}` : '',
      propertyId: lease?.propertyId ?? '',
      propertyName: lease?.property?.name ?? '',
      propertyAddress: lease?.property?.address ?? '',
      amount: rent.amount,
      // Ventilation pour la quittance : charges du bail, plafonnées au montant.
      charges: Math.min(lease?.charges ?? 0, rent.amount),
      dueDate: rent.dueDate,
      status: rent.statusOn(today),
      period: monthLabel(rent.periodStart),
      periodKey: rent.periodStart.slice(0, 7),
      daysOverdue: rent.daysOverdue(today),
      paymentDate: rent.paymentDate ?? undefined,
      paymentMethod: rent.paymentMethod ?? undefined,
      amountPaid: rent.amountPaid ?? undefined,
      comment: rent.comment ?? undefined,
    };
  }
}

export class ReminderResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() rentId!: string;
  @ApiProperty({ enum: ReminderType }) type!: ReminderType;
  @ApiProperty({ example: '2026-06-10' }) date!: string;
  @ApiProperty({ enum: ReminderStatus }) status!: ReminderStatus;
  @ApiProperty() emailDelivered!: boolean;

  static fromEntity(reminder: RentReminder): ReminderResponseDto {
    return {
      id: reminder.id,
      rentId: reminder.rentId,
      type: reminder.type,
      date: reminder.sentOn,
      status: reminder.status,
      emailDelivered: reminder.emailDelivered,
    };
  }
}

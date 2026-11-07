import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../shared/validation/is-calendar-date.decorator';

export class TerminateLeaseDto {
  @ApiProperty({ example: '2026-12-31', description: 'Date de fin effective' })
  @IsCalendarDate()
  endDate!: string;
}

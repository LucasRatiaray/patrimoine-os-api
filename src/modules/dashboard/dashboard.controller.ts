import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../shared/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import { OwnerSummaryDto } from './dto/owner-summary.dto';
import { GetOwnerSummaryUseCase } from './use-cases/get-owner-summary.use-case';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly ownerSummary: GetOwnerSummaryUseCase) {}

  @Get('owner/summary')
  @Roles(UserRole.Owner)
  @ApiOperation({ summary: 'Indicateurs, alertes et activité du propriétaire' })
  @ApiResponse({ status: 200, type: OwnerSummaryDto })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
  summary(@CurrentUser() current: AuthenticatedUser): Promise<OwnerSummaryDto> {
    return this.ownerSummary.execute(current.id);
  }
}

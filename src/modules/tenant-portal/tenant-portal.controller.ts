import { Controller, Get, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../shared/decorators/roles.decorator';
import { todayInParis } from '../../shared/time/calendar';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { ReminderResponseDto, RentResponseDto } from '../rents/dto/rent.dto';
import { UserRole } from '../users/entities/user.entity';
import { PortalOverviewDto } from './dto/tenant-portal.dto';
import {
  GetPortalOverviewUseCase,
  ListPortalRemindersUseCase,
  ListPortalRentsUseCase,
} from './use-cases/tenant-portal.use-cases';

@ApiTags('tenant-portal')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux locataires' })
@Roles(UserRole.Tenant)
@Controller('tenant-portal')
export class TenantPortalController {
  constructor(
    private readonly overview: GetPortalOverviewUseCase,
    private readonly rents: ListPortalRentsUseCase,
    private readonly reminders: ListPortalRemindersUseCase,
  ) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Profil et baux du locataire (fiches créées à son e-mail)',
  })
  @ApiResponse({ status: 200, type: PortalOverviewDto })
  async getOverview(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<PortalOverviewDto> {
    const overview = await this.overview.execute(current.id);
    if (overview === null) {
      throw new UnauthorizedException('Authentification requise.');
    }
    return overview;
  }

  @Get('rents')
  @ApiOperation({ summary: 'Échéances de loyer du locataire' })
  @ApiResponse({ status: 200, type: [RentResponseDto] })
  async listRents(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<RentResponseDto[]> {
    const today = todayInParis();
    const rents = await this.rents.execute(current.id, today);
    return rents.map((rent) => RentResponseDto.fromEntity(rent, today));
  }

  @Get('reminders')
  @ApiOperation({ summary: 'Relances reçues par le locataire' })
  @ApiResponse({ status: 200, type: [ReminderResponseDto] })
  async listReminders(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<ReminderResponseDto[]> {
    const reminders = await this.reminders.execute(current.id);
    return reminders.map((r) => ReminderResponseDto.fromEntity(r));
  }
}

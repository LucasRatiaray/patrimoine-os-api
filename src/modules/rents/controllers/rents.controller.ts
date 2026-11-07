import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { todayInParis } from '../../../shared/time/calendar';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../users/entities/user.entity';
import {
  CreateReminderDto,
  ListRentsQueryDto,
  ReminderResponseDto,
  RentResponseDto,
  UpdateReminderStatusDto,
  UpdateRentStatusDto,
} from '../dto/rent.dto';
import {
  CreateReminderUseCase,
  ListRemindersUseCase,
  ListRentsUseCase,
  UpdateReminderStatusUseCase,
  UpdateRentStatusUseCase,
} from '../use-cases/rents.use-cases';

const RENT_NOT_FOUND = 'Échéance introuvable.';

@ApiTags('rents')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
@Roles(UserRole.Owner)
@Controller()
export class RentsController {
  constructor(
    private readonly listRents: ListRentsUseCase,
    private readonly updateRentStatus: UpdateRentStatusUseCase,
    private readonly listReminders: ListRemindersUseCase,
    private readonly createReminder: CreateReminderUseCase,
    private readonly updateReminderStatus: UpdateReminderStatusUseCase,
  ) {}

  @Get('rents')
  @ApiOperation({
    summary: 'Échéances de loyer (générées depuis les baux), filtrables',
  })
  @ApiResponse({ status: 200, type: [RentResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListRentsQueryDto,
  ): Promise<RentResponseDto[]> {
    const today = todayInParis();
    const rents = await this.listRents.execute(current.id, query, today);
    return rents.map((rent) => RentResponseDto.fromEntity(rent, today));
  }

  @Put('rents/:id/status')
  @ApiOperation({
    summary: 'Enregistrer (« payé ») ou annuler le paiement d’une échéance',
  })
  @ApiResponse({ status: 200, type: RentResponseDto })
  @ApiResponse({ status: 404, description: RENT_NOT_FOUND })
  async updateStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRentStatusDto,
  ): Promise<RentResponseDto> {
    const today = todayInParis();
    const result = await this.updateRentStatus.execute(
      current.id,
      id,
      dto,
      today,
    );
    if (!result.ok) {
      throw new NotFoundException(RENT_NOT_FOUND);
    }
    return RentResponseDto.fromEntity(result.value, today);
  }

  @Get('rents/:id/reminders')
  @ApiOperation({ summary: 'Historique des relances d’une échéance' })
  @ApiResponse({ status: 200, type: [ReminderResponseDto] })
  @ApiResponse({ status: 404, description: RENT_NOT_FOUND })
  async reminders(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReminderResponseDto[]> {
    const result = await this.listReminders.execute(current.id, id);
    if (!result.ok) {
      throw new NotFoundException(RENT_NOT_FOUND);
    }
    return result.value.map((r) => ReminderResponseDto.fromEntity(r));
  }

  @Post('rents/:id/reminders')
  @ApiOperation({
    summary: 'Relancer le locataire par e-mail (simple ou mise en demeure)',
  })
  @ApiResponse({ status: 201, type: ReminderResponseDto })
  @ApiResponse({ status: 404, description: RENT_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Échéance non en retard' })
  async remind(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReminderDto,
  ): Promise<ReminderResponseDto> {
    const result = await this.createReminder.execute(current.id, id, dto.type);

    if (result.ok) {
      return ReminderResponseDto.fromEntity(result.value);
    }

    switch (result.error.code) {
      case 'RENT_NOT_FOUND':
        throw new NotFoundException(RENT_NOT_FOUND);
      case 'RENT_NOT_OVERDUE':
        throw new ConflictException(
          'Seule une échéance en retard ou impayée peut être relancée.',
        );
    }
  }

  @Put('reminders/:id/status')
  @ApiOperation({ summary: 'Mettre à jour le suivi d’une relance' })
  @ApiResponse({ status: 200, type: ReminderResponseDto })
  @ApiResponse({ status: 404, description: 'Relance introuvable' })
  async updateReminder(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReminderStatusDto,
  ): Promise<ReminderResponseDto> {
    const result = await this.updateReminderStatus.execute(
      current.id,
      id,
      dto.status,
    );
    if (!result.ok) {
      throw new NotFoundException('Relance introuvable.');
    }
    return ReminderResponseDto.fromEntity(result.value);
  }
}

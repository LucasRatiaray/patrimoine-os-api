import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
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
import {
  CreateIncidentDto,
  IncidentResponseDto,
  UpdateIncidentStatusDto,
} from './dto/incident.dto';
import {
  CreateIncidentUseCase,
  GetIncidentUseCase,
  ListIncidentsUseCase,
  UpdateIncidentStatusUseCase,
} from './use-cases/incidents.use-cases';

const INCIDENT_NOT_FOUND = 'Incident introuvable.';

@ApiTags('incidents')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Roles(UserRole.Owner, UserRole.Tenant)
@Controller('incidents')
export class IncidentsController {
  constructor(
    private readonly listIncidents: ListIncidentsUseCase,
    private readonly getIncident: GetIncidentUseCase,
    private readonly createIncident: CreateIncidentUseCase,
    private readonly updateStatus: UpdateIncidentStatusUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Incidents visibles (propriétaire : ses biens ; locataire : les siens)',
  })
  @ApiResponse({ status: 200, type: [IncidentResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<IncidentResponseDto[]> {
    const incidents = await this.listIncidents.execute(current);
    return incidents.map((i) => IncidentResponseDto.fromEntity(i));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail et historique d’un incident' })
  @ApiResponse({ status: 200, type: IncidentResponseDto })
  @ApiResponse({ status: 404, description: INCIDENT_NOT_FOUND })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<IncidentResponseDto> {
    return this.load(current, id);
  }

  @Post()
  @Roles(UserRole.Tenant)
  @ApiOperation({ summary: 'Signaler un incident (locataire, bail en cours)' })
  @ApiResponse({ status: 201, type: IncidentResponseDto })
  @ApiResponse({ status: 404, description: 'Bail en cours introuvable' })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreateIncidentDto,
  ): Promise<IncidentResponseDto> {
    const result = await this.createIncident.execute(current.id, dto);
    if (!result.ok) {
      throw new NotFoundException('Aucun bail en cours ne correspond.');
    }
    return this.load(current, result.value);
  }

  @Put(':id/status')
  @ApiOperation({
    summary:
      'Changer le statut (propriétaire) ou annuler un signalement non traité (locataire)',
  })
  @ApiResponse({ status: 200, type: IncidentResponseDto })
  @ApiResponse({ status: 403, description: 'Transition non autorisée' })
  @ApiResponse({ status: 404, description: INCIDENT_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Incident déjà clos' })
  async changeStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentStatusDto,
  ): Promise<IncidentResponseDto> {
    const result = await this.updateStatus.execute(current, id, dto);

    if (!result.ok) {
      switch (result.error.code) {
        case 'INCIDENT_NOT_FOUND':
          throw new NotFoundException(INCIDENT_NOT_FOUND);
        case 'INCIDENT_CLOSED':
          throw new ConflictException('Cet incident est déjà clos.');
        case 'TRANSITION_NOT_ALLOWED':
          throw new ForbiddenException(
            'Ce changement de statut n’est pas autorisé.',
          );
      }
    }

    return this.load(current, id);
  }

  private async load(
    user: AuthenticatedUser,
    id: string,
  ): Promise<IncidentResponseDto> {
    const result = await this.getIncident.execute(user, id);
    if (!result.ok) {
      throw new NotFoundException(INCIDENT_NOT_FOUND);
    }
    return IncidentResponseDto.fromEntity(result.value);
  }
}

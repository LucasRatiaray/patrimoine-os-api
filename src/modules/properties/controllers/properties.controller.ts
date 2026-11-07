import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
import type { Result } from '../../../shared/result';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../users/entities/user.entity';
import { CreatePropertyDto } from '../dto/create-property.dto';
import { ListPropertiesQueryDto } from '../dto/list-properties-query.dto';
import {
  PaginatedPropertiesResponseDto,
  PropertyResponseDto,
} from '../dto/property-response.dto';
import { UpdatePropertyDto } from '../dto/update-property.dto';
import type { Property } from '../entities/property.entity';
import { ActiveLeaseReader } from '../services/active-lease.reader';
import {
  CreatePropertyUseCase,
  type StatusManagedByLease,
} from '../use-cases/create-property.use-case';
import { DeletePropertyUseCase } from '../use-cases/delete-property.use-case';
import {
  GetPropertyUseCase,
  type PropertyNotFound,
} from '../use-cases/get-property.use-case';
import { ListPropertiesUseCase } from '../use-cases/list-properties.use-case';
import { UpdatePropertyUseCase } from '../use-cases/update-property.use-case';

function unwrap<T>(
  result: Result<T, PropertyNotFound | StatusManagedByLease>,
): T {
  if (result.ok) {
    return result.value;
  }
  if (result.error.code === 'STATUS_MANAGED_BY_LEASE') {
    throw new ConflictException(
      'Le statut « occupé » suit les baux : créez un bail pour louer le bien, résiliez-le pour le libérer.',
    );
  }
  throw new NotFoundException('Bien introuvable.');
}

@ApiTags('properties')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
@Roles(UserRole.Owner)
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly listProperties: ListPropertiesUseCase,
    private readonly getProperty: GetPropertyUseCase,
    private readonly createProperty: CreatePropertyUseCase,
    private readonly updateProperty: UpdatePropertyUseCase,
    private readonly deleteProperty: DeletePropertyUseCase,
    private readonly activeLeases: ActiveLeaseReader,
  ) {}

  /** Ajoute à chaque bien le locataire et les dates du bail en cours. */
  private async present(
    properties: Property[],
  ): Promise<PropertyResponseDto[]> {
    const leases = await this.activeLeases.byProperty(
      properties.map((p) => p.id),
    );
    return properties.map((p) =>
      PropertyResponseDto.fromEntity(p, leases.get(p.id)),
    );
  }

  @Get()
  @ApiOperation({ summary: 'Lister ses biens (recherche, filtre, tri, pages)' })
  @ApiResponse({ status: 200, type: PaginatedPropertiesResponseDto })
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListPropertiesQueryDto,
  ): Promise<PaginatedPropertiesResponseDto> {
    const page = await this.listProperties.execute(current.id, query);

    return {
      ...page,
      properties: await this.present(page.properties),
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un bien' })
  @ApiResponse({ status: 200, type: PropertyResponseDto })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(await this.getProperty.execute(current.id, id));
    const [response] = await this.present([property]);
    return response;
  }

  @Post()
  @ApiOperation({ summary: 'Ajouter un bien' })
  @ApiResponse({ status: 201, type: PropertyResponseDto })
  @ApiResponse({
    status: 409,
    description: 'Statut « occupé » réservé aux baux',
  })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreatePropertyDto,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(await this.createProperty.execute(current.id, dto));
    return PropertyResponseDto.fromEntity(property);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Modifier un bien (champs fournis uniquement)' })
  @ApiResponse({ status: 200, type: PropertyResponseDto })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({
    status: 409,
    description: 'Statut « occupé » posé ou retiré hors bail',
  })
  async update(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(
      await this.updateProperty.execute(current.id, id, dto),
    );
    const [response] = await this.present([property]);
    return response;
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un bien sans bail en cours' })
  @ApiResponse({ status: 204, description: 'Bien supprimé' })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({ status: 409, description: 'Bail en cours' })
  async remove(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    const result = await this.deleteProperty.execute(current.id, id);
    if (result.ok) {
      return;
    }

    switch (result.error.code) {
      case 'PROPERTY_NOT_FOUND':
        throw new NotFoundException('Bien introuvable.');
      case 'PROPERTY_HAS_ACTIVE_LEASE':
        throw new ConflictException(
          'Ce bien a un bail en cours : résiliez-le avant de le supprimer.',
        );
    }
  }
}

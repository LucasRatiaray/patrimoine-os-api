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
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../users/entities/user.entity';
import { CreateTenantDto } from '../dto/create-tenant.dto';
import { ListTenantsQueryDto } from '../dto/list-tenants-query.dto';
import { TenantResponseDto } from '../dto/tenant-response.dto';
import { UpdateTenantDto } from '../dto/update-tenant.dto';
import {
  CreateTenantUseCase,
  DeleteTenantUseCase,
  GetTenantUseCase,
  ListTenantsUseCase,
  UpdateTenantUseCase,
  type TenantView,
} from '../use-cases/tenant.use-cases';

const TENANT_NOT_FOUND = 'Locataire introuvable.';
const toResponse = ({ tenant, leases }: TenantView) =>
  TenantResponseDto.fromEntity(tenant, leases);

@ApiTags('tenants')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
@Roles(UserRole.Owner)
@Controller('tenants')
export class TenantsController {
  constructor(
    private readonly listTenants: ListTenantsUseCase,
    private readonly getTenant: GetTenantUseCase,
    private readonly createTenant: CreateTenantUseCase,
    private readonly updateTenant: UpdateTenantUseCase,
    private readonly deleteTenant: DeleteTenantUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lister ses locataires avec leurs baux' })
  @ApiResponse({ status: 200, type: [TenantResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListTenantsQueryDto,
  ): Promise<TenantResponseDto[]> {
    const views = await this.listTenants.execute(current.id, query.search);
    return views.map(toResponse);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un locataire' })
  @ApiResponse({ status: 200, type: TenantResponseDto })
  @ApiResponse({ status: 404, description: TENANT_NOT_FOUND })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TenantResponseDto> {
    const result = await this.getTenant.execute(current.id, id);
    if (!result.ok) {
      throw new NotFoundException(TENANT_NOT_FOUND);
    }
    return toResponse(result.value);
  }

  @Post()
  @ApiOperation({ summary: 'Ajouter un locataire' })
  @ApiResponse({ status: 201, type: TenantResponseDto })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreateTenantDto,
  ): Promise<TenantResponseDto> {
    return toResponse(await this.createTenant.execute(current.id, dto));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Modifier un locataire (champs fournis uniquement)',
  })
  @ApiResponse({ status: 200, type: TenantResponseDto })
  @ApiResponse({ status: 404, description: TENANT_NOT_FOUND })
  async update(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTenantDto,
  ): Promise<TenantResponseDto> {
    const result = await this.updateTenant.execute(current.id, id, dto);
    if (!result.ok) {
      throw new NotFoundException(TENANT_NOT_FOUND);
    }
    return toResponse(result.value);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un locataire sans bail en cours' })
  @ApiResponse({ status: 204, description: 'Locataire supprimé' })
  @ApiResponse({ status: 404, description: TENANT_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Bail en cours' })
  async remove(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    const result = await this.deleteTenant.execute(current.id, id);
    if (result.ok) {
      return;
    }

    switch (result.error.code) {
      case 'TENANT_NOT_FOUND':
        throw new NotFoundException(TENANT_NOT_FOUND);
      case 'TENANT_HAS_ACTIVE_LEASE':
        throw new ConflictException(
          'Ce locataire a un bail en cours : résiliez-le avant de le supprimer.',
        );
    }
  }
}

import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../shared/decorators/roles.decorator';
import type { Result } from '../../shared/result';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import {
  AdminOverviewDto,
  AdminUserDto,
  AdminUserPageDto,
  ListAdminUsersQueryDto,
  UpdateUserStatusDto,
} from './dto/admin.dto';
import { GetAdminOverviewUseCase } from './use-cases/admin-overview.use-case';
import {
  AdminUserActionsUseCase,
  type AdminUserActionError,
  ListAdminUsersUseCase,
} from './use-cases/admin-users.use-cases';

function unwrap(
  result: Result<AdminUserDto, AdminUserActionError>,
): AdminUserDto {
  if (result.ok) return result.value;
  switch (result.error.code) {
    case 'USER_NOT_FOUND':
      throw new NotFoundException('Compte introuvable.');
    case 'CANNOT_CHANGE_SELF':
      throw new ForbiddenException(
        'Vous ne pouvez pas modifier votre propre compte ici.',
      );
    case 'CANNOT_CHANGE_ADMIN':
      throw new ForbiddenException(
        'Le compte d’un autre administrateur ne peut pas être modifié.',
      );
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux administrateurs' })
@Roles(UserRole.Admin)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly overview: GetAdminOverviewUseCase,
    private readonly listUsers: ListAdminUsersUseCase,
    private readonly userActions: AdminUserActionsUseCase,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'Indicateurs de la plateforme et état du service' })
  @ApiResponse({ status: 200, type: AdminOverviewDto })
  getOverview(): Promise<AdminOverviewDto> {
    return this.overview.execute();
  }

  @Get('users')
  @ApiOperation({ summary: 'Lister les comptes (recherche, rôle, statut)' })
  @ApiResponse({ status: 200, type: AdminUserPageDto })
  list(@Query() query: ListAdminUsersQueryDto): Promise<AdminUserPageDto> {
    return this.listUsers.execute(query);
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Suspendre ou réactiver un compte' })
  @ApiResponse({ status: 200, type: AdminUserDto })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  async setStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ): Promise<AdminUserDto> {
    return unwrap(await this.userActions.setStatus(current.id, id, dto.status));
  }

  @Post('users/:id/unlock')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Déverrouiller un compte bloqué après des échecs de connexion',
  })
  @ApiResponse({ status: 200, type: AdminUserDto })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  async unlock(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminUserDto> {
    return unwrap(await this.userActions.unlock(current.id, id));
  }
}

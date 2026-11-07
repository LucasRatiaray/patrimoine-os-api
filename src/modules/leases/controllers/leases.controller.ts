import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CreateLeaseDto } from '../dto/create-lease.dto';
import { LeaseResponseDto } from '../dto/lease-response.dto';
import { ListLeasesQueryDto } from '../dto/list-leases-query.dto';
import { TerminateLeaseDto } from '../dto/terminate-lease.dto';
import { CreateLeaseUseCase } from '../use-cases/create-lease.use-case';
import {
  GetLeaseUseCase,
  ListLeasesUseCase,
} from '../use-cases/lease-queries.use-cases';
import { TerminateLeaseUseCase } from '../use-cases/terminate-lease.use-case';

const LEASE_NOT_FOUND = 'Bail introuvable.';

@ApiTags('leases')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
@Roles(UserRole.Owner)
@Controller('leases')
export class LeasesController {
  constructor(
    private readonly listLeases: ListLeasesUseCase,
    private readonly getLease: GetLeaseUseCase,
    private readonly createLease: CreateLeaseUseCase,
    private readonly terminateLease: TerminateLeaseUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Lister ses baux (filtres bien, locataire, statut)',
  })
  @ApiResponse({ status: 200, type: [LeaseResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListLeasesQueryDto,
  ): Promise<LeaseResponseDto[]> {
    const leases = await this.listLeases.execute(current.id, query);
    return leases.map((lease) => LeaseResponseDto.fromEntity(lease));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un bail' })
  @ApiResponse({ status: 200, type: LeaseResponseDto })
  @ApiResponse({ status: 404, description: LEASE_NOT_FOUND })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<LeaseResponseDto> {
    return this.loadResponse(current.id, id);
  }

  @Post()
  @ApiOperation({
    summary: 'Signer un bail : le bien passe « occupé » aux conditions du bail',
  })
  @ApiResponse({ status: 201, type: LeaseResponseDto })
  @ApiResponse({ status: 400, description: 'Dates incohérentes' })
  @ApiResponse({ status: 404, description: 'Bien ou locataire introuvable' })
  @ApiResponse({
    status: 409,
    description: 'Bien déjà loué ou locataire ayant déjà un bail en cours',
  })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreateLeaseDto,
  ): Promise<LeaseResponseDto> {
    const result = await this.createLease.execute(current.id, dto);

    if (result.ok) {
      return LeaseResponseDto.fromEntity(result.value);
    }

    switch (result.error.code) {
      case 'PROPERTY_NOT_FOUND':
        throw new NotFoundException('Bien introuvable.');
      case 'TENANT_NOT_FOUND':
        throw new NotFoundException('Locataire introuvable.');
      case 'INVALID_DATES':
        throw new BadRequestException(
          'La date de fin doit être postérieure à la date de début.',
        );
      case 'PROPERTY_ALREADY_LEASED':
        throw new ConflictException('Ce bien a déjà un bail en cours.');
      case 'TENANT_ALREADY_HAS_LEASE':
        throw new ConflictException('Ce locataire a déjà un bail en cours.');
    }
  }

  @Post(':id/terminate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Résilier un bail : le bien redevient libre' })
  @ApiResponse({ status: 200, type: LeaseResponseDto })
  @ApiResponse({ status: 400, description: 'Date antérieure au début du bail' })
  @ApiResponse({ status: 404, description: LEASE_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Bail déjà résilié' })
  async terminate(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TerminateLeaseDto,
  ): Promise<LeaseResponseDto> {
    const result = await this.terminateLease.execute(
      current.id,
      id,
      dto.endDate,
    );

    if (!result.ok) {
      switch (result.error.code) {
        case 'LEASE_NOT_FOUND':
          throw new NotFoundException(LEASE_NOT_FOUND);
        case 'LEASE_ALREADY_TERMINATED':
          throw new ConflictException('Ce bail est déjà résilié.');
        case 'INVALID_DATES':
          throw new BadRequestException(
            'La date de fin ne peut pas précéder le début du bail.',
          );
      }
    }

    return this.loadResponse(current.id, id);
  }

  private async loadResponse(
    ownerId: string,
    leaseId: string,
  ): Promise<LeaseResponseDto> {
    const result = await this.getLease.execute(ownerId, leaseId);
    if (!result.ok) {
      throw new NotFoundException(LEASE_NOT_FOUND);
    }
    return LeaseResponseDto.fromEntity(result.value);
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';

// --- Vue d'ensemble ---

export class AdminUsersStatsDto {
  @ApiProperty() total!: number;
  @ApiProperty() owners!: number;
  @ApiProperty() tenants!: number;
  @ApiProperty() admins!: number;
  @ApiProperty({ description: 'Comptes créés ces 30 derniers jours' })
  newLast30Days!: number;
  @ApiProperty({ description: 'Comptes connectés ces 30 derniers jours' })
  activeLast30Days!: number;
  @ApiProperty({ description: 'Part des comptes à e-mail vérifié (%)' })
  verifiedRate!: number;
  @ApiProperty({
    description: 'Part des comptes avec double authentification (%)',
  })
  twoFactorRate!: number;
  @ApiProperty({ description: 'Comptes suspendus ou bloqués' })
  suspended!: number;
  @ApiProperty({
    description: 'Comptes verrouillés après des échecs de connexion',
  })
  locked!: number;
}

export class AdminSignupMonthDto {
  @ApiProperty({ example: '2026-12' }) month!: string;
  @ApiProperty({ example: 'Décembre 2026' }) label!: string;
  @ApiProperty() owners!: number;
  @ApiProperty() tenants!: number;
}

export class AdminActivityStatsDto {
  @ApiProperty() properties!: number;
  @ApiProperty() vacantProperties!: number;
  @ApiProperty() occupiedProperties!: number;
  @ApiProperty() propertiesUnderWorks!: number;
  @ApiProperty() listedProperties!: number;
  @ApiProperty() activeLeases!: number;
  @ApiProperty({ description: 'Loyers encaissés ce mois-ci (€)' })
  rentsCollectedThisMonth!: number;
  @ApiProperty({ description: 'Échéances en retard ou impayées' })
  overdueRents!: number;
  @ApiProperty({ description: 'Montant restant dû sur ces échéances (€)' })
  overdueAmount!: number;
  @ApiProperty() openIncidents!: number;
  @ApiProperty() pendingApplications!: number;
}

export class AdminSystemDto {
  @ApiProperty({ enum: ['up', 'down'] }) database!: 'up' | 'down';
  @ApiProperty({ nullable: true, type: Number }) databaseLatencyMs!:
    number | null;
  @ApiProperty() uptimeSeconds!: number;
  @ApiProperty() nodeVersion!: string;
  @ApiProperty() memoryRssMb!: number;
  @ApiProperty() environment!: string;
  @ApiProperty() checkedAt!: string;
}

export class AdminOverviewDto {
  @ApiProperty({ type: AdminUsersStatsDto }) users!: AdminUsersStatsDto;
  @ApiProperty({ type: [AdminSignupMonthDto] }) signups!: AdminSignupMonthDto[];
  @ApiProperty({ type: AdminActivityStatsDto })
  activity!: AdminActivityStatsDto;
  @ApiProperty({ type: AdminSystemDto }) system!: AdminSystemDto;
}

// --- Comptes ---

export const ADMIN_ROLE_FILTERS = ['all', ...Object.values(UserRole)] as const;
export const ADMIN_STATUS_FILTERS = [
  'all',
  'active',
  'suspended',
  'locked',
  'unverified',
] as const;

export class ListAdminUsersQueryDto {
  @ApiPropertyOptional({ description: 'Nom, prénom ou e-mail' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ADMIN_ROLE_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(ADMIN_ROLE_FILTERS)
  role: (typeof ADMIN_ROLE_FILTERS)[number] = 'all';

  @ApiPropertyOptional({ enum: ADMIN_STATUS_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(ADMIN_STATUS_FILTERS)
  status: (typeof ADMIN_STATUS_FILTERS)[number] = 'all';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(100)
  pageSize = 20;
}

export class AdminUserDto {
  @ApiProperty() id!: string;
  @ApiProperty() email!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty({ enum: UserRole }) role!: UserRole;
  @ApiProperty({ enum: UserStatus }) status!: UserStatus;
  @ApiProperty() emailVerified!: boolean;
  @ApiProperty() twoFactorEnabled!: boolean;
  @ApiProperty({ description: 'Compte relié à Google' }) googleLinked!: boolean;
  @ApiProperty({ nullable: true, type: String }) lockedUntil!: Date | null;
  @ApiProperty({ nullable: true, type: String }) lastLoginAt!: Date | null;
  @ApiProperty() createdAt!: Date;

  static fromEntity(user: User, now = new Date()): AdminUserDto {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      status: user.status,
      emailVerified: user.emailVerifiedAt !== null,
      twoFactorEnabled: user.twoFactorEnabled,
      googleLinked: user.googleId !== null,
      lockedUntil: user.isLocked(now) ? user.lockedUntil : null,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    };
  }
}

export class AdminUserPageDto {
  @ApiProperty({ type: [AdminUserDto] }) items!: AdminUserDto[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: [UserStatus.Active, UserStatus.Suspended] })
  @IsIn([UserStatus.Active, UserStatus.Suspended])
  status!: UserStatus.Active | UserStatus.Suspended;
}

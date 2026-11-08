import { Body, Controller, Delete, HttpCode, Put } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../shared/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import {
  RegisterPushDeviceDto,
  UnregisterPushDeviceDto,
} from './dto/push-device.dto';
import {
  RegisterPushDeviceUseCase,
  UnregisterPushDeviceUseCase,
} from './use-cases/push-devices.use-cases';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Roles(UserRole.Owner, UserRole.Tenant)
@Controller('notifications/devices')
export class NotificationsController {
  constructor(
    private readonly register: RegisterPushDeviceUseCase,
    private readonly unregister: UnregisterPushDeviceUseCase,
  ) {}

  @Put()
  @HttpCode(204)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary: 'Enregistrer l’appareil pour recevoir les notifications push',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'Jeton Expo invalide' })
  async put(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: RegisterPushDeviceDto,
  ): Promise<void> {
    await this.register.execute(current.id, dto.token, dto.platform);
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Ne plus recevoir de notifications sur cet appareil',
  })
  @ApiResponse({ status: 204 })
  async remove(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: UnregisterPushDeviceDto,
  ): Promise<void> {
    await this.unregister.execute(current.id, dto.token);
  }
}

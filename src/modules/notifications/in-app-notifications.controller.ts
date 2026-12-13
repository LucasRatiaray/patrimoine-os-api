import {
  Controller,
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
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import {
  ListNotificationsQueryDto,
  NotificationListDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { InAppNotificationsUseCases } from './use-cases/in-app-notifications.use-cases';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Controller('notifications')
export class InAppNotificationsController {
  constructor(private readonly notifications: InAppNotificationsUseCases) {}

  @Get()
  @ApiOperation({ summary: 'Dernières notifications du compte' })
  @ApiResponse({ status: 200, type: NotificationListDto })
  list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<NotificationListDto> {
    return this.notifications.list(current.id, query.limit, query.unreadOnly);
  }

  /** Interrogé régulièrement par l'application pour le badge de la cloche. */
  @Get('unread-count')
  @SkipThrottle()
  @ApiOperation({ summary: 'Nombre de notifications non lues' })
  @ApiResponse({ status: 200, type: UnreadCountDto })
  async unreadCount(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<UnreadCountDto> {
    return { count: await this.notifications.unreadCount(current.id) };
  }

  @Patch(':id/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Marquer une notification comme lue' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'Notification introuvable' })
  async markRead(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    if (!(await this.notifications.markRead(current.id, id))) {
      throw new NotFoundException('Notification introuvable.');
    }
  }

  @Post('read-all')
  @HttpCode(204)
  @ApiOperation({ summary: 'Tout marquer comme lu' })
  @ApiResponse({ status: 204 })
  async markAllRead(@CurrentUser() current: AuthenticatedUser): Promise<void> {
    await this.notifications.markAllRead(current.id);
  }
}

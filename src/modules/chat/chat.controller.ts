import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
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
import { Roles } from '../../shared/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import {
  ChatMessageDto,
  ConversationDto,
  ListMessagesQueryDto,
  SendMessageDto,
  UnreadCountDto,
} from './dto/chat.dto';

const CONVERSATION_NOT_FOUND = 'Conversation introuvable.';

@ApiTags('chat')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Roles(UserRole.Owner, UserRole.Tenant)
@Controller('conversations')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Conversations (une par bail en cours, ou terminé avec des messages)',
  })
  @ApiResponse({ status: 200, type: [ConversationDto] })
  list(@CurrentUser() current: AuthenticatedUser): Promise<ConversationDto[]> {
    return this.chat.list(current);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Nombre de conversations et de messages non lus' })
  @ApiResponse({ status: 200, type: UnreadCountDto })
  unread(@CurrentUser() current: AuthenticatedUser): Promise<UnreadCountDto> {
    return this.chat.unreadCount(current);
  }

  @Get(':id/messages')
  @ApiOperation({ summary: 'Historique, du plus ancien au plus récent' })
  @ApiResponse({ status: 200, type: [ChatMessageDto] })
  @ApiResponse({ status: 404, description: CONVERSATION_NOT_FOUND })
  async history(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListMessagesQueryDto,
  ): Promise<ChatMessageDto[]> {
    const result = await this.chat.history(
      current,
      id,
      query.before,
      query.limit,
    );
    if (!result.ok) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return result.value;
  }

  @Post(':id/messages')
  @ApiOperation({
    summary: 'Envoyer un message (poussé en temps réel aux participants)',
  })
  @ApiResponse({ status: 201, type: ChatMessageDto })
  @ApiResponse({ status: 404, description: CONVERSATION_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Bail terminé : lecture seule' })
  async send(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ): Promise<ChatMessageDto> {
    const result = await this.chat.send(current, id, dto.content);
    if (!result.ok) {
      if (result.error.code === 'CONVERSATION_CLOSED') {
        throw new ConflictException(
          'Le bail est terminé : la conversation est en lecture seule.',
        );
      }
      throw new NotFoundException(CONVERSATION_NOT_FOUND);
    }
    this.gateway.broadcast(result.value.message, result.value.recipients);
    return result.value.message;
  }

  @Post(':id/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Marquer la conversation comme lue' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: CONVERSATION_NOT_FOUND })
  async read(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    const result = await this.chat.markRead(current, id);
    if (!result.ok) throw new NotFoundException(CONVERSATION_NOT_FOUND);
  }
}

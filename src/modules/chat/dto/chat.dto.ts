import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../users/entities/user.entity';
import {
  ChatMessage,
  MAX_MESSAGE_LENGTH,
} from '../entities/chat-message.entity';

export class SendMessageDto {
  @ApiProperty({ maxLength: MAX_MESSAGE_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_MESSAGE_LENGTH)
  content!: string;
}

export class ListMessagesQueryDto {
  @ApiPropertyOptional({
    description:
      'Messages antérieurs à cette date (ISO 8601), pour remonter l’historique',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;

  @ApiPropertyOptional({ default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ChatMessageDto {
  @ApiProperty() id!: string;
  @ApiProperty() conversationId!: string;
  @ApiPropertyOptional() senderId?: string;
  @ApiProperty() senderName!: string;
  @ApiProperty({ enum: UserRole }) senderRole!: UserRole;
  @ApiProperty() content!: string;
  @ApiProperty({ description: 'ISO 8601' }) timestamp!: string;

  static fromEntity(message: ChatMessage): ChatMessageDto {
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId ?? undefined,
      senderName: message.senderName,
      senderRole: message.senderRole,
      content: message.content,
      timestamp: message.createdAt.toISOString(),
    };
  }
}

export class ConversationDto {
  @ApiProperty() id!: string;
  @ApiProperty() leaseId!: string;
  @ApiProperty({
    description: 'Bail en cours : l’envoi n’est possible que dans ce cas',
  })
  active!: boolean;
  @ApiProperty() propertyId!: string;
  @ApiProperty() propertyName!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() tenantName!: string;
  @ApiProperty() ownerName!: string;
  @ApiProperty({ description: 'Interlocuteur vu par l’utilisateur connecté' })
  counterpartName!: string;
  @ApiProperty() unreadCount!: number;
  @ApiPropertyOptional({ type: ChatMessageDto }) lastMessage?: ChatMessageDto;
}

export class UnreadCountDto {
  @ApiProperty({ description: 'Conversations comportant des messages non lus' })
  conversations!: number;
  @ApiProperty() messages!: number;
}

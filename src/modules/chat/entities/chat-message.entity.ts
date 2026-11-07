import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User, UserRole } from '../../users/entities/user.entity';
import { Conversation } from './conversation.entity';

export const MAX_MESSAGE_LENGTH = 2000;

@Entity('chat_messages')
@Index('IDX_chat_messages_conversation_created', [
  'conversationId',
  'createdAt',
])
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @ManyToOne(() => Conversation, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'conversation_id',
    foreignKeyConstraintName: 'FK_chat_messages_conversation',
  })
  conversation?: Conversation;

  /** Auteur ; `null` si son compte a été supprimé (le nom reste affiché). */
  @Column({ name: 'sender_id', type: 'uuid', nullable: true })
  senderId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'sender_id',
    foreignKeyConstraintName: 'FK_chat_messages_sender',
  })
  sender?: User | null;

  @Column({ name: 'sender_name', type: 'varchar', length: 200 })
  senderName!: string;

  @Column({
    name: 'sender_role',
    type: 'enum',
    enum: UserRole,
    enumName: 'user_role',
  })
  senderRole!: UserRole;

  @Column({ type: 'varchar', length: MAX_MESSAGE_LENGTH })
  content!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

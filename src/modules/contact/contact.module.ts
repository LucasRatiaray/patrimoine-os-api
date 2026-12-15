import { Module } from '@nestjs/common';
import { ContactController } from './contact.controller';
import { SendContactMessageUseCase } from './use-cases/send-contact-message.use-case';

@Module({
  controllers: [ContactController],
  providers: [SendContactMessageUseCase],
})
export class ContactModule {}

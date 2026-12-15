import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../shared/decorators/public.decorator';
import { ContactMessageDto } from './dto/contact-message.dto';
import { SendContactMessageUseCase } from './use-cases/send-contact-message.use-case';

const ONE_HOUR = 60 * 60_000;

@ApiTags('contact')
@Controller('contact')
export class ContactController {
  constructor(private readonly sendMessage: SendContactMessageUseCase) {}

  // Route ouverte à tous : limite stricte contre l'envoi en masse.
  @Public()
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { ttl: ONE_HOUR, limit: 5 } })
  @ApiOperation({ summary: 'Envoyer un message à l’équipe ou au DPO' })
  @ApiResponse({ status: 204, description: 'Message transmis' })
  @ApiResponse({ status: 429, description: 'Trop de messages' })
  @ApiResponse({ status: 503, description: 'Message non transmis' })
  async send(@Body() dto: ContactMessageDto): Promise<void> {
    const result = await this.sendMessage.execute(dto);

    if (!result.ok) {
      throw new ServiceUnavailableException(
        'Votre message n’a pas pu être transmis. Réessayez plus tard.',
      );
    }
  }
}

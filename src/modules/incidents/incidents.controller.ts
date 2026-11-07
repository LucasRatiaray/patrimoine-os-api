import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { FileStorageService } from '../../core/storage/file-storage.service';
import { Roles } from '../../shared/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import {
  CreateIncidentDto,
  IncidentResponseDto,
  UpdateIncidentStatusDto,
} from './dto/incident.dto';
import {
  CreateIncidentUseCase,
  GetIncidentUseCase,
  ListIncidentsUseCase,
  UpdateIncidentStatusUseCase,
} from './use-cases/incidents.use-cases';
import {
  AddIncidentAttachmentsUseCase,
  GetIncidentAttachmentUseCase,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_INCIDENT,
  MAX_FILES_PER_UPLOAD,
} from './use-cases/incident-attachments.use-cases';

const INCIDENT_NOT_FOUND = 'Incident introuvable.';

const uploadInterceptor = FilesInterceptor('files', MAX_FILES_PER_UPLOAD, {
  storage: memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_FILES_PER_UPLOAD },
});

@ApiTags('incidents')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Roles(UserRole.Owner, UserRole.Tenant)
@Controller('incidents')
export class IncidentsController {
  constructor(
    private readonly listIncidents: ListIncidentsUseCase,
    private readonly getIncident: GetIncidentUseCase,
    private readonly createIncident: CreateIncidentUseCase,
    private readonly updateStatus: UpdateIncidentStatusUseCase,
    private readonly addAttachments: AddIncidentAttachmentsUseCase,
    private readonly getAttachment: GetIncidentAttachmentUseCase,
    private readonly storage: FileStorageService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Incidents visibles (propriétaire : ses biens ; locataire : les siens)',
  })
  @ApiResponse({ status: 200, type: [IncidentResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<IncidentResponseDto[]> {
    const incidents = await this.listIncidents.execute(current);
    return incidents.map((i) => IncidentResponseDto.fromEntity(i));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail et historique d’un incident' })
  @ApiResponse({ status: 200, type: IncidentResponseDto })
  @ApiResponse({ status: 404, description: INCIDENT_NOT_FOUND })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<IncidentResponseDto> {
    return this.load(current, id);
  }

  @Post()
  @Roles(UserRole.Tenant)
  @ApiOperation({ summary: 'Signaler un incident (locataire, bail en cours)' })
  @ApiResponse({ status: 201, type: IncidentResponseDto })
  @ApiResponse({ status: 404, description: 'Bail en cours introuvable' })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreateIncidentDto,
  ): Promise<IncidentResponseDto> {
    const result = await this.createIncident.execute(current.id, dto);
    if (!result.ok) {
      throw new NotFoundException('Aucun bail en cours ne correspond.');
    }
    return this.load(current, result.value);
  }

  @Put(':id/status')
  @ApiOperation({
    summary:
      'Changer le statut (propriétaire) ou annuler un signalement non traité (locataire)',
  })
  @ApiResponse({ status: 200, type: IncidentResponseDto })
  @ApiResponse({ status: 403, description: 'Transition non autorisée' })
  @ApiResponse({ status: 404, description: INCIDENT_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Incident déjà clos' })
  async changeStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentStatusDto,
  ): Promise<IncidentResponseDto> {
    const result = await this.updateStatus.execute(current, id, dto);

    if (!result.ok) {
      switch (result.error.code) {
        case 'INCIDENT_NOT_FOUND':
          throw new NotFoundException(INCIDENT_NOT_FOUND);
        case 'INCIDENT_CLOSED':
          throw new ConflictException('Cet incident est déjà clos.');
        case 'TRANSITION_NOT_ALLOWED':
          throw new ForbiddenException(
            'Ce changement de statut n’est pas autorisé.',
          );
      }
    }

    return this.load(current, id);
  }

  @Post(':id/attachments')
  @UseInterceptors(uploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @ApiOperation({
    summary: `Joindre des photos (JPEG, PNG, WebP) ou des PDF : ${MAX_FILES_PER_UPLOAD} fichiers de 5 Mo maximum par envoi, ${MAX_ATTACHMENTS_PER_INCIDENT} par incident`,
  })
  @ApiResponse({ status: 201, type: IncidentResponseDto })
  @ApiResponse({ status: 400, description: 'Aucun fichier ou type refusé' })
  @ApiResponse({ status: 404, description: INCIDENT_NOT_FOUND })
  @ApiResponse({ status: 409, description: 'Incident clos ou limite atteinte' })
  @ApiResponse({ status: 413, description: 'Fichier trop volumineux' })
  async upload(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
  ): Promise<IncidentResponseDto> {
    const result = await this.addAttachments.execute(current, id, files ?? []);

    if (!result.ok) {
      const error = result.error;
      switch (error.code) {
        case 'NO_FILE':
          throw new BadRequestException(
            'Aucun fichier reçu (champ « files »).',
          );
        case 'UNSUPPORTED_FILE_TYPE':
          throw new BadRequestException(
            `« ${error.fileName} » n’est ni une image (JPEG, PNG, WebP) ni un PDF.`,
          );
        case 'INCIDENT_NOT_FOUND':
          throw new NotFoundException(INCIDENT_NOT_FOUND);
        case 'INCIDENT_CLOSED':
          throw new ConflictException('Cet incident est clos.');
        case 'TOO_MANY_ATTACHMENTS':
          throw new ConflictException(
            `Limite de ${MAX_ATTACHMENTS_PER_INCIDENT} pièces jointes : encore ${error.remaining} possible(s).`,
          );
      }
    }

    return this.load(current, id);
  }

  @Get(':id/attachments/:attachmentId')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({ summary: 'Télécharger une pièce jointe' })
  @ApiResponse({ status: 200, description: 'Contenu du fichier' })
  @ApiResponse({ status: 404, description: 'Pièce jointe introuvable' })
  async download(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ): Promise<StreamableFile> {
    const result = await this.getAttachment.execute(current, id, attachmentId);
    if (!result.ok) {
      throw new NotFoundException('Pièce jointe introuvable.');
    }

    const attachment = result.value;
    return new StreamableFile(this.storage.open(attachment.storageKey), {
      type: attachment.mimeType,
      length: attachment.sizeBytes,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
    });
  }

  private async load(
    user: AuthenticatedUser,
    id: string,
  ): Promise<IncidentResponseDto> {
    const result = await this.getIncident.execute(user, id);
    if (!result.ok) {
      throw new NotFoundException(INCIDENT_NOT_FOUND);
    }
    return IncidentResponseDto.fromEntity(result.value);
  }
}

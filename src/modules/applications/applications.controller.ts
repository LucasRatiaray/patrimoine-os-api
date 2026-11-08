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
import { FileFieldsInterceptor } from '@nestjs/platform-express';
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
  ApplicationResponseDto,
  ListingResponseDto,
  SubmitApplicationDto,
  UpdateApplicationStatusDto,
} from './dto/application.dto';
import { ApplicationDocumentCategory } from './entities/application.enums';
import {
  GetApplicationDocumentUseCase,
  GetApplicationUseCase,
  ListApplicationsUseCase,
  ListListingsUseCase,
  MAX_DOCUMENT_BYTES,
  SubmitApplicationUseCase,
  UpdateApplicationStatusUseCase,
  type DocumentsByCategory,
} from './use-cases/applications.use-cases';
import { GetListingPhotoUseCase } from '../properties/use-cases/property-files.use-cases';

const APPLICATION_NOT_FOUND = 'Dossier de candidature introuvable.';

const CATEGORY_LABELS: Record<ApplicationDocumentCategory, string> = {
  [ApplicationDocumentCategory.Identity]: 'la pièce d’identité',
  [ApplicationDocumentCategory.Residence]: 'le justificatif de domicile',
  [ApplicationDocumentCategory.Professional]:
    'le justificatif d’activité professionnelle',
  [ApplicationDocumentCategory.Tax]: 'l’avis d’imposition',
};

const documentsInterceptor = FileFieldsInterceptor(
  Object.values(ApplicationDocumentCategory).map((name) => ({
    name,
    maxCount: 1,
  })),
  {
    storage: memoryStorage(),
    limits: {
      fileSize: MAX_DOCUMENT_BYTES,
      files: Object.values(ApplicationDocumentCategory).length,
    },
  },
);

@ApiTags('applications')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@Controller()
export class ApplicationsController {
  constructor(
    private readonly listListings: ListListingsUseCase,
    private readonly listApplications: ListApplicationsUseCase,
    private readonly getApplication: GetApplicationUseCase,
    private readonly submitApplication: SubmitApplicationUseCase,
    private readonly updateStatus: UpdateApplicationStatusUseCase,
    private readonly getDocument: GetApplicationDocumentUseCase,
    private readonly getListingPhoto: GetListingPhotoUseCase,
    private readonly storage: FileStorageService,
  ) {}

  @Get('listings')
  @Roles(UserRole.Tenant)
  @ApiOperation({ summary: 'Annonces ouvertes aux candidatures' })
  @ApiResponse({ status: 200, type: [ListingResponseDto] })
  async listings(): Promise<ListingResponseDto[]> {
    const properties = await this.listListings.execute();
    return properties.map((p) => ListingResponseDto.fromEntity(p));
  }

  @Get('listings/:propertyId/photos/:fileId')
  @Roles(UserRole.Tenant)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOperation({ summary: 'Photo d’une annonce publiée' })
  @ApiResponse({ status: 200, description: 'Contenu de la photo' })
  @ApiResponse({ status: 404, description: 'Photo introuvable' })
  async listingPhoto(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ): Promise<StreamableFile> {
    const result = await this.getListingPhoto.execute(propertyId, fileId);
    if (!result.ok) {
      throw new NotFoundException('Photo introuvable.');
    }

    const photo = result.value;
    return new StreamableFile(this.storage.open(photo.storageKey), {
      type: photo.mimeType,
      length: photo.sizeBytes,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(photo.originalName)}`,
    });
  }

  @Get('applications')
  @Roles(UserRole.Owner, UserRole.Tenant)
  @ApiOperation({
    summary:
      'Dossiers (propriétaire : reçus sur ses biens ; candidat : les siens)',
  })
  @ApiResponse({ status: 200, type: [ApplicationResponseDto] })
  async list(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<ApplicationResponseDto[]> {
    const applications = await this.listApplications.execute(current);
    return applications.map((a) => ApplicationResponseDto.fromEntity(a));
  }

  @Get('applications/:id')
  @Roles(UserRole.Owner, UserRole.Tenant)
  @ApiOperation({ summary: 'Détail d’un dossier' })
  @ApiResponse({ status: 200, type: ApplicationResponseDto })
  @ApiResponse({ status: 404, description: APPLICATION_NOT_FOUND })
  findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ApplicationResponseDto> {
    return this.load(current, id);
  }

  @Post('applications')
  @Roles(UserRole.Tenant)
  @UseInterceptors(documentsInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: [
        'propertyId',
        'occupation',
        'monthlyIncome',
        'identity',
        'residence',
      ],
      properties: {
        propertyId: { type: 'string', format: 'uuid' },
        occupation: { type: 'string' },
        monthlyIncome: { type: 'number' },
        comment: { type: 'string' },
        identity: { type: 'string', format: 'binary' },
        residence: { type: 'string', format: 'binary' },
        professional: { type: 'string', format: 'binary' },
        tax: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary:
      'Déposer un dossier sur une annonce (JPEG, PNG, WebP ou PDF, 5 Mo par pièce)',
  })
  @ApiResponse({ status: 201, type: ApplicationResponseDto })
  @ApiResponse({ status: 400, description: 'Pièce manquante ou type refusé' })
  @ApiResponse({ status: 404, description: 'Annonce introuvable' })
  @ApiResponse({ status: 409, description: 'Dossier déjà en attente' })
  @ApiResponse({ status: 413, description: 'Fichier trop volumineux' })
  async submit(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: SubmitApplicationDto,
    @UploadedFiles() files: DocumentsByCategory | undefined,
  ): Promise<ApplicationResponseDto> {
    const result = await this.submitApplication.execute(
      current.id,
      dto,
      files ?? {},
    );

    if (!result.ok) {
      const error = result.error;
      switch (error.code) {
        case 'MISSING_DOCUMENT':
          throw new BadRequestException(
            `Joignez ${CATEGORY_LABELS[error.category]}.`,
          );
        case 'UNSUPPORTED_FILE_TYPE':
          throw new BadRequestException(
            `« ${error.fileName} » n’est ni une image (JPEG, PNG, WebP) ni un PDF.`,
          );
        case 'LISTING_NOT_FOUND':
          throw new NotFoundException(
            'Cette annonce n’existe pas ou n’accepte plus de candidatures.',
          );
        case 'ALREADY_APPLIED':
          throw new ConflictException(
            'Vous avez déjà un dossier en attente pour ce bien.',
          );
      }
    }

    return this.load(current, result.value);
  }

  @Put('applications/:id/status')
  @Roles(UserRole.Owner, UserRole.Tenant)
  @ApiOperation({
    summary:
      'Accepter ou refuser un dossier (propriétaire), retirer le sien (candidat)',
  })
  @ApiResponse({ status: 200, type: ApplicationResponseDto })
  @ApiResponse({ status: 403, description: 'Décision non autorisée' })
  @ApiResponse({ status: 404, description: APPLICATION_NOT_FOUND })
  @ApiResponse({
    status: 409,
    description: 'Dossier déjà traité ou bien plus disponible',
  })
  async changeStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateApplicationStatusDto,
  ): Promise<ApplicationResponseDto> {
    const result = await this.updateStatus.execute(current, id, dto);

    if (!result.ok) {
      switch (result.error.code) {
        case 'APPLICATION_NOT_FOUND':
          throw new NotFoundException(APPLICATION_NOT_FOUND);
        case 'TRANSITION_NOT_ALLOWED':
          throw new ForbiddenException('Cette décision n’est pas autorisée.');
        case 'APPLICATION_CLOSED':
          throw new ConflictException('Ce dossier a déjà été traité.');
        case 'PROPERTY_NOT_AVAILABLE':
          throw new ConflictException(
            'Le bien n’est plus libre : impossible d’accepter ce dossier.',
          );
      }
    }

    return this.load(current, id);
  }

  @Get('applications/:id/documents/:documentId')
  @Roles(UserRole.Owner, UserRole.Tenant)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({ summary: 'Télécharger un justificatif' })
  @ApiResponse({ status: 200, description: 'Contenu du fichier' })
  @ApiResponse({ status: 404, description: 'Justificatif introuvable' })
  async download(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ): Promise<StreamableFile> {
    const result = await this.getDocument.execute(current, id, documentId);
    if (!result.ok) {
      throw new NotFoundException('Justificatif introuvable.');
    }
    const document = result.value;
    return new StreamableFile(this.storage.open(document.storageKey), {
      type: document.mimeType,
      length: document.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
    });
  }

  private async load(
    user: AuthenticatedUser,
    id: string,
  ): Promise<ApplicationResponseDto> {
    const result = await this.getApplication.execute(user, id);
    if (!result.ok) {
      throw new NotFoundException(APPLICATION_NOT_FOUND);
    }
    return ApplicationResponseDto.fromEntity(result.value);
  }
}

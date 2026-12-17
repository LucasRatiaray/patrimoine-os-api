import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import {
  FileFieldsInterceptor,
  FilesInterceptor,
} from '@nestjs/platform-express';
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
import { FileStorageService } from '../../../core/storage/file-storage.service';
import { Roles } from '../../../shared/decorators/roles.decorator';
import type { Result } from '../../../shared/result';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../users/entities/user.entity';
import { CreateComparisonDto } from '../dto/create-comparison.dto';
import { CreatePropertyDto } from '../dto/create-property.dto';
import { ListPropertiesQueryDto } from '../dto/list-properties-query.dto';
import {
  PaginatedPropertiesResponseDto,
  PropertyResponseDto,
} from '../dto/property-response.dto';
import { PropertyHistoryEventDto } from '../dto/property-history-response.dto';
import { UpdatePropertyDto } from '../dto/update-property.dto';
import { UploadPropertyFilesDto } from '../dto/upload-property-files.dto';
import { PropertyFileKind } from '../entities/property-file.entity';
import type { Property } from '../entities/property.entity';
import { ActiveLeaseReader } from '../services/active-lease.reader';
import {
  CreatePropertyUseCase,
  type StatusManagedByLease,
} from '../use-cases/create-property.use-case';
import { DeletePropertyUseCase } from '../use-cases/delete-property.use-case';
import { GetPropertyHistoryUseCase } from '../use-cases/get-property-history.use-case';
import {
  GetPropertyUseCase,
  type PropertyNotFound,
} from '../use-cases/get-property.use-case';
import { ListPropertiesUseCase } from '../use-cases/list-properties.use-case';
import { UpdatePropertyUseCase } from '../use-cases/update-property.use-case';
import {
  AddPropertyFilesUseCase,
  DeletePropertyFileUseCase,
  GetPropertyFileUseCase,
  MAX_FILES_PER_KIND,
  MAX_FILES_PER_UPLOAD,
  MAX_PROPERTY_FILE_BYTES,
  PropertyFilesReader,
} from '../use-cases/property-files.use-cases';
import {
  AddComparisonUseCase,
  type ComparisonSide,
  DeleteComparisonUseCase,
  GetComparisonUseCase,
  MAX_COMPARISON_IMAGE_BYTES,
  MAX_COMPARISONS_PER_PROPERTY,
  PropertyComparisonsReader,
} from '../use-cases/property-comparisons.use-cases';

const comparisonInterceptor = FileFieldsInterceptor(
  [
    { name: 'before', maxCount: 1 },
    { name: 'after', maxCount: 1 },
  ],
  {
    storage: memoryStorage(),
    limits: { fileSize: MAX_COMPARISON_IMAGE_BYTES, files: 2 },
  },
);

const COMPARISON_NOT_FOUND = 'Comparatif introuvable.';
const SIDE_LABEL: Record<ComparisonSide, string> = {
  before: 'avant',
  after: 'après',
};

const uploadInterceptor = FilesInterceptor('files', MAX_FILES_PER_UPLOAD, {
  storage: memoryStorage(),
  limits: { fileSize: MAX_PROPERTY_FILE_BYTES, files: MAX_FILES_PER_UPLOAD },
});

const FILE_NOT_FOUND = 'Fichier introuvable.';

function unwrap<T>(
  result: Result<T, PropertyNotFound | StatusManagedByLease>,
): T {
  if (result.ok) {
    return result.value;
  }
  if (result.error.code === 'STATUS_MANAGED_BY_LEASE') {
    throw new ConflictException(
      'Le statut « occupé » suit les baux : créez un bail pour louer le bien, résiliez-le pour le libérer.',
    );
  }
  throw new NotFoundException('Bien introuvable.');
}

@ApiTags('properties')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Non authentifié' })
@ApiResponse({ status: 403, description: 'Réservé aux propriétaires' })
@Roles(UserRole.Owner)
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly listProperties: ListPropertiesUseCase,
    private readonly getProperty: GetPropertyUseCase,
    private readonly createProperty: CreatePropertyUseCase,
    private readonly updateProperty: UpdatePropertyUseCase,
    private readonly deleteProperty: DeletePropertyUseCase,
    private readonly activeLeases: ActiveLeaseReader,
    private readonly fileReader: PropertyFilesReader,
    private readonly addFiles: AddPropertyFilesUseCase,
    private readonly getFile: GetPropertyFileUseCase,
    private readonly deleteFile: DeletePropertyFileUseCase,
    private readonly storage: FileStorageService,
    private readonly comparisonReader: PropertyComparisonsReader,
    private readonly addComparison: AddComparisonUseCase,
    private readonly getComparison: GetComparisonUseCase,
    private readonly deleteComparison: DeleteComparisonUseCase,
    private readonly getHistory: GetPropertyHistoryUseCase,
  ) {}

  /**
   * Ajoute à chaque bien le locataire et les dates du bail en cours, ainsi
   * que ses photos, documents et comparatifs avant/après.
   */
  private async present(
    properties: Property[],
  ): Promise<PropertyResponseDto[]> {
    const ids = properties.map((p) => p.id);
    const [leases, files, comparisons] = await Promise.all([
      this.activeLeases.byProperty(ids),
      this.fileReader.byProperty(ids),
      this.comparisonReader.byProperty(ids),
    ]);
    return properties.map((p) =>
      PropertyResponseDto.fromEntity(
        Object.assign(p, {
          files: files.get(p.id) ?? [],
          comparisons: comparisons.get(p.id) ?? [],
        }),
        leases.get(p.id),
      ),
    );
  }

  @Get()
  @ApiOperation({ summary: 'Lister ses biens (recherche, filtre, tri, pages)' })
  @ApiResponse({ status: 200, type: PaginatedPropertiesResponseDto })
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListPropertiesQueryDto,
  ): Promise<PaginatedPropertiesResponseDto> {
    const page = await this.listProperties.execute(current.id, query);

    return {
      ...page,
      properties: await this.present(page.properties),
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un bien' })
  @ApiResponse({ status: 200, type: PropertyResponseDto })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  async findOne(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(await this.getProperty.execute(current.id, id));
    const [response] = await this.present([property]);
    return response;
  }

  @Get(':id/history')
  @ApiOperation({
    summary: 'Historique du bien : baux, travaux et incidents (récent d’abord)',
  })
  @ApiResponse({ status: 200, type: [PropertyHistoryEventDto] })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  async history(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PropertyHistoryEventDto[]> {
    return unwrap(await this.getHistory.execute(current.id, id));
  }

  @Post()
  @ApiOperation({ summary: 'Ajouter un bien' })
  @ApiResponse({ status: 201, type: PropertyResponseDto })
  @ApiResponse({
    status: 409,
    description: 'Statut « occupé » réservé aux baux',
  })
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: CreatePropertyDto,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(await this.createProperty.execute(current.id, dto));
    return PropertyResponseDto.fromEntity(property);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Modifier un bien (champs fournis uniquement)' })
  @ApiResponse({ status: 200, type: PropertyResponseDto })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({
    status: 409,
    description: 'Statut « occupé » posé ou retiré hors bail',
  })
  async update(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
  ): Promise<PropertyResponseDto> {
    const property = unwrap(
      await this.updateProperty.execute(current.id, id, dto),
    );
    const [response] = await this.present([property]);
    return response;
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un bien sans bail en cours' })
  @ApiResponse({ status: 204, description: 'Bien supprimé' })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({ status: 409, description: 'Bail en cours' })
  async remove(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    const result = await this.deleteProperty.execute(current.id, id);
    if (result.ok) {
      return;
    }

    switch (result.error.code) {
      case 'PROPERTY_NOT_FOUND':
        throw new NotFoundException('Bien introuvable.');
      case 'PROPERTY_HAS_ACTIVE_LEASE':
        throw new ConflictException(
          'Ce bien a un bail en cours : résiliez-le avant de le supprimer.',
        );
    }
  }

  @Post(':id/files')
  @UseInterceptors(uploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['kind', 'files'],
      properties: {
        kind: { type: 'string', enum: Object.values(PropertyFileKind) },
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @ApiOperation({
    summary: `Déposer des photos (JPEG, PNG, WebP) ou des documents (PDF ou images) : ${MAX_FILES_PER_UPLOAD} fichiers de 5 Mo maximum par envoi, ${MAX_FILES_PER_KIND.photo} photos et ${MAX_FILES_PER_KIND.document} documents par bien`,
  })
  @ApiResponse({ status: 201, type: PropertyResponseDto })
  @ApiResponse({ status: 400, description: 'Aucun fichier ou type refusé' })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({ status: 409, description: 'Limite de fichiers atteinte' })
  @ApiResponse({ status: 413, description: 'Fichier trop volumineux' })
  async upload(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UploadPropertyFilesDto,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
  ): Promise<PropertyResponseDto> {
    const result = await this.addFiles.execute(
      current.id,
      id,
      dto.kind,
      files ?? [],
    );

    if (!result.ok) {
      const error = result.error;
      switch (error.code) {
        case 'NO_FILE':
          throw new BadRequestException(
            'Aucun fichier reçu (champ « files »).',
          );
        case 'UNSUPPORTED_FILE_TYPE':
          throw new BadRequestException(
            error.kind === PropertyFileKind.Photo
              ? `« ${error.fileName} » n’est pas une image JPEG, PNG ou WebP.`
              : `« ${error.fileName} » n’est ni un PDF ni une image (JPEG, PNG, WebP).`,
          );
        case 'PROPERTY_NOT_FOUND':
          throw new NotFoundException('Bien introuvable.');
        case 'TOO_MANY_FILES':
          throw new ConflictException(
            `Limite de ${MAX_FILES_PER_KIND[error.kind]} ${error.kind === PropertyFileKind.Photo ? 'photos' : 'documents'} par bien : encore ${error.remaining} possible(s).`,
          );
      }
    }

    return this.findOne(current, id);
  }

  @Get(':id/files/:fileId')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({ summary: 'Télécharger une photo ou un document du bien' })
  @ApiResponse({ status: 200, description: 'Contenu du fichier' })
  @ApiResponse({ status: 404, description: FILE_NOT_FOUND })
  async download(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ): Promise<StreamableFile> {
    const result = await this.getFile.execute(current.id, id, fileId);
    if (!result.ok) {
      throw new NotFoundException(FILE_NOT_FOUND);
    }

    const file = result.value;
    return new StreamableFile(this.storage.open(file.storageKey), {
      type: file.mimeType,
      length: file.sizeBytes,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
    });
  }

  @Delete(':id/files/:fileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer une photo ou un document du bien' })
  @ApiResponse({ status: 204, description: 'Fichier supprimé' })
  @ApiResponse({ status: 404, description: FILE_NOT_FOUND })
  async removeFile(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ): Promise<void> {
    const result = await this.deleteFile.execute(current.id, id, fileId);
    if (!result.ok) {
      throw new NotFoundException(FILE_NOT_FOUND);
    }
  }

  @Post(':id/comparisons')
  @UseInterceptors(comparisonInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'category', 'before', 'after'],
      properties: {
        title: { type: 'string' },
        category: { type: 'string' },
        doneOn: { type: 'string', format: 'date' },
        before: { type: 'string', format: 'binary' },
        after: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary: `Ajouter un comparatif avant/après travaux (deux images JPEG, PNG ou WebP de 5 Mo maximum, ${MAX_COMPARISONS_PER_PROPERTY} comparatifs par bien)`,
  })
  @ApiResponse({ status: 201, type: PropertyResponseDto })
  @ApiResponse({ status: 400, description: 'Photo manquante ou type refusé' })
  @ApiResponse({ status: 404, description: 'Bien introuvable' })
  @ApiResponse({ status: 409, description: 'Limite de comparatifs atteinte' })
  @ApiResponse({ status: 413, description: 'Image trop volumineuse' })
  async createComparison(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateComparisonDto,
    @UploadedFiles()
    files:
      | { before?: Express.Multer.File[]; after?: Express.Multer.File[] }
      | undefined,
  ): Promise<PropertyResponseDto> {
    const result = await this.addComparison.execute(
      current.id,
      id,
      dto,
      files?.before?.[0],
      files?.after?.[0],
    );

    if (!result.ok) {
      const error = result.error;
      switch (error.code) {
        case 'MISSING_IMAGE':
          throw new BadRequestException(
            `La photo « ${SIDE_LABEL[error.side]} » est requise (champ « ${error.side} »).`,
          );
        case 'UNSUPPORTED_FILE_TYPE':
          throw new BadRequestException(
            `La photo « ${SIDE_LABEL[error.side]} » n’est pas une image JPEG, PNG ou WebP.`,
          );
        case 'PROPERTY_NOT_FOUND':
          throw new NotFoundException('Bien introuvable.');
        case 'TOO_MANY_COMPARISONS':
          throw new ConflictException(
            `Limite de ${MAX_COMPARISONS_PER_PROPERTY} comparatifs par bien atteinte.`,
          );
      }
    }

    return this.findOne(current, id);
  }

  @Get(':id/comparisons/:comparisonId/:side')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOperation({ summary: 'Photo avant (`before`) ou après (`after`)' })
  @ApiResponse({ status: 200, description: 'Contenu de la photo' })
  @ApiResponse({ status: 404, description: COMPARISON_NOT_FOUND })
  async comparisonImage(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('comparisonId', ParseUUIDPipe) comparisonId: string,
    @Param('side') side: string,
  ): Promise<StreamableFile> {
    if (side !== 'before' && side !== 'after') {
      throw new NotFoundException(COMPARISON_NOT_FOUND);
    }
    const result = await this.getComparison.execute(
      current.id,
      id,
      comparisonId,
    );
    if (!result.ok) {
      throw new NotFoundException(COMPARISON_NOT_FOUND);
    }

    const image = GetComparisonUseCase.image(result.value, side);
    return new StreamableFile(this.storage.open(image.storageKey), {
      type: image.mimeType,
      length: image.sizeBytes,
      disposition: `inline; filename="${image.fileName}"`,
    });
  }

  @Delete(':id/comparisons/:comparisonId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un comparatif et ses deux photos' })
  @ApiResponse({ status: 204, description: 'Comparatif supprimé' })
  @ApiResponse({ status: 404, description: COMPARISON_NOT_FOUND })
  async removeComparison(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('comparisonId', ParseUUIDPipe) comparisonId: string,
  ): Promise<void> {
    const result = await this.deleteComparison.execute(
      current.id,
      id,
      comparisonId,
    );
    if (!result.ok) {
      throw new NotFoundException(COMPARISON_NOT_FOUND);
    }
  }
}

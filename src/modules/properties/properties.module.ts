import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from '../incidents/entities/incident.entity';
import { Lease } from '../leases/entities/lease.entity';
import { PropertiesController } from './controllers/properties.controller';
import { PropertyComparison } from './entities/property-comparison.entity';
import { PropertyFile } from './entities/property-file.entity';
import { Property } from './entities/property.entity';
import { ActiveLeaseReader } from './services/active-lease.reader';
import { CreatePropertyUseCase } from './use-cases/create-property.use-case';
import { DeletePropertyUseCase } from './use-cases/delete-property.use-case';
import { GetPropertyHistoryUseCase } from './use-cases/get-property-history.use-case';
import { GetPropertyUseCase } from './use-cases/get-property.use-case';
import { ListPropertiesUseCase } from './use-cases/list-properties.use-case';
import { UpdatePropertyUseCase } from './use-cases/update-property.use-case';
import {
  AddPropertyFilesUseCase,
  DeletePropertyFileUseCase,
  GetListingPhotoUseCase,
  GetPropertyFileUseCase,
  PropertyFilesReader,
} from './use-cases/property-files.use-cases';
import {
  AddComparisonUseCase,
  DeleteComparisonUseCase,
  GetComparisonUseCase,
  PropertyComparisonsReader,
} from './use-cases/property-comparisons.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Property,
      PropertyFile,
      PropertyComparison,
      Lease,
      Incident,
    ]),
  ],
  controllers: [PropertiesController],
  providers: [
    ActiveLeaseReader,
    ListPropertiesUseCase,
    GetPropertyUseCase,
    GetPropertyHistoryUseCase,
    CreatePropertyUseCase,
    UpdatePropertyUseCase,
    DeletePropertyUseCase,
    PropertyFilesReader,
    AddPropertyFilesUseCase,
    GetPropertyFileUseCase,
    DeletePropertyFileUseCase,
    GetListingPhotoUseCase,
    PropertyComparisonsReader,
    AddComparisonUseCase,
    GetComparisonUseCase,
    DeleteComparisonUseCase,
  ],
  // Les futurs modules (baux, loyers, tableau de bord) lisent les biens.
  exports: [TypeOrmModule, GetPropertyUseCase, GetListingPhotoUseCase],
})
export class PropertiesModule {}

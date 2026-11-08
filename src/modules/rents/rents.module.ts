import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Lease } from '../leases/entities/lease.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { RentsController } from './controllers/rents.controller';
import { RentPayment } from './entities/rent-payment.entity';
import { RentReminder } from './entities/rent-reminder.entity';
import { RentScheduleService } from './services/rent-schedule.service';
import {
  CreateReminderUseCase,
  ListRemindersUseCase,
  ListRentsUseCase,
  RentReader,
  UpdateReminderStatusUseCase,
  UpdateRentStatusUseCase,
} from './use-cases/rents.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([RentPayment, RentReminder, Lease]),
    NotificationsModule,
  ],
  controllers: [RentsController],
  providers: [
    RentScheduleService,
    RentReader,
    ListRentsUseCase,
    UpdateRentStatusUseCase,
    ListRemindersUseCase,
    CreateReminderUseCase,
    UpdateReminderStatusUseCase,
  ],
  // Le tableau de bord lit les échéances après les avoir synchronisées.
  exports: [RentScheduleService],
})
export class RentsModule {}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type FindOptionsWhere } from 'typeorm';
import { MailService } from '../../../core/mail/mail.service';
import { PushNotificationService } from '../../notifications/services/push-notification.service';
import { err, ok, type Result } from '../../../shared/result';
import { monthLabel, todayInParis } from '../../../shared/time/calendar';
import type { ListRentsQueryDto, UpdateRentStatusDto } from '../dto/rent.dto';
import { RentPayment, RentStatus } from '../entities/rent-payment.entity';
import {
  ReminderStatus,
  ReminderType,
  RentReminder,
} from '../entities/rent-reminder.entity';
import { RentScheduleService } from '../services/rent-schedule.service';

export type RentNotFound = { code: 'RENT_NOT_FOUND' };
const EUROS = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
});

export type CreateReminderError = RentNotFound | { code: 'RENT_NOT_OVERDUE' };
export type ReminderNotFound = { code: 'REMINDER_NOT_FOUND' };

const WITH_LEASE_PARTIES = {
  lease: { property: true, tenant: true },
} as const;

const DEFAULT_PAYMENT_METHOD = 'Virement bancaire';

/** Lecture d'une échéance du propriétaire avec bien et locataire. */
/** « de décembre 2026 », « d’octobre 2026 » : élision devant une voyelle. */
function ofMonth(periodStart: string): string {
  const month = monthLabel(periodStart).toLowerCase();
  return /^[aeiouyé]/.test(month) ? `d’${month}` : `de ${month}`;
}

@Injectable()
export class RentReader {
  constructor(
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
  ) {}

  find(ownerId: string, rentId: string): Promise<RentPayment | null> {
    return this.rents.findOne({
      where: { id: rentId, ownerId },
      relations: WITH_LEASE_PARTIES,
      // Les biens et locataires supprimés restent affichés dans l'historique.
      withDeleted: true,
    });
  }
}

@Injectable()
export class ListRentsUseCase {
  constructor(
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
    private readonly schedule: RentScheduleService,
  ) {}

  async execute(
    ownerId: string,
    query: ListRentsQueryDto,
    today = todayInParis(),
  ): Promise<RentPayment[]> {
    await this.schedule.syncForOwner(ownerId, today);

    const where: FindOptionsWhere<RentPayment> = { ownerId };
    if (query.period) where.periodStart = `${query.period}-01`;
    if (query.propertyId || query.tenantId) {
      where.lease = {
        ...(query.propertyId && { propertyId: query.propertyId }),
        ...(query.tenantId && { tenantId: query.tenantId }),
      };
    }

    const direction = query.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const rents = await this.rents.find({
      where,
      relations: WITH_LEASE_PARTIES,
      withDeleted: true,
      order: { dueDate: direction, id: 'ASC' },
    });

    // Le statut dépend de la date du jour : il est calculé, donc filtré ici.
    return query.status === 'all'
      ? rents
      : rents.filter((rent) => rent.statusOn(today) === query.status);
  }
}

@Injectable()
export class UpdateRentStatusUseCase {
  constructor(
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
    private readonly reader: RentReader,
  ) {}

  /** « payé » enregistre le paiement ; tout autre statut l'annule. */
  async execute(
    ownerId: string,
    rentId: string,
    dto: UpdateRentStatusDto,
    today = todayInParis(),
  ): Promise<Result<RentPayment, RentNotFound>> {
    const rent = await this.reader.find(ownerId, rentId);
    if (rent === null) {
      return err({ code: 'RENT_NOT_FOUND' });
    }

    if (dto.status === RentStatus.Paid) {
      rent.paymentDate = dto.paymentDate ?? today;
      rent.amountPaid = dto.amountPaid ?? rent.amount;
      rent.paymentMethod = dto.paymentMethod ?? DEFAULT_PAYMENT_METHOD;
      rent.comment = dto.comment ?? null;
    } else {
      rent.paymentDate = null;
      rent.amountPaid = null;
      rent.paymentMethod = null;
      rent.comment = null;
    }

    await this.rents.save(rent);
    return ok(rent);
  }
}

@Injectable()
export class ListRemindersUseCase {
  constructor(
    @InjectRepository(RentReminder)
    private readonly reminders: Repository<RentReminder>,
    private readonly reader: RentReader,
  ) {}

  async execute(
    ownerId: string,
    rentId: string,
  ): Promise<Result<RentReminder[], RentNotFound>> {
    if ((await this.reader.find(ownerId, rentId)) === null) {
      return err({ code: 'RENT_NOT_FOUND' });
    }

    return ok(
      await this.reminders.find({
        where: { rentId, ownerId },
        order: { sentOn: 'DESC', createdAt: 'DESC' },
      }),
    );
  }
}

@Injectable()
export class CreateReminderUseCase {
  constructor(
    @InjectRepository(RentReminder)
    private readonly reminders: Repository<RentReminder>,
    private readonly reader: RentReader,
    private readonly mail: MailService,
    private readonly push: PushNotificationService,
  ) {}

  /** Envoie la relance au locataire (e-mail + notification) et la trace. */
  async execute(
    ownerId: string,
    rentId: string,
    type: ReminderType,
    today = todayInParis(),
  ): Promise<Result<RentReminder, CreateReminderError>> {
    const rent = await this.reader.find(ownerId, rentId);
    if (rent === null) {
      return err({ code: 'RENT_NOT_FOUND' });
    }

    const status = rent.statusOn(today);
    if (status !== RentStatus.Late && status !== RentStatus.Unpaid) {
      return err({ code: 'RENT_NOT_OVERDUE' });
    }

    const tenant = rent.lease?.tenant;
    const delivered = tenant
      ? await this.mail.sendRentReminderEmail(tenant.email, {
          tenantFirstName: tenant.firstName,
          propertyName: rent.lease?.property?.name ?? '',
          period: monthLabel(rent.periodStart),
          amount: rent.amount,
          dueDate: rent.dueDate,
          formalNotice: type === ReminderType.FormalNotice,
        })
      : false;

    if (tenant) {
      const formal = type === ReminderType.FormalNotice;
      const recipients = await this.push
        .tenantAccountIds(tenant.id)
        .catch(() => []);
      void this.push.notifyUsers(recipients, {
        title: formal ? 'Mise en demeure de payer' : 'Rappel de loyer',
        body: `Le loyer ${ofMonth(rent.periodStart)} (${EUROS.format(rent.amount)}) n’a pas encore été réglé.`,
        data: { type: 'rent', rentId: rent.id },
      });
    }

    const reminder = await this.reminders.save(
      this.reminders.create({
        ownerId,
        rentId: rent.id,
        type,
        sentOn: today,
        status: ReminderStatus.Sent,
        emailDelivered: delivered,
      }),
    );

    return ok(reminder);
  }
}

@Injectable()
export class UpdateReminderStatusUseCase {
  constructor(
    @InjectRepository(RentReminder)
    private readonly reminders: Repository<RentReminder>,
  ) {}

  async execute(
    ownerId: string,
    reminderId: string,
    status: ReminderStatus,
  ): Promise<Result<RentReminder, ReminderNotFound>> {
    const reminder = await this.reminders.findOne({
      where: { id: reminderId, ownerId },
    });
    if (reminder === null) {
      return err({ code: 'REMINDER_NOT_FOUND' });
    }

    reminder.status = status;
    return ok(await this.reminders.save(reminder));
  }
}

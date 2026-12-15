import type { Repository } from 'typeorm';
import type { MailService } from '../../../core/mail/mail.service';
import type { PushNotificationService } from '../../notifications/services/push-notification.service';
import type { ListRentsQueryDto, UpdateRentStatusDto } from '../dto/rent.dto';
import { RentPayment, RentStatus } from '../entities/rent-payment.entity';
import {
  ReminderStatus,
  ReminderType,
  RentReminder,
} from '../entities/rent-reminder.entity';
import type { RentScheduleService } from '../services/rent-schedule.service';
import {
  CreateReminderUseCase,
  ListRemindersUseCase,
  ListRentsUseCase,
  type RentReader,
  UpdateReminderStatusUseCase,
  UpdateRentStatusUseCase,
} from './rents.use-cases';

const TODAY = '2026-06-20';

const rent = (fields: Partial<RentPayment> = {}): RentPayment =>
  Object.assign(new RentPayment(), {
    id: 'rent-1',
    ownerId: 'owner-1',
    leaseId: 'lease-1',
    periodStart: '2026-06-01',
    dueDate: '2026-06-05',
    amount: 800,
    amountPaid: null,
    paymentDate: null,
    paymentMethod: null,
    comment: null,
    lease: {
      property: { name: 'T2 Lyon' },
      tenant: { id: 'ten-1', firstName: 'Alice', email: 'alice@example.com' },
    },
    ...fields,
  });

const readerFor = (found: RentPayment | null) => {
  const find = jest.fn().mockResolvedValue(found);
  return { reader: { find } as unknown as RentReader, find };
};

describe('ListRentsUseCase', () => {
  const query = (
    fields: Partial<ListRentsQueryDto> = {},
  ): ListRentsQueryDto => ({ status: 'all', sortOrder: 'desc', ...fields });

  function setup(rents: RentPayment[]) {
    const find = jest.fn().mockResolvedValue(rents);
    const syncForOwner = jest.fn().mockResolvedValue(undefined);
    const useCase = new ListRentsUseCase(
      { find } as unknown as Repository<RentPayment>,
      { syncForOwner } as unknown as RentScheduleService,
    );
    return { useCase, find, syncForOwner };
  }

  it('génère les échéances manquantes avant de lire', async () => {
    const { useCase, find, syncForOwner } = setup([]);
    await useCase.execute('owner-1', query(), TODAY);

    expect(syncForOwner).toHaveBeenCalledWith('owner-1', TODAY);
    expect(syncForOwner.mock.invocationCallOrder[0]).toBeLessThan(
      find.mock.invocationCallOrder[0],
    );
  });

  it('reste limité au propriétaire, quels que soient les filtres', async () => {
    const { useCase, find } = setup([]);
    await useCase.execute(
      'owner-1',
      query({ period: '2026-06', propertyId: 'prop-1', sortOrder: 'asc' }),
      TODAY,
    );

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ownerId: 'owner-1',
          periodStart: '2026-06-01',
          lease: { propertyId: 'prop-1' },
        },
        order: { dueDate: 'ASC', id: 'ASC' },
      }),
    );
  });

  it('filtre sur le statut calculé à la date du jour', async () => {
    const { useCase } = setup([
      rent({ id: 'retard' }),
      rent({ id: 'impaye', dueDate: '2026-04-05' }),
      rent({ id: 'paye', paymentDate: '2026-06-04' }),
      rent({ id: 'futur', dueDate: '2026-07-05' }),
    ]);

    const ids = async (status: RentStatus) =>
      (await useCase.execute('owner-1', query({ status }), TODAY)).map(
        (r) => r.id,
      );

    expect(await ids(RentStatus.Late)).toEqual(['retard']);
    expect(await ids(RentStatus.Unpaid)).toEqual(['impaye']);
    expect(await ids(RentStatus.Paid)).toEqual(['paye']);
    expect(await ids(RentStatus.Upcoming)).toEqual(['futur']);
  });
});

describe('UpdateRentStatusUseCase', () => {
  function setup(found: RentPayment | null) {
    const save = jest.fn().mockResolvedValue(undefined);
    const { reader, find } = readerFor(found);
    const useCase = new UpdateRentStatusUseCase(
      { save } as unknown as Repository<RentPayment>,
      reader,
    );
    return { useCase, save, find };
  }
  const dto = (fields: Partial<UpdateRentStatusDto>) =>
    fields as UpdateRentStatusDto;

  it('complète le paiement avec des valeurs par défaut', async () => {
    const { useCase, save } = setup(rent());
    const result = await useCase.execute(
      'owner-1',
      'rent-1',
      dto({ status: RentStatus.Paid }),
      TODAY,
    );

    expect(result.ok).toBe(true);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentDate: TODAY,
        amountPaid: 800,
        paymentMethod: 'Virement bancaire',
      }),
    );
  });

  it('efface le paiement quand le loyer repasse en impayé', async () => {
    const { useCase, save } = setup(
      rent({
        paymentDate: '2026-06-04',
        amountPaid: 800,
        paymentMethod: 'Chèque',
        comment: 'reçu en main propre',
      }),
    );
    await useCase.execute(
      'owner-1',
      'rent-1',
      dto({ status: RentStatus.Unpaid }),
      TODAY,
    );

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentDate: null,
        amountPaid: null,
        paymentMethod: null,
        comment: null,
      }),
    );
  });

  it('refuse le loyer d’un autre propriétaire', async () => {
    const { useCase, save, find } = setup(null);
    const result = await useCase.execute(
      'intrus',
      'rent-1',
      dto({ status: RentStatus.Paid }),
      TODAY,
    );

    expect(find).toHaveBeenCalledWith('intrus', 'rent-1');
    expect(result).toEqual({ ok: false, error: { code: 'RENT_NOT_FOUND' } });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('CreateReminderUseCase', () => {
  function setup(found: RentPayment | null, { mailSent = true } = {}) {
    const save = jest.fn((reminder: RentReminder) => Promise.resolve(reminder));
    const sendRentReminderEmail = jest.fn().mockResolvedValue(mailSent);
    const tenantAccountIds = jest.fn().mockResolvedValue(['user-1']);
    const notifyUsers = jest.fn().mockResolvedValue(undefined);
    const useCase = new CreateReminderUseCase(
      {
        create: (fields: object) => Object.assign(new RentReminder(), fields),
        save,
      } as unknown as Repository<RentReminder>,
      readerFor(found).reader,
      { sendRentReminderEmail } as unknown as MailService,
      { tenantAccountIds, notifyUsers } as unknown as PushNotificationService,
    );
    return {
      useCase,
      save,
      sendRentReminderEmail,
      tenantAccountIds,
      notifyUsers,
    };
  }

  it('prévient le locataire et garde une trace de la relance', async () => {
    const { useCase, sendRentReminderEmail, notifyUsers } = setup(rent());
    const result = await useCase.execute(
      'owner-1',
      'rent-1',
      ReminderType.FormalNotice,
      TODAY,
    );

    expect(sendRentReminderEmail).toHaveBeenCalledWith(
      'alice@example.com',
      expect.objectContaining({ period: 'Juin 2026', formalNotice: true }),
    );
    expect(notifyUsers).toHaveBeenCalledWith(
      ['user-1'],
      expect.objectContaining({ title: 'Mise en demeure de payer' }),
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        rentId: 'rent-1',
        sentOn: TODAY,
        status: ReminderStatus.Sent,
        emailDelivered: true,
      },
    });
  });

  it.each([
    ['2026-06-01', 'de juin 2026'],
    ['2026-04-01', 'd’avril 2026'],
  ])('accorde le mois dans la notification (%s)', async (periodStart, text) => {
    const { useCase, notifyUsers } = setup(
      rent({ periodStart, dueDate: periodStart }),
    );
    await useCase.execute(
      'owner-1',
      'rent-1',
      ReminderType.FormalNotice,
      TODAY,
    );
    expect(notifyUsers).toHaveBeenCalledWith(
      ['user-1'],
      expect.objectContaining({
        body: expect.stringContaining(text) as string,
      }),
    );
  });

  it('enregistre la relance même si l’e-mail et les notifications échouent', async () => {
    const { useCase, tenantAccountIds } = setup(rent(), { mailSent: false });
    tenantAccountIds.mockRejectedValue(new Error('base indisponible'));
    const result = await useCase.execute(
      'owner-1',
      'rent-1',
      ReminderType.FormalNotice,
      TODAY,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { emailDelivered: false },
    });
  });

  it.each([
    ['payé', { paymentDate: '2026-06-04' }],
    ['à venir', { dueDate: '2026-07-05' }],
  ])('refuse de relancer un loyer %s', async (_status, fields) => {
    const { useCase, save, sendRentReminderEmail } = setup(rent(fields));
    const result = await useCase.execute(
      'owner-1',
      'rent-1',
      ReminderType.FormalNotice,
      TODAY,
    );

    expect(result).toEqual({ ok: false, error: { code: 'RENT_NOT_OVERDUE' } });
    expect(sendRentReminderEmail).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('relances : lecture et suivi', () => {
  it('ne liste pas les relances du loyer d’un autre propriétaire', async () => {
    const find = jest.fn();
    const useCase = new ListRemindersUseCase(
      { find } as unknown as Repository<RentReminder>,
      readerFor(null).reader,
    );
    expect(await useCase.execute('intrus', 'rent-1')).toEqual({
      ok: false,
      error: { code: 'RENT_NOT_FOUND' },
    });
    expect(find).not.toHaveBeenCalled();
  });

  it('change le statut d’une relance du propriétaire', async () => {
    const reminder = Object.assign(new RentReminder(), {
      id: 'rem-1',
      status: ReminderStatus.Sent,
    });
    const findOne = jest
      .fn()
      .mockResolvedValueOnce(reminder)
      .mockResolvedValueOnce(null);
    const useCase = new UpdateReminderStatusUseCase({
      findOne,
      save: (value: RentReminder) => Promise.resolve(value),
    } as unknown as Repository<RentReminder>);
    const other = ReminderStatus.Received;

    expect(await useCase.execute('owner-1', 'rem-1', other)).toMatchObject({
      ok: true,
      value: { status: other },
    });
    expect(findOne).toHaveBeenCalledWith({
      where: { id: 'rem-1', ownerId: 'owner-1' },
    });
    expect(await useCase.execute('intrus', 'rem-1', other)).toEqual({
      ok: false,
      error: { code: 'REMINDER_NOT_FOUND' },
    });
  });
});

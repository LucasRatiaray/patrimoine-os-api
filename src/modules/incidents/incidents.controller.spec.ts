import type { HttpException } from '@nestjs/common';
import { Readable } from 'node:stream';
import type { FileStorageService } from '../../core/storage/file-storage.service';
import { err, ok } from '../../shared/result';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import type {
  CreateIncidentDto,
  UpdateIncidentStatusDto,
} from './dto/incident.dto';
import { Incident, IncidentStatus } from './entities/incident.entity';
import { IncidentsController } from './incidents.controller';

const tenant: AuthenticatedUser = { id: 'user-1', role: UserRole.Tenant };
const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const incident = Object.assign(new Incident(), {
  id: 'inc-1',
  title: 'Fuite',
  status: IncidentStatus.InProgress,
  createdAt: at(1),
  tenant: { firstName: 'Alice', lastName: 'Martin' },
  property: { name: 'T2 Lyon' },
  events: [
    { id: 'e2', status: IncidentStatus.InProgress, createdAt: at(2) },
    { id: 'e1', status: IncidentStatus.New, createdAt: at(1) },
  ],
  attachments: [{ id: 'att-1', originalName: 'fuite.jpg', createdAt: at(1) }],
});

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('une exception était attendue');
    },
    (error: HttpException) => [error.getStatus(), error.message],
  );

function setup() {
  const mocks = {
    list: jest.fn().mockResolvedValue([incident]),
    get: jest.fn().mockResolvedValue(ok(incident)),
    create: jest.fn(),
    update: jest.fn(),
    attach: jest.fn(),
    attachment: jest.fn(),
    open: jest.fn(() => Readable.from(['contenu'])),
  };
  const useCase = (execute: jest.Mock) => ({ execute }) as never;
  const controller = new IncidentsController(
    useCase(mocks.list),
    useCase(mocks.get),
    useCase(mocks.create),
    useCase(mocks.update),
    useCase(mocks.attach),
    useCase(mocks.attachment),
    { open: mocks.open } as unknown as FileStorageService,
  );
  return { controller, ...mocks };
}

describe('IncidentsController', () => {
  it('présente l’historique dans l’ordre et le lien des pièces jointes', async () => {
    const [response] = await setup().controller.list(tenant);
    expect(response.tenantName).toBe('Alice Martin');
    expect(response.timeline.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(response.attachments[0].url).toBe(
      '/incidents/inc-1/attachments/att-1',
    );
  });

  it('crée un incident, ou refuse sans bail en cours', async () => {
    const { controller, create } = setup();
    create.mockResolvedValueOnce(ok('inc-1'));
    await expect(
      controller.create(tenant, {} as CreateIncidentDto),
    ).resolves.toMatchObject({ id: 'inc-1' });

    create.mockResolvedValueOnce(err({ code: 'LEASE_NOT_FOUND' }));
    expect(
      await refusal(controller.create(tenant, {} as CreateIncidentDto)),
    ).toEqual([404, 'Aucun bail en cours ne correspond.']);
  });

  const statusDto = {
    status: IncidentStatus.Resolved,
  } as UpdateIncidentStatusDto;

  it.each([
    ['INCIDENT_NOT_FOUND', 404],
    ['INCIDENT_CLOSED', 409],
    ['TRANSITION_NOT_ALLOWED', 403],
  ])('traduit le refus de statut %s', async (code, status) => {
    const { controller, update } = setup();
    update.mockResolvedValue(err({ code }));
    expect(
      (await refusal(controller.changeStatus(tenant, 'inc-1', statusDto)))[0],
    ).toBe(status);
  });

  it('renvoie l’incident après un changement ou un dépôt', async () => {
    const { controller, update, attach } = setup();
    update.mockResolvedValue(ok('inc-1'));
    attach.mockResolvedValue(ok('inc-1'));
    await expect(
      controller.changeStatus(tenant, 'inc-1', statusDto),
    ).resolves.toMatchObject({ id: 'inc-1' });
    await expect(
      controller.upload(tenant, 'inc-1', undefined),
    ).resolves.toMatchObject({ id: 'inc-1' });
    expect(attach).toHaveBeenCalledWith(tenant, 'inc-1', []);
  });

  it.each([
    [{ code: 'NO_FILE' }, 400, 'Aucun fichier reçu'],
    [{ code: 'UNSUPPORTED_FILE_TYPE', fileName: 'a.exe' }, 400, '« a.exe »'],
    [{ code: 'INCIDENT_NOT_FOUND' }, 404, 'Incident introuvable'],
    [{ code: 'INCIDENT_CLOSED' }, 409, 'est clos'],
    [
      { code: 'TOO_MANY_ATTACHMENTS', remaining: 2 },
      409,
      'Limite de 10 pièces jointes : encore 2',
    ],
  ])('explique le refus d’un dépôt %j', async (error, status, message) => {
    const { controller, attach } = setup();
    attach.mockResolvedValue(err(error));
    expect(await refusal(controller.upload(tenant, 'inc-1', []))).toEqual([
      status,
      expect.stringContaining(message) as string,
    ]);
  });

  it('sert une pièce jointe', async () => {
    const { controller, attachment, open } = setup();
    attachment.mockResolvedValue(
      ok({
        storageKey: 'incidents/1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 7,
        originalName: 'fuite.jpg',
      }),
    );
    const file = await controller.download(tenant, 'inc-1', 'att-1');
    expect(open).toHaveBeenCalledWith('incidents/1.jpg');
    expect(file.getHeaders()).toMatchObject({ type: 'image/jpeg', length: 7 });
  });

  it('répond 404 pour un incident ou une pièce jointe introuvable', async () => {
    const { controller, get, attachment, open } = setup();
    get.mockResolvedValue(err({ code: 'INCIDENT_NOT_FOUND' }));
    attachment.mockResolvedValue(err({ code: 'ATTACHMENT_NOT_FOUND' }));
    expect(await refusal(controller.findOne(tenant, 'inc-9'))).toEqual([
      404,
      'Incident introuvable.',
    ]);
    expect(
      await refusal(controller.download(tenant, 'inc-1', 'att-9')),
    ).toEqual([404, 'Pièce jointe introuvable.']);
    expect(open).not.toHaveBeenCalled();
  });
});

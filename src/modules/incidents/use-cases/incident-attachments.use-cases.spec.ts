import type { DataSource, Repository } from 'typeorm';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import { err, ok } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { type User, UserRole } from '../../users/entities/user.entity';
import { IncidentAttachment } from '../entities/incident-attachment.entity';
import { Incident, IncidentStatus } from '../entities/incident.entity';
import {
  AddIncidentAttachmentsUseCase,
  GetIncidentAttachmentUseCase,
  MAX_ATTACHMENTS_PER_INCIDENT,
} from './incident-attachments.use-cases';
import type { GetIncidentUseCase } from './incidents.use-cases';

const tenant: AuthenticatedUser = { id: 'user-1', role: UserRole.Tenant };
const incident = (status = IncidentStatus.New) =>
  Object.assign(new Incident(), { id: 'inc-1', status });
const upload = (originalname: string, buffer: Buffer) => ({
  originalname,
  buffer,
  size: buffer.length,
});
const photo = upload('fuite.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
const html = upload('piege.jpg', Buffer.from('<script></script>'));

function setup({
  visible = incident(),
  locked = incident(),
  existing = 0,
  saveError,
}: {
  visible?: Incident | null;
  /** État de l'incident au moment de poser le verrou. */
  locked?: Incident | null;
  existing?: number;
  saveError?: Error;
} = {}) {
  const manager = {
    findOne: jest.fn().mockResolvedValue(locked),
    count: jest.fn().mockResolvedValue(existing),
    create: jest.fn((Entity: new () => object, fields: object) =>
      Object.assign(new Entity(), fields),
    ),
    save: jest.fn((entity: object) =>
      saveError ? Promise.reject(saveError) : Promise.resolve(entity),
    ),
  };
  let count = 0;
  const storage = {
    save: jest.fn(() => Promise.resolve(`incidents/${++count}.jpg`)),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const useCase = new AddIncidentAttachmentsUseCase(
    {
      transaction: (work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
    } as unknown as DataSource,
    {
      execute: jest
        .fn()
        .mockResolvedValue(
          visible ? ok(visible) : err({ code: 'INCIDENT_NOT_FOUND' }),
        ),
    } as unknown as GetIncidentUseCase,
    storage as unknown as FileStorageService,
    {
      findOneOrFail: () =>
        Promise.resolve({ firstName: 'Alice', lastName: 'Martin' }),
    } as unknown as Repository<User>,
  );
  return { useCase, manager, storage };
}

describe('AddIncidentAttachmentsUseCase', () => {
  it('joint les photos au nom de leur auteur', async () => {
    const { useCase, manager, storage } = setup();
    expect(await useCase.execute(tenant, 'inc-1', [photo])).toEqual(
      ok('inc-1'),
    );
    expect(manager.create).toHaveBeenCalledWith(
      IncidentAttachment,
      expect.objectContaining({
        incidentId: 'inc-1',
        storageKey: 'incidents/1.jpg',
        uploadedByName: 'Alice Martin',
      }),
    );
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it.each([
    ['aucun fichier', {}, [], 'NO_FILE'],
    ['incident inaccessible', { visible: null }, [photo], 'INCIDENT_NOT_FOUND'],
    [
      'incident clos',
      { visible: incident(IncidentStatus.Resolved) },
      [photo],
      'INCIDENT_CLOSED',
    ],
    ['contenu non reconnu', {}, [photo, html], 'UNSUPPORTED_FILE_TYPE'],
  ])('n’écrit rien : %s', async (_label, options, files, code) => {
    const { useCase, storage } = setup(options);
    expect(await useCase.execute(tenant, 'inc-1', files)).toMatchObject({
      ok: false,
      error: { code },
    });
    expect(storage.save).not.toHaveBeenCalled();
  });

  it.each([
    ['incident supprimé', { locked: null }, { code: 'INCIDENT_NOT_FOUND' }],
    [
      'incident clos entre-temps',
      { locked: incident(IncidentStatus.Resolved) },
      { code: 'INCIDENT_CLOSED' },
    ],
    [
      'limite dépassée',
      { existing: MAX_ATTACHMENTS_PER_INCIDENT - 1 },
      { code: 'TOO_MANY_ATTACHMENTS', remaining: 1 },
    ],
  ])('efface les fichiers déjà écrits : %s', async (_label, options, error) => {
    const { useCase, storage } = setup(options);
    expect(await useCase.execute(tenant, 'inc-1', [photo, photo])).toEqual(
      err(error),
    );
    expect(storage.remove.mock.calls).toEqual([
      ['incidents/1.jpg'],
      ['incidents/2.jpg'],
    ]);
  });

  it('efface les fichiers si la base échoue', async () => {
    const { useCase, storage } = setup({ saveError: new Error('base coupée') });
    await expect(useCase.execute(tenant, 'inc-1', [photo])).rejects.toThrow(
      'base coupée',
    );
    expect(storage.remove).toHaveBeenCalledWith('incidents/1.jpg');
  });
});

describe('GetIncidentAttachmentUseCase', () => {
  const attachment = { id: 'att-1' } as IncidentAttachment;
  const setupGet = (visible: boolean, found: IncidentAttachment | null) => {
    const findOne = jest.fn().mockResolvedValue(found);
    return {
      findOne,
      useCase: new GetIncidentAttachmentUseCase(
        { findOne } as unknown as Repository<IncidentAttachment>,
        {
          execute: () =>
            Promise.resolve(
              visible ? ok(incident()) : err({ code: 'INCIDENT_NOT_FOUND' }),
            ),
        } as unknown as GetIncidentUseCase,
      ),
    };
  };

  it('sert une pièce jointe de l’incident demandé', async () => {
    const { useCase, findOne } = setupGet(true, attachment);
    expect(await useCase.execute(tenant, 'inc-1', 'att-1')).toEqual(
      ok(attachment),
    );
    expect(findOne).toHaveBeenCalledWith({
      where: { id: 'att-1', incidentId: 'inc-1' },
    });
  });

  it('ne révèle pas pourquoi une pièce jointe est inaccessible', async () => {
    const hidden = setupGet(false, attachment);
    const missing = setupGet(true, null);
    const expected = err({ code: 'ATTACHMENT_NOT_FOUND' });
    expect(await hidden.useCase.execute(tenant, 'inc-1', 'att-1')).toEqual(
      expected,
    );
    expect(hidden.findOne).not.toHaveBeenCalled();
    expect(await missing.useCase.execute(tenant, 'inc-1', 'att-9')).toEqual(
      expected,
    );
  });
});

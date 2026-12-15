import type { ConfigService } from '@nestjs/config';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import type { Env } from '../config/env.config';
import { FileStorageService } from './file-storage.service';
import { detectFileType, sanitizeFileName } from './file-type';

describe('FileStorageService', () => {
  let root: string;
  let storage: FileStorageService;
  const warn = jest.fn();

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'patrimoine-'));
    storage = new FileStorageService({
      get: () => root,
    } as unknown as ConfigService<Env, true>);
    warn.mockClear();
    storage['logger'].warn = warn;
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('enregistre, relit puis supprime un fichier', async () => {
    const key = await storage.save('incidents', Buffer.from('contenu'), 'pdf');
    expect(key).toMatch(/^incidents\/[0-9a-f-]{36}\.pdf$/);
    expect(await text(storage.open(key))).toBe('contenu');

    await storage.remove(key);
    expect(await readdir(join(root, 'incidents'))).toEqual([]);
    // Le supprimer encore n'est pas une erreur.
    await expect(storage.remove(key)).resolves.toBeUndefined();
  });

  it.each(['../../etc/passwd', '/etc/passwd', 'incidents/../../x.pdf'])(
    'refuse la clé %s, qui sort du dossier',
    async (key) => {
      expect(() => storage.open(key)).toThrow('Invalid storage key');
      await storage.remove(key);
      expect(warn).toHaveBeenCalled();
    },
  );
});

describe('detectFileType', () => {
  it.each([
    ['image/jpeg', [0xff, 0xd8, 0xff, 0xe0]],
    ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['image/webp', [...Buffer.from('RIFF0000WEBP')]],
    ['application/pdf', [...Buffer.from('%PDF-1.7')]],
    [null, [...Buffer.from('RIFF0000WAVE')]],
    [null, [...Buffer.from('<svg onload=alert(1)>')]],
    [null, []],
  ])('reconnaît %s à son contenu', (expected, bytes) => {
    expect(detectFileType(Buffer.from(bytes))).toBe(expected);
  });
});

describe('sanitizeFileName', () => {
  // multer transmet le nom en latin1.
  const received = (name: string) =>
    Buffer.from(name, 'utf8').toString('latin1');

  it.each([
    ['reçu août.pdf', 'reçu août.pdf'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\ada\\bail.pdf', 'bail.pdf'],
    ['a"b<c>\r\n.pdf', 'abc.pdf'],
    ['???', 'fichier'],
  ])('nettoie « %s »', (name, expected) => {
    expect(sanitizeFileName(received(name))).toBe(expected);
  });

  it('borne la longueur du nom', () => {
    expect(sanitizeFileName('a'.repeat(500))).toHaveLength(200);
  });
});

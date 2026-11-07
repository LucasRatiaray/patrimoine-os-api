import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Env } from '../config/env.config';

/**
 * Stockage des fichiers déposés, sur disque local (volume Docker en
 * production). Les fichiers sont rangés sous une clé aléatoire : aucun nom
 * fourni par l'utilisateur n'entre dans un chemin.
 */
@Injectable()
export class FileStorageService {
  private readonly logger = new Logger(FileStorageService.name);
  private readonly root: string;

  constructor(config: ConfigService<Env, true>) {
    this.root = resolve(config.get('UPLOAD_DIR', { infer: true }));
  }

  /** Enregistre le contenu et renvoie sa clé de stockage. */
  async save(
    folder: string,
    content: Buffer,
    extension: string,
  ): Promise<string> {
    const key = `${folder}/${randomUUID()}.${extension}`;
    const path = this.pathOf(key);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, content, { flag: 'wx' });
    return key;
  }

  open(key: string): ReadStream {
    return createReadStream(this.pathOf(key));
  }

  /** Suppression best-effort : un fichier déjà absent n'est pas une erreur. */
  async remove(key: string): Promise<void> {
    try {
      await rm(this.pathOf(key), { force: true });
    } catch (error) {
      this.logger.warn(`Could not remove stored file ${key}: ${String(error)}`);
    }
  }

  private pathOf(key: string): string {
    if (!/^[a-z0-9-]+\/[0-9a-f-]{36}\.[a-z]+$/.test(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return join(this.root, key);
  }
}

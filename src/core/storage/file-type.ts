/** Types de fichiers acceptés à l'upload, reconnus par leur signature binaire. */
export const ALLOWED_FILE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;

export type AllowedMimeType = keyof typeof ALLOWED_FILE_TYPES;

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length &&
  bytes.every((byte, i) => buffer[offset + i] === byte);

/**
 * Détermine le type réel du fichier à partir de ses premiers octets. Le type
 * annoncé par le navigateur et l'extension ne sont pas fiables : un fichier
 * HTML renommé en `.jpg` serait sinon servi tel quel.
 */
export function detectFileType(buffer: Buffer): AllowedMimeType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (
    startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8) // WEBP
  ) {
    return 'image/webp';
  }
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return 'application/pdf'; // %PDF-
  }
  return null;
}

/**
 * Nom d'origine affichable : sans chemin, sans caractères de contrôle ni
 * séparateurs, borné à 200 caractères.
 */
export function sanitizeFileName(name: string): string {
  // multer décode le nom en latin1 : on le relit en UTF-8 pour les accents.
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  const base = decoded.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '').trim();
  return (cleaned || 'fichier').slice(0, 200);
}

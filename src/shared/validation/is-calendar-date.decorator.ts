import { applyDecorators } from '@nestjs/common';
import { IsISO8601, Matches } from 'class-validator';

/**
 * Date calendaire au format YYYY-MM-DD, sans heure ni fuseau, et réellement
 * existante (2026-02-30 est refusée).
 */
export const IsCalendarDate = () =>
  applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, {
      message: '$property doit être une date au format AAAA-MM-JJ.',
    }),
    IsISO8601({ strict: true, strictSeparator: true }),
  );

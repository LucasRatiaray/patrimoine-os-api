import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Rouvre une route que le guard global ferme par défaut. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

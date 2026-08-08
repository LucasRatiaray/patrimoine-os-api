import { Request } from 'express';
import { UserRole } from '../../users/entities/user.entity';

/** Ce que le guard extrait du token. Jamais l'entité, jamais un SELECT. */
export type AuthenticatedUser = {
  id: string;
  role: UserRole;
};

/** Une requête ayant traversé le guard : `user` y est garanti. */
export type RequestWithUser = Request & { user: AuthenticatedUser };

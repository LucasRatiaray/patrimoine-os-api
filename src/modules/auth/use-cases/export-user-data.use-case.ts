import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { ok, err, type Result } from '../../../shared/result';
import {
  PersonalDataCollector,
  type BusinessDataExport,
} from '../../privacy/personal-data.collector';

export type ExportUserDataError = { code: 'USER_NOT_FOUND' };

export interface UserDataExport {
  exportDate: string;
  rgpdNotice: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phoneNumber: string | null;
    role: string;
    status: string;
    isEmailVerified: boolean;
    emailVerifiedAt: string | null;
    twoFactorEnabled: boolean;
    /** Compte Google relié pour la connexion (l'identifiant Google n'est pas exporté). */
    googleLinked: boolean;
    lastPasswordChangeAt: string;
    lastLoginAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  /**
   * Données métier liées au compte (biens, baux, loyers, incidents,
   * candidatures, messages), dans le format des réponses de l'API.
   */
  businessData: BusinessDataExport;
  securityAndPrivacyAudit: {
    failedLoginCount: number;
    lockedUntil: string | null;
    cookiePolicyConsent: string;
    rights: {
      rectification: string;
      portability: string;
      erasure: string;
      complaint: string;
    };
  };
}

@Injectable()
export class ExportUserDataUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly businessData: PersonalDataCollector,
  ) {}

  async execute(
    userId: string,
  ): Promise<Result<UserDataExport, ExportUserDataError>> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    const exportData: UserDataExport = {
      exportDate: new Date().toISOString(),
      rgpdNotice:
        "Export de données à caractère personnel conformément à l'Article 20 du Règlement Général sur la Protection des Données (RGPD - Droit à la portabilité). Les fichiers déposés (photos, justificatifs) sont listés avec leur chemin de téléchargement (champ `url`, relatif à /api/v1, accessible avec votre session).",
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        role: user.role,
        status: user.status,
        isEmailVerified: user.isEmailVerified(),
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
        twoFactorEnabled: user.twoFactorEnabled,
        googleLinked: user.googleId !== null && user.googleId !== undefined,
        lastPasswordChangeAt: user.lastPasswordChangeAt.toISOString(),
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
      businessData: await this.businessData.collect(user),
      securityAndPrivacyAudit: {
        failedLoginCount: user.failedLoginCount,
        lockedUntil: user.lockedUntil?.toISOString() ?? null,
        cookiePolicyConsent: 'Conforme aux directives CNIL / RGPD 2026',
        rights: {
          rectification:
            "Article 16 du RGPD - Vous pouvez modifier vos informations depuis l'interface.",
          portability:
            "Article 20 du RGPD - Ce présent fichier exporte l'intégralité de vos données lisibles.",
          erasure:
            "Article 17 du RGPD - Vous pouvez demander l'effacement définitif de votre compte à tout moment.",
          complaint:
            "Vous disposez du droit d'introduire une réclamation auprès de la CNIL (cnil.fr).",
        },
      },
    };

    return ok(exportData);
  }
}

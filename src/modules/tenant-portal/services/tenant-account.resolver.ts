import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';

export type TenantAccount = {
  user: User;
  /** Fiches locataire tenues par un ou plusieurs propriétaires pour ce compte. */
  tenants: Tenant[];
};

/**
 * Relie un compte « tenant » aux fiches locataire créées par les
 * propriétaires. Le lien se fait par l'adresse e-mail : elle est vérifiée
 * avant toute connexion, et c'est celle que le propriétaire a saisie pour
 * son locataire (elle fait office d'invitation).
 */
@Injectable()
export class TenantAccountResolver {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
  ) {}

  async resolve(userId: string): Promise<TenantAccount | null> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (user === null || !user.isEmailVerified()) {
      return null;
    }

    // Les deux e-mails sont normalisés en minuscules à l'écriture.
    const tenants = await this.tenants.find({
      where: { email: user.email.toLowerCase() },
      order: { createdAt: 'ASC' },
    });

    return { user, tenants };
  }
}

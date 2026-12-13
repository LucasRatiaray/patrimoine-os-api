import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { LessThan, Repository } from 'typeorm';
import { AppModule } from '../../app.module';
import { RentalApplication } from '../../modules/applications/entities/rental-application.entity';
import { ApplicationStatus } from '../../modules/applications/entities/application.enums';
import { IncidentEvent } from '../../modules/incidents/entities/incident-event.entity';
import { Incident } from '../../modules/incidents/entities/incident.entity';
import {
  IncidentCategory,
  IncidentStatus,
  IncidentUrgency,
} from '../../modules/incidents/entities/incident.enums';
import { Lease } from '../../modules/leases/entities/lease.entity';
import {
  Property,
  PropertyStatus,
} from '../../modules/properties/entities/property.entity';
import { RentPayment } from '../../modules/rents/entities/rent-payment.entity';
import { RentScheduleService } from '../../modules/rents/services/rent-schedule.service';
import { Tenant } from '../../modules/tenants/entities/tenant.entity';
import {
  User,
  UserRole,
  UserStatus,
} from '../../modules/users/entities/user.entity';
import { startOfMonth, todayInParis } from '../../shared/time/calendar';

/**
 * Jeu de données de démonstration : un administrateur, une propriétaire avec
 * quatre biens, deux locataires avec leur compte, des loyers sur plusieurs
 * mois (dont un en retard), un incident et une candidature.
 *
 *   SEED_PASSWORD='…' node dist/core/database/seed.js      (image Docker)
 *   SEED_PASSWORD='…' npm run seed                          (développement)
 *
 * Le mot de passe commun n'est jamais écrit dans le code. Sans effet si les
 * données existent déjà : on peut le relancer sans risque.
 */

const DOMAIN = 'patrimoine-os.example';
export const DEMO_ACCOUNTS = {
  admin: `admin@${DOMAIN}`,
  owner: `proprietaire@${DOMAIN}`,
  tenant: `chloe.bernard@${DOMAIN}`,
  secondTenant: `lucas.martin@${DOMAIN}`,
  candidate: `candidat@${DOMAIN}`,
} as const;

const logger = new Logger('Seed');

/** Premier jour du mois, `months` mois avant celui de `today`. */
function monthsAgo(today: string, months: number): string {
  const [year, month] = startOfMonth(today).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 - months, 1));
  return date.toISOString().slice(0, 10);
}

async function seed(): Promise<void> {
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 12) {
    throw new Error(
      'SEED_PASSWORD doit contenir au moins 12 caractères (majuscule, minuscule, chiffre, symbole).',
    );
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const repo = <T extends object>(entity: new () => T): Repository<T> =>
      app.get<Repository<T>>(getRepositoryToken(entity));
    const users = repo(User);
    const properties = repo(Property);
    const tenants = repo(Tenant);
    const leases = repo(Lease);
    const rents = repo(RentPayment);
    const incidents = repo(Incident);
    const incidentEvents = repo(IncidentEvent);
    const applications = repo(RentalApplication);

    if (await users.exists({ where: { email: DEMO_ACCOUNTS.owner } })) {
      logger.log('Données de démonstration déjà présentes : rien à faire.');
      return;
    }

    const today = todayInParis();
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });
    const account = (
      email: string,
      role: UserRole,
      firstName: string,
      lastName: string,
    ) =>
      users.create({
        email,
        passwordHash,
        firstName,
        lastName,
        role,
        status: UserStatus.Active,
        emailVerifiedAt: new Date(),
        lastPasswordChangeAt: new Date(),
      });

    const [, owner, tenantUser, secondTenantUser, candidate] = await users.save(
      [
        account(DEMO_ACCOUNTS.admin, UserRole.Admin, 'Alex', 'Admin'),
        account(DEMO_ACCOUNTS.owner, UserRole.Owner, 'Camille', 'Laurent'),
        account(DEMO_ACCOUNTS.tenant, UserRole.Tenant, 'Chloé', 'Bernard'),
        account(DEMO_ACCOUNTS.secondTenant, UserRole.Tenant, 'Lucas', 'Martin'),
        account(DEMO_ACCOUNTS.candidate, UserRole.Tenant, 'Inès', 'Moreau'),
      ],
    );

    const [studio, apartment, house] = await properties.save([
      properties.create({
        ownerId: owner.id,
        name: 'Studio Bastille',
        address: '12 rue de la Roquette, 75011 Paris',
        status: PropertyStatus.Occupied,
        monthlyRent: 890,
        charges: 60,
        deposit: 890,
        dpe: 'D',
        description: 'Studio de 24 m² rénové, au 3e étage avec ascenseur.',
        latitude: 48.8546,
        longitude: 2.3725,
      }),
      properties.create({
        ownerId: owner.id,
        name: 'T3 Croix-Rousse',
        address: '8 rue d’Austerlitz, 69004 Lyon',
        status: PropertyStatus.Occupied,
        monthlyRent: 1150,
        charges: 90,
        deposit: 1150,
        dpe: 'C',
        description: 'Trois pièces lumineux de 68 m² avec balcon.',
        latitude: 45.7765,
        longitude: 4.8318,
      }),
      properties.create({
        ownerId: owner.id,
        name: 'Maison Chartrons',
        address: '25 rue Notre-Dame, 33000 Bordeaux',
        status: PropertyStatus.Vacant,
        monthlyRent: 1480,
        charges: 40,
        deposit: 1480,
        dpe: 'B',
        listed: true,
        description:
          'Maison de ville de 95 m² avec jardin, trois chambres, proche du tram.',
        latitude: 44.8526,
        longitude: -0.5701,
      }),
      properties.create({
        ownerId: owner.id,
        name: 'Loft Euralille',
        address: '3 boulevard de Turin, 59777 Lille',
        status: PropertyStatus.UnderWorks,
        monthlyRent: 980,
        charges: 70,
        deposit: 980,
        dpe: 'E',
        description: 'Loft de 55 m² en cours de rénovation énergétique.',
        latitude: 50.6365,
        longitude: 3.0746,
      }),
    ]);

    const [chloe, lucas] = await tenants.save([
      tenants.create({
        ownerId: owner.id,
        firstName: tenantUser.firstName,
        lastName: tenantUser.lastName,
        email: tenantUser.email,
        phone: '06 12 34 56 78',
      }),
      tenants.create({
        ownerId: owner.id,
        firstName: secondTenantUser.firstName,
        lastName: secondTenantUser.lastName,
        email: secondTenantUser.email,
        phone: '07 98 76 54 32',
      }),
    ]);

    const [chloeLease, lucasLease] = await leases.save([
      leases.create({
        ownerId: owner.id,
        propertyId: studio.id,
        tenantId: chloe.id,
        monthlyRent: studio.monthlyRent,
        charges: studio.charges,
        deposit: studio.deposit,
        startDate: monthsAgo(today, 9),
        endDate: null,
        durationLabel: '1 an (meublé)',
      }),
      leases.create({
        ownerId: owner.id,
        propertyId: apartment.id,
        tenantId: lucas.id,
        monthlyRent: apartment.monthlyRent,
        charges: apartment.charges,
        deposit: apartment.deposit,
        startDate: monthsAgo(today, 4),
        endDate: null,
        durationLabel: '3 ans (vide)',
      }),
    ]);

    // Échéances jusqu'au mois en cours, puis paiements : tout est réglé sauf
    // le dernier loyer échu de Lucas, qui apparaît donc en retard.
    await app.get(RentScheduleService).syncForOwner(owner.id, today);
    const due = await rents.find({
      where: { ownerId: owner.id, dueDate: LessThan(today) },
      order: { dueDate: 'DESC' },
    });
    const lateRent = due.find((rent) => rent.leaseId === lucasLease.id);
    await rents.save(
      due
        .filter((rent) => rent.id !== lateRent?.id)
        .map((rent) =>
          Object.assign(rent, {
            amountPaid: rent.amount,
            paymentDate: rent.dueDate,
            paymentMethod: 'virement',
          }),
        ),
    );

    const incident = await incidents.save(
      incidents.create({
        ownerId: owner.id,
        leaseId: chloeLease.id,
        propertyId: studio.id,
        tenantId: chloe.id,
        title: 'Fuite sous l’évier de la cuisine',
        category: IncidentCategory.Plumbing,
        urgency: IncidentUrgency.High,
        description:
          'De l’eau coule sous l’évier dès qu’on ouvre le robinet. J’ai coupé l’arrivée d’eau.',
        status: IncidentStatus.InProgress,
      }),
    );
    await incidentEvents.save([
      incidentEvents.create({
        incidentId: incident.id,
        status: IncidentStatus.New,
        comment: 'Incident signalé.',
        authorName: `${tenantUser.firstName} ${tenantUser.lastName}`,
        authorRole: UserRole.Tenant,
      }),
      incidentEvents.create({
        incidentId: incident.id,
        status: IncidentStatus.InProgress,
        comment: 'Plombier contacté, intervention prévue cette semaine.',
        authorName: `${owner.firstName} ${owner.lastName}`,
        authorRole: UserRole.Owner,
      }),
    ]);

    await applications.save(
      applications.create({
        ownerId: owner.id,
        propertyId: house.id,
        applicantId: candidate.id,
        applicantFirstName: candidate.firstName,
        applicantLastName: candidate.lastName,
        applicantEmail: candidate.email,
        occupation: 'Ingénieure en CDI',
        monthlyIncome: 4200,
        comment: 'Disponible pour une visite en semaine après 18 h.',
        status: ApplicationStatus.Pending,
      }),
    );

    logger.log(
      `Données de démonstration créées : ${Object.values(DEMO_ACCOUNTS).join(', ')}`,
    );
  } finally {
    await app.close();
  }
}

seed().catch((error: unknown) => {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

import type { RentalApplication } from '../entities/rental-application.entity';
import { applicationsToNotify } from './applications.use-cases';

const application = (id: string) => ({ id }) as RentalApplication;

describe('applicationsToNotify', () => {
  it('ne prévient qu’une fois le candidat dont le dossier est refusé', () => {
    const refused = application('a1');

    // Refus : le dossier décidé est aussi dans la liste des dossiers fermés.
    expect(applicationsToNotify(refused, [refused]).map((a) => a.id)).toEqual([
      'a1',
    ]);
  });

  it('prévient le candidat accepté et ceux dont le dossier est fermé', () => {
    const accepted = application('a1');
    const others = [application('a2'), application('a3')];

    expect(applicationsToNotify(accepted, others).map((a) => a.id)).toEqual([
      'a1',
      'a2',
      'a3',
    ]);
  });
});

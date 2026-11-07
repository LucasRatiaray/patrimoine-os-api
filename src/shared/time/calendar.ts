/**
 * Outils sur les dates calendaires `YYYY-MM-DD` (sans heure). Les loyers et
 * les baux raisonnent en jours civils français : « aujourd'hui » se calcule
 * donc dans le fuseau Europe/Paris, pas en UTC.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const BUSINESS_TIME_ZONE = 'Europe/Paris';

const MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

/** Date du jour à Paris, au format YYYY-MM-DD. */
export function todayInParis(now: Date = new Date()): string {
  // Le format suédois produit nativement YYYY-MM-DD.
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: BUSINESS_TIME_ZONE,
  }).format(now);
}

function toUtcMs(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Nombre de jours de `from` à `to` (négatif si `to` est avant). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

/** Premier jour du mois de la date : 2026-06-17 -> 2026-06-01. */
export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** Jour donné du mois de `monthStart` : (2026-06-01, 5) -> 2026-06-05. */
export function dayOfMonth(monthStart: string, day: number): string {
  return `${monthStart.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

/** Débuts de mois de `from` à `to` inclus : [2026-01-01, 2026-02-01, …]. */
export function monthStartsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = startOfMonth(from).split('-').map(Number);
  const last = startOfMonth(to);

  for (;;) {
    const current = `${year}-${String(month).padStart(2, '0')}-01`;
    if (current > last) {
      return months;
    }
    months.push(current);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

/** Libellé français d'un mois : 2026-06-01 -> « Juin 2026 ». */
export function monthLabel(monthStart: string): string {
  const [year, month] = monthStart.split('-').map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

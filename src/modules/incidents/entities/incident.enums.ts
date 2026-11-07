/**
 * Énumérations des incidents, dans un fichier à part : les deux entités les
 * utilisent et s'importent mutuellement (un import circulaire laisserait
 * l'énumération `undefined` au moment où TypeORM lit les décorateurs).
 */
/** Valeurs exposées telles quelles par l'API : c'est le contrat du front. */
export enum IncidentCategory {
  Plumbing = 'plomberie',
  Electricity = 'électricité',
  Heating = 'chauffage',
  Locksmith = 'serrurerie',
  Other = 'autre',
}

export enum IncidentUrgency {
  Low = 'faible',
  Medium = 'moyenne',
  High = 'haute',
  Critical = 'critique',
}

export enum IncidentStatus {
  New = 'nouveau',
  InProgress = 'en_cours',
  Resolved = 'résolu',
  Cancelled = 'annulé',
}

export const OPEN_INCIDENT_STATUSES = [
  IncidentStatus.New,
  IncidentStatus.InProgress,
];

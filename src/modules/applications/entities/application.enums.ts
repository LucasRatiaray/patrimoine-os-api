export enum ApplicationStatus {
  Pending = 'pending',
  Accepted = 'accepted',
  Rejected = 'rejected',
  Withdrawn = 'withdrawn',
}

/**
 * Justificatifs d'un dossier de location (liste limitative du décret
 * n° 2015-1437 : identité, domicile, activité professionnelle, ressources).
 */
export enum ApplicationDocumentCategory {
  Identity = 'identity',
  Residence = 'residence',
  Professional = 'professional',
  Tax = 'tax',
}

export const REQUIRED_DOCUMENT_CATEGORIES: readonly ApplicationDocumentCategory[] =
  [ApplicationDocumentCategory.Identity, ApplicationDocumentCategory.Residence];

/**
 * Un jeton à usage unique est consommé quand l'événement qu'il autorise a eu
 * lieu après son émission (changement de mot de passe, connexion). `iat` est
 * en secondes : on compare à la seconde pour ne pas rejeter un jeton émis dans
 * la même seconde qu'un événement antérieur.
 */
export function isConsumedSince(iat: number, eventAt: Date | null): boolean {
  return !!eventAt && Math.floor(eventAt.getTime() / 1000) > iat;
}

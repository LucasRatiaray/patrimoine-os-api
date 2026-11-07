import type { ValueTransformer } from 'typeorm';

/**
 * Le driver `pg` renvoie les colonnes `numeric` sous forme de chaîne pour ne
 * pas perdre de précision. Les montants manipulés ici (loyers, charges) tiennent
 * largement dans un `number` : on convertit à la lecture.
 */
export const decimalTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

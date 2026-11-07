import type { UpdatePropertyDto } from '../dto/update-property.dto';
import type { Property } from '../entities/property.entity';

/**
 * Recopie sur l'entité les champs effectivement fournis. Partagé par la
 * création et la mise à jour pour que les deux traduisent le contrat
 * HTTP (ex. `coordinates`) de la même manière.
 */
export function applyPropertyChanges(
  property: Property,
  changes: UpdatePropertyDto,
): Property {
  const { coordinates, imageUrl, ...scalarFields } = changes;

  for (const [key, value] of Object.entries(scalarFields)) {
    if (value !== undefined) {
      Object.assign(property, { [key]: value });
    }
  }

  if (imageUrl !== undefined) {
    property.imageUrl = imageUrl;
  }

  if (coordinates !== undefined) {
    property.latitude = coordinates.lat;
    property.longitude = coordinates.lng;
  }

  return property;
}

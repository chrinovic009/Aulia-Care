import { BadRequestException } from '@nestjs/common';

/**
 * Precise address of a place inside the establishment (service, consultation
 * office, nursing station, room): a patient is only ever sent to a place he
 * or she can find. Building and floor are required; wing and landmark help.
 */
export type PlaceAddressInput = { building?: string | null; floor?: string | null; wing?: string | null; location?: string | null };
export type PlaceAddress = { building: string; floor: string; wing: string | null; location: string | null };

const clean = (value: string | null | undefined, label: string, max = 120) => {
  const text = (value ?? '').toString().trim().replace(/\s+/g, ' ');
  if (text.length > max) throw new BadRequestException(`${label} : ${max} caractères au plus.`);
  return text;
};

export const ADDRESS_REQUIRED = 'L’adresse précise est obligatoire : indiquez le bâtiment et le niveau (étage) pour que le patient trouve le lieu.';

/** Address of a new place: building and floor are required. */
export function requireAddress(input: PlaceAddressInput): PlaceAddress {
  const building = clean(input.building, 'Bâtiment', 80);
  const floor = clean(input.floor, 'Niveau', 40);
  if (!building || !floor) throw new BadRequestException(ADDRESS_REQUIRED);
  return { building, floor, wing: clean(input.wing, 'Aile ou couloir', 80) || null, location: clean(input.location, 'Repère', 240) || null };
}

/** Address changes on an update: only the parts sent, never emptied. */
export function addressPatch(input: PlaceAddressInput): Partial<PlaceAddress> {
  const patch: Partial<PlaceAddress> = {};
  if (input.building !== undefined) {
    const building = clean(input.building, 'Bâtiment', 80);
    if (!building) throw new BadRequestException(ADDRESS_REQUIRED);
    patch.building = building;
  }
  if (input.floor !== undefined) {
    const floor = clean(input.floor, 'Niveau', 40);
    if (!floor) throw new BadRequestException(ADDRESS_REQUIRED);
    patch.floor = floor;
  }
  if (input.wing !== undefined) patch.wing = clean(input.wing, 'Aile ou couloir', 80) || null;
  if (input.location !== undefined) patch.location = clean(input.location, 'Repère', 240) || null;
  return patch;
}

/** "Bâtiment B · Niveau 1 · Aile est — près de la caisse" */
export function formatAddress(address: PlaceAddressInput & { door?: string | null }): string | null {
  const parts = [
    address.building ? `Bâtiment ${address.building}` : null,
    address.floor ? `${/^(rez|rdc|sous)/i.test(address.floor) ? '' : 'Niveau '}${address.floor}` : null,
    address.wing || null,
    address.door ? `Porte ${address.door}` : null,
  ].filter(Boolean);
  if (!parts.length) return address.location?.trim() || null;
  return `${parts.join(' · ')}${address.location ? ` — ${address.location}` : ''}`;
}

export const hasAddress = (address: PlaceAddressInput) => Boolean(address.building?.trim() && address.floor?.trim());

/** Pure rules of the controlled-drug register and of transfusion safety (tested). */

export type Movement = 'RECEPTION' | 'DISPENSE' | 'RETURN' | 'DESTRUCTION' | 'INVENTORY';
/** Movements that need a second person: a controlled drug never leaves the register on one signature. */
export const WITNESSED: Movement[] = ['DISPENSE', 'DESTRUCTION', 'INVENTORY'];

/** New balance after a movement; INVENTORY sets the counted quantity. A balance never goes negative. */
export function nextBalance(current: number, movement: Movement, quantity: number) {
  if (!Number.isFinite(quantity) || quantity < 0 || (movement !== 'INVENTORY' && quantity === 0)) throw new Error('Quantité invalide.');
  const next = movement === 'INVENTORY' ? quantity : movement === 'RECEPTION' || movement === 'RETURN' ? current + quantity : current - quantity;
  if (next < 0) throw new Error(`Stock insuffisant au registre : ${current} disponible(s).`);
  return next;
}

export type BloodGroup = 'O-' | 'O+' | 'A-' | 'A+' | 'B-' | 'B+' | 'AB-' | 'AB+';
export const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
export type ProductType = 'CGR' | 'SANG_TOTAL' | 'PFC' | 'PLAQUETTES';

const abo = (group: BloodGroup) => group.slice(0, -1);
const rhPositive = (group: BloodGroup) => group.endsWith('+');
const ANTIGENS: Record<string, string[]> = { O: [], A: ['A'], B: ['B'], AB: ['A', 'B'] };

/**
 * ABO/Rh compatibility of a bag for a recipient. Red cells and whole blood:
 * the donor's antigens must exist in the recipient, Rh+ never to Rh−. Plasma:
 * the reverse ABO rule (AB plasma is universal), Rh not considered. Platelets:
 * ABO-identical preferred, accepted here only when ABO plasma-compatible.
 */
export function isCompatible(product: ProductType, donor: BloodGroup, recipient: BloodGroup) {
  if (product === 'CGR' || product === 'SANG_TOTAL') {
    const fits = ANTIGENS[abo(donor)].every((antigen) => ANTIGENS[abo(recipient)].includes(antigen));
    const rhOk = !rhPositive(donor) || rhPositive(recipient);
    return product === 'SANG_TOTAL' ? abo(donor) === abo(recipient) && rhOk : fits && rhOk;
  }
  return ANTIGENS[abo(recipient)].every((antigen) => ANTIGENS[abo(donor)].includes(antigen));
}

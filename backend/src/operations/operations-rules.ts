/** Logistics rules (pure, tested): distances, transport fare, maintenance due dates, blood bag checks, inventory variances. */

/** Great-circle distance (km) between two GPS points. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Route length (km) of a GPS track, ignoring jumps that are physically impossible (> 200 km/h). */
export function trackKm(points: Array<{ lat: number; lng: number; at: Date }>) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const km = haversineKm(points[i - 1], points[i]);
    const hours = Math.max((points[i].at.getTime() - points[i - 1].at.getTime()) / 3_600_000, 1 / 3600);
    if (km / hours <= 200) total += km;
  }
  return Math.round(total * 10) / 10;
}

/** Transport fare: base fee + per km beyond the included distance + night/emergency surcharge. */
export function transportFare(tariff: { baseFee: number; perKm: number; includedKm: number; nightSurchargePct: number }, km: number, night: boolean) {
  const distance = Math.max(0, km - tariff.includedKm);
  const fare = tariff.baseFee + distance * tariff.perKm;
  return Math.round(fare * (1 + (night ? tariff.nightSurchargePct / 100 : 0)));
}

/** Next preventive maintenance date. */
export const nextMaintenance = (from: Date, intervalDays: number) => new Date(from.getTime() + intervalDays * 86_400_000);

/** A blood bag can be issued when available (or reserved for this patient), not expired, and of the declared product/group. */
export function bagIssuable(bag: { status: string; expiresAt: Date; reservedForPatientId: string | null; group: string; product: string }, request: { patientId: string; group: string; product: string }, now: Date) {
  if (bag.status === 'TRANSFUSED' || bag.status === 'DISCARDED') return 'Poche déjà utilisée ou détruite.';
  if (bag.status === 'RESERVED' && bag.reservedForPatientId !== request.patientId) return 'Poche réservée pour un autre patient.';
  if (bag.expiresAt.getTime() < now.getTime()) return 'Poche périmée.';
  if (bag.group !== request.group || bag.product !== request.product) return 'Le groupe ou le produit déclaré ne correspond pas à la poche en banque de sang.';
  return null;
}

/** Inventory variance lines with their value. */
export function variances(lines: Array<{ expected: number; counted: number; unitPrice: number | null }>) {
  return lines.map((line) => ({ ...line, variance: line.counted - line.expected, value: Math.round((line.counted - line.expected) * (line.unitPrice ?? 0) * 100) / 100 }));
}

/** Precise address of a place in the establishment (service, office, room). */
export type PlaceAddress = { building?: string | null; floor?: string | null; wing?: string | null; location?: string | null };

export const emptyAddress = (): Required<{ [K in keyof PlaceAddress]: string }> => ({ building: "", floor: "", wing: "", location: "" });

export const hasAddress = (address?: PlaceAddress | null) => Boolean(address?.building?.trim() && address?.floor?.trim());

/** "Bâtiment B · Niveau 1 · Aile ouest · Porte 12 — près de la caisse" */
export function formatAddress(address?: (PlaceAddress & { door?: string | null }) | null) {
  if (!address) return "";
  const floor = address.floor?.trim();
  const parts = [
    address.building?.trim() ? `Bâtiment ${address.building.trim()}` : null,
    floor ? (/^(rez|rdc|sous)/i.test(floor) ? floor : `Niveau ${floor}`) : null,
    address.wing?.trim() || null,
    address.door?.trim() ? `Porte ${address.door.trim()}` : null,
  ].filter(Boolean);
  const landmark = address.location?.trim();
  if (!parts.length) return landmark || "";
  return `${parts.join(" · ")}${landmark ? ` — ${landmark}` : ""}`;
}

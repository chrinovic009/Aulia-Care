/**
 * The services a unit offers, organised as in a real hospital: a unit
 * (Chirurgie générale) has services (Chirurgie viscérale et digestive,
 * Chirurgie orthopédique…), which have their own sub-services, down to the
 * act that is billed (Appendicectomie). Each item may carry a price; an item
 * without a price is a grouping or a service that is not billed on its own.
 * Pure logic: no database access.
 */
export type OfferingRow = {
  id: string;
  parentId: string | null;
  name: string;
  code: string | null;
  description: string | null;
  price: number | null;
  active: boolean;
  position: number;
};

export type OfferingNode = OfferingRow & {
  depth: number;
  path: string[];
  /** Active, every parent active, and a price: it can be put on an invoice. */
  billable: boolean;
  children: OfferingNode[];
};

/** Unit › service › sub-service › … : five levels below the unit are enough for any hospital. */
export const MAX_OFFERING_DEPTH = 5;
export const MAX_OFFERING_PRICE = 1_000_000_000;

const byOrder = (a: OfferingRow, b: OfferingRow) => a.position - b.position || a.name.localeCompare(b.name, 'fr');

/** Nested tree of a unit's items, in display order. Items whose parent is missing are ignored. */
export function buildOfferingTree(rows: OfferingRow[]): OfferingNode[] {
  const children = new Map<string | null, OfferingRow[]>();
  for (const row of rows) {
    const key = row.parentId ?? null;
    children.set(key, [...(children.get(key) ?? []), row]);
  }
  const seen = new Set<string>();
  const grow = (parentId: string | null, depth: number, path: string[], parentActive: boolean): OfferingNode[] =>
    (children.get(parentId) ?? []).slice().sort(byOrder).flatMap((row) => {
      if (seen.has(row.id)) return [];
      seen.add(row.id);
      const active = parentActive && row.active;
      const itemPath = [...path, row.name];
      return [{
        ...row,
        depth,
        path: itemPath,
        billable: active && row.price !== null && row.price > 0,
        children: grow(row.id, depth + 1, itemPath, active),
      }];
    });
  return grow(null, 1, [], true);
}

/** Every item of the tree, depth first. */
export function flattenOfferings(tree: OfferingNode[]): OfferingNode[] {
  return tree.flatMap((node) => [node, ...flattenOfferings(node.children)]);
}

/** Items that can be billed: active along the whole chain and priced. */
export function billableOfferings(rows: OfferingRow[]): OfferingNode[] {
  return flattenOfferings(buildOfferingTree(rows)).filter((node) => node.billable);
}

/** Depth an item would have under `parentId` (1 at the top of the unit). */
export function depthUnder(rows: OfferingRow[], parentId: string | null): number {
  let depth = 1;
  let current = parentId;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const visited = new Set<string>();
  while (current) {
    if (visited.has(current)) break;
    visited.add(current);
    depth += 1;
    current = byId.get(current)?.parentId ?? null;
  }
  return depth;
}

const text = (value: unknown, label: string, max: number) => {
  const cleaned = (value ?? '').toString().trim().replace(/\s+/g, ' ');
  if (cleaned.length > max) throw new RangeError(`${label} : ${max} caractères au plus.`);
  return cleaned;
};

/** A price: null for "sans tarif", otherwise a positive amount in CDF. */
export function normalizePrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Le tarif doit être un montant positif en CDF, ou laissé vide (sans tarif).');
  if (amount > MAX_OFFERING_PRICE) throw new RangeError('Tarif trop élevé.');
  return Math.round(amount * 100) / 100;
}

export type OfferingInput = { name?: unknown; code?: unknown; description?: unknown; price?: unknown };

/** Fields of a new item, validated. */
export function normalizeOffering(input: OfferingInput) {
  const name = text(input.name, 'Nom', 120);
  if (!name) throw new RangeError('Le nom du service est obligatoire.');
  return {
    name,
    code: text(input.code, 'Code', 30).toUpperCase() || null,
    description: text(input.description, 'Description', 500) || null,
    price: normalizePrice(input.price),
  };
}

/** Fields of an update: only what was sent. */
export function normalizeOfferingPatch(input: OfferingInput) {
  const patch: { name?: string; code?: string | null; description?: string | null; price?: number | null } = {};
  if (input.name !== undefined) {
    const name = text(input.name, 'Nom', 120);
    if (!name) throw new RangeError('Le nom du service est obligatoire.');
    patch.name = name;
  }
  if (input.code !== undefined) patch.code = text(input.code, 'Code', 30).toUpperCase() || null;
  if (input.description !== undefined) patch.description = text(input.description, 'Description', 500) || null;
  if (input.price !== undefined) patch.price = normalizePrice(input.price);
  return patch;
}

/** "Chirurgie viscérale et digestive › Appendicectomie" */
export const offeringLabel = (path: string[]) => path.join(' › ');

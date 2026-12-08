/** Minimal HL7 v2 support (pure, tested): ORU^R01 results from analysers, ORM^O01 orders for imaging modalities. */
export type Hl7Observation = { code: string; name: string; value: string; numeric: number | null; units: string | null; range: string | null; flag: string | null };
export type Hl7Order = { specimen: string; observations: Hl7Observation[] };

/** Parses an ORU^R01 message: one order per OBR (specimen id in OBR-3, else OBR-2), its OBX lines. */
export function parseOru(message: string): Hl7Order[] {
  const segments = message.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!segments[0]?.startsWith('MSH')) throw new Error('Message HL7 invalide : segment MSH attendu.');
  const field = segments[0][3] ?? '|';
  const component = segments[0][4] ?? '^';
  const orders: Hl7Order[] = [];
  for (const segment of segments) {
    const parts = segment.split(field);
    if (parts[0] === 'OBR') {
      const specimen = (parts[3] || parts[2] || '').split(component)[0].trim();
      orders.push({ specimen, observations: [] });
    } else if (parts[0] === 'OBX' && orders.length) {
      const [code, name] = (parts[3] ?? '').split(component);
      const value = (parts[5] ?? '').trim();
      const numeric = /^-?\d+([.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : null;
      orders[orders.length - 1].observations.push({ code: (code ?? '').trim(), name: (name ?? code ?? '').trim(), value, numeric, units: (parts[6] ?? '').split(component)[0].trim() || null, range: (parts[7] ?? '').trim() || null, flag: (parts[8] ?? '').trim() || null });
    }
  }
  return orders.filter((order) => order.specimen && order.observations.length);
}

const hl7Date = (date: Date) => date.toISOString().replace(/[-:T]/g, '').slice(0, 14);
const clean = (value: string | null | undefined) => String(value ?? '').replace(/[|^~\\&\r\n]/g, ' ').trim();

/** ORM^O01 for one imaging request (modality worklist feed). */
export function buildOrm(order: { accession: string; patientId: string; lastName: string; firstName: string; birthDate: Date; sex: string; modality: string; procedure: string; scheduledAt: Date; facility: string }, now = new Date()) {
  return [
    `MSH|^~\\&|AULIA|${clean(order.facility)}|RIS||${hl7Date(now)}||ORM^O01|${clean(order.accession)}|P|2.5`,
    `PID|1||${clean(order.patientId)}||${clean(order.lastName)}^${clean(order.firstName)}||${hl7Date(order.birthDate).slice(0, 8)}|${clean(order.sex)}`,
    `ORC|NW|${clean(order.accession)}`,
    `OBR|1|${clean(order.accession)}||${clean(order.procedure)}|||${hl7Date(order.scheduledAt)}|||||||||||||||||${clean(order.modality)}`,
  ].join('\r');
}

/** DICOM modality code of an imaging request. */
export const DICOM_MODALITY: Record<string, string> = { XRAY: 'DX', CT: 'CT', MRI: 'MR', ULTRASOUND: 'US', INTERVENTIONAL: 'XA', MAMMOGRAPHY: 'MG', OTHER: 'OT' };

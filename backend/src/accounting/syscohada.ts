/**
 * SYSCOHADA revised chart of accounts (OHADA, 2017), the accounts a health
 * establishment uses. Lines in the journal are written "<number>-<LABEL>";
 * the number decides the account, the label is free.
 */
export type ChartAccount = { number: string; label: string };

export const CHART: ChartAccount[] = [
  // Classe 1 — Ressources durables
  { number: '101', label: 'Capital social' }, { number: '106', label: 'Réserves' }, { number: '121', label: 'Report à nouveau créditeur' }, { number: '129', label: 'Report à nouveau débiteur' },
  { number: '131', label: 'Résultat net : bénéfice' }, { number: '139', label: 'Résultat net : perte' }, { number: '162', label: 'Emprunts auprès des établissements de crédit' },
  // Classe 2 — Actif immobilisé
  { number: '213', label: 'Logiciels et sites internet' }, { number: '231', label: 'Bâtiments' }, { number: '241', label: 'Matériel et outillage industriel et commercial' },
  { number: '2441', label: 'Matériel médical et de laboratoire' }, { number: '244', label: 'Matériel et mobilier de bureau' }, { number: '245', label: 'Matériel de transport (ambulances)' }, { number: '2443', label: 'Matériel informatique' },
  { number: '28', label: 'Amortissements des immobilisations' },
  // Classe 3 — Stocks
  { number: '31', label: 'Marchandises (médicaments et consommables)' }, { number: '32', label: 'Matières premières et fournitures liées' }, { number: '33', label: 'Autres approvisionnements' },
  // Classe 4 — Tiers
  { number: '401', label: 'Fournisseurs, dettes en compte' }, { number: '409', label: 'Fournisseurs débiteurs (avances versées)' },
  { number: '411', label: 'Clients (patients)' }, { number: '4111', label: 'Clients — organismes tiers payants (assurances, mutuelles)' }, { number: '416', label: 'Clients douteux ou litigieux' }, { number: '419', label: 'Clients créditeurs' }, { number: '4191', label: 'Clients, avances et acomptes reçus (cautions)' },
  { number: '421', label: 'Personnel, avances et acomptes' }, { number: '422', label: 'Personnel, rémunérations dues' }, { number: '431', label: 'Sécurité sociale (CNSS)' },
  { number: '441', label: 'État, impôt sur les bénéfices' }, { number: '443', label: 'État, TVA facturée' }, { number: '445', label: 'État, TVA récupérable' }, { number: '447', label: 'État, impôts retenus à la source (IPR)' }, { number: '4471', label: 'Retenues sur salaires à reverser' },
  { number: '471', label: 'Débiteurs et créditeurs divers' }, { number: '476', label: 'Charges constatées d’avance' }, { number: '477', label: 'Produits constatés d’avance' },
  // Classe 5 — Trésorerie
  { number: '521', label: 'Banques locales' }, { number: '5215', label: 'Monnaie électronique (mobile money)' }, { number: '571', label: 'Caisse' }, { number: '585', label: 'Virements de fonds' },
  // Classe 6 — Charges
  { number: '601', label: 'Achats de marchandises (médicaments)' }, { number: '602', label: 'Achats de matières premières' }, { number: '604', label: 'Achats stockés de matières et fournitures consommables' }, { number: '6031', label: 'Variation des stocks de marchandises' },
  { number: '605', label: 'Autres achats (eau, électricité, carburant)' }, { number: '612', label: 'Transports sur ventes' }, { number: '622', label: 'Locations et charges locatives' }, { number: '624', label: 'Entretien, réparations, maintenance' },
  { number: '625', label: 'Primes d’assurance' }, { number: '627', label: 'Publicité, publications, relations publiques' }, { number: '628', label: 'Frais de télécommunications' }, { number: '631', label: 'Frais bancaires' }, { number: '632', label: 'Rémunérations d’intermédiaires et de conseils' },
  { number: '638', label: 'Autres charges externes' }, { number: '641', label: 'Impôts et taxes directs' }, { number: '658', label: 'Charges diverses' },
  { number: '661', label: 'Rémunérations directes versées au personnel national' }, { number: '664', label: 'Charges sociales' }, { number: '681', label: 'Dotations aux amortissements d’exploitation' },
  // Classe 7 — Produits
  { number: '701', label: 'Ventes de marchandises (pharmacie)' }, { number: '706', label: 'Services vendus' }, { number: '7061', label: 'Consultations et admissions' }, { number: '7062', label: 'Actes et soins' },
  { number: '7063', label: 'Analyses de laboratoire' }, { number: '7064', label: 'Imagerie médicale' }, { number: '7065', label: 'Interventions chirurgicales' }, { number: '7066', label: 'Abonnements' }, { number: '7067', label: 'Hospitalisation et morgue' }, { number: '7068', label: 'Autres prestations' },
  { number: '707', label: 'Produits accessoires' }, { number: '71', label: 'Subventions d’exploitation' }, { number: '758', label: 'Produits divers' }, { number: '771', label: 'Intérêts de prêts' },
  // Classe 8 — Hors activités ordinaires
  { number: '81', label: 'Valeurs comptables des cessions d’immobilisations' }, { number: '82', label: 'Produits des cessions d’immobilisations' }, { number: '89', label: 'Impôts sur le résultat' },
];

export const CLASSES: Record<string, string> = {
  '1': 'Ressources durables', '2': 'Actif immobilisé', '3': 'Stocks', '4': 'Tiers', '5': 'Trésorerie', '6': 'Charges des activités ordinaires', '7': 'Produits des activités ordinaires', '8': 'Hors activités ordinaires', '9': 'Comptabilité analytique',
};

/** Account number of a journal line account ("571-CAISSE" → "571"). */
export function accountNumber(account: string) {
  return (/^\s*(\d{2,10})/.exec(account) ?? [])[1] ?? null;
}

/** An account is valid when its number is in the chart or a sub-account of a chart account. */
export function isValidAccount(account: string) {
  const number = accountNumber(account);
  if (!number) return false;
  return CHART.some((entry) => number === entry.number || (number.startsWith(entry.number) && number.length > entry.number.length));
}

/** Most specific chart label for an account number. */
export function accountLabel(number: string) {
  return [...CHART].filter((entry) => number.startsWith(entry.number)).sort((a, b) => b.number.length - a.number.length)[0]?.label ?? CLASSES[number[0]] ?? 'Compte';
}

/** Debit-nature classes: assets (2,3,5), charges (6); tiers (4) by sign. */
export const normalSide = (number: string): 'DEBIT' | 'CREDIT' => (['2', '3', '5', '6'].includes(number[0]) || number.startsWith('41') || number.startsWith('409') || number.startsWith('421') || number.startsWith('445') ? 'DEBIT' : 'CREDIT');

/** Revenue account of an invoice by its type. */
export const REVENUE_BY_INVOICE_TYPE: Record<string, string> = {
  ADMISSION_FEE: '7061-CONSULTATIONS', SERVICE: '7062-ACTES-SOINS', PHARMACY: '701-VENTES-PHARMACIE', LABORATORY: '7063-LABORATOIRE', RADIOLOGY: '7064-IMAGERIE',
  SURGERY: '7065-CHIRURGIE', SUBSCRIPTION_MONTHLY: '7066-ABONNEMENTS', OTHER: '7068-AUTRES-PRESTATIONS',
};

/** Treasury account of a payment method. */
export function treasuryAccount(method: string | null | undefined) {
  if (method === 'CASH' || !method) return '571-CAISSE';
  if (method === 'DEPOSIT') return '4191-AVANCES-RECUES';
  if (method === 'INSURANCE') return '4111-TIERS-PAYANTS';
  if (['MOBILE_MONEY', 'AIRTEL_MONEY', 'M_PESA'].includes(method)) return '5215-MOBILE-MONEY';
  return '521-BANQUE';
}

export type Line = { account: string; label: string; debit: number; credit: number };
/** Trial balance from lines: per account, totals and closing balance. */
export function trialBalance(lines: Array<{ account: string; debit: number; credit: number }>) {
  const map = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const number = accountNumber(line.account) ?? 'NON-CODÉ';
    const row = map.get(number) ?? { debit: 0, credit: 0 };
    row.debit += line.debit; row.credit += line.credit;
    map.set(number, row);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([number, row]) => {
    const balance = Math.round((row.debit - row.credit) * 100) / 100;
    return { number, label: number === 'NON-CODÉ' ? 'Compte non codé' : accountLabel(number), class: number[0], debit: round2(row.debit), credit: round2(row.credit), debitBalance: balance > 0 ? balance : 0, creditBalance: balance < 0 ? -balance : 0 };
  });
}

export const round2 = (value: number) => Math.round(value * 100) / 100;

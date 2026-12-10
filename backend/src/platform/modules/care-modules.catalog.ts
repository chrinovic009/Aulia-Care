/**
 * Aulia Care functional modules and size presets (pure, tested).
 *
 * An establishment only sees the modules it needs: a health post has no
 * blood bank, a reference hospital needs all of them. The essentials
 * (patients, reception, consultations, prescriptions, billing and cash desk,
 * appointments, staff, administration, messages, audit) are never optional.
 * The platform DEV chooses a size preset, then adjusts module by module.
 * Disabling a module hides it and refuses its API; it never deletes data.
 */
export type CareModule = {
  key: string;
  label: string;
  description: string;
  group: 'Soins' | 'Plateau technique' | 'Médicament' | 'Gestion' | 'Pilotage et qualité';
  /** Every listed module must be enabled too. */
  requires?: string[];
  /** At least one of these must be enabled. */
  requiresAny?: string[];
  /** API paths served only when the module is enabled (after the global "/api" prefix). */
  api: RegExp[];
  /** Care unit kinds that cannot be created without the module. */
  unitKinds?: string[];
  /**
   * Module whose data is also read by shared screens (consultation, patient
   * file, dashboards): when disabled, only its writes are refused, so those
   * screens keep working and simply show nothing for it.
   */
  sharedReads?: boolean;
};

export const CARE_MODULES: CareModule[] = [
  { sharedReads: true, key: 'HOSPITALISATION', group: 'Soins', label: 'Hospitalisation', description: 'Lits, séjours, visites, surveillance hospitalière, régimes, compte rendu de sortie.', api: [/^\/hospitalizations(\/|$)/, /^\/inpatient-care(\/|$)/, /^\/care-rounds(\/|$)/, /^\/indicators\/beds/], unitKinds: ['HOSPITALIZATION'] },
  { key: 'URGENCES', group: 'Soins', label: 'Urgences', description: 'Tri, salle d’urgence, orientation des patients prioritaires.', api: [], unitKinds: ['EMERGENCY'] },
  { sharedReads: true, key: 'MATERNITE', group: 'Soins', label: 'Maternité et CPN', description: 'Consultations prénatales, accouchements, nouveau-nés, néonatologie.', api: [/^\/antenatal(\/|$)/], unitKinds: ['MATERNITY', 'NEONATAL'] },
  { key: 'BLOC', group: 'Soins', label: 'Bloc opératoire et anesthésie', description: 'Programmation, check-list OMS, anesthésie, salle de réveil, comptage, stérilisation.', requires: ['HOSPITALISATION'], api: [/^\/surgery(\/|$)/], unitKinds: ['SURGERY'] },
  { key: 'DIALYSE', group: 'Soins', label: 'Dialyse', description: 'Séances, abords, générateurs, eau, sérologies.', api: [], unitKinds: ['DIALYSIS'] },
  { key: 'AMBULANCE', group: 'Soins', label: 'Ambulance et régulation', description: 'Missions, régulation, suivi GPS, facturation du transport.', api: [/^\/operations\/ambulance(\/|$)/], unitKinds: ['AMBULANCE'] },
  { key: 'MORGUE', group: 'Soins', label: 'Morgue', description: 'Réception des corps, frais de séjour, remise à la famille.', api: [/^\/morgue(\/|$)/] },
  { sharedReads: true, key: 'LABORATOIRE', group: 'Plateau technique', label: 'Laboratoire', description: 'Demandes, prélèvements, validations technique et biologique, contrôle qualité.', api: [/^\/laboratory(\/|$)/], unitKinds: ['LABORATORY'] },
  { key: 'MICROBIOLOGIE', group: 'Plateau technique', label: 'Microbiologie', description: 'Cultures, antibiogrammes, bactéries multirésistantes.', requires: ['LABORATOIRE'], api: [/^\/microbiology(\/|$)/] },
  { key: 'BANQUE_SANG', group: 'Plateau technique', label: 'Banque de sang', description: 'Stock de poches, réservations, destructions.', requires: ['LABORATOIRE'], api: [/^\/operations\/blood-bank(\/|$)/] },
  { sharedReads: true, key: 'IMAGERIE', group: 'Plateau technique', label: 'Imagerie', description: 'Radiologie, échographie, scanner, comptes rendus, PACS.', api: [/^\/imaging(\/|$)/], unitKinds: ['IMAGING'] },
  { key: 'INTEROP', group: 'Plateau technique', label: 'Interopérabilité des équipements', description: 'Liste de travail des modalités, import HL7 des automates.', requiresAny: ['LABORATOIRE', 'IMAGERIE'], api: [/^\/interop(\/|$)/] },
  { sharedReads: true, key: 'PHARMACIE', group: 'Médicament', label: 'Pharmacie', description: 'Stock, délivrance, circuit du médicament, inventaire.', api: [/^\/pharmacy(\/|$)/, /^\/pharmacy-flows(\/|$)/, /^\/operations\/inventories(\/|$)/], unitKinds: ['PHARMACY'] },
  { key: 'REGISTRES', group: 'Médicament', label: 'Stupéfiants et transfusions', description: 'Registre des stupéfiants, traçabilité transfusionnelle.', api: [/^\/registers(\/|$)/] },
  { key: 'CAISSE_AVANCEE', group: 'Gestion', label: 'Caisse avancée', description: 'Sessions de caisse, dollars au taux du jour, cautions, créances.', api: [/^\/cash(\/|$)/] },
  { key: 'TIERS_PAYANT', group: 'Gestion', label: 'Tiers payant', description: 'Assurances et mutuelles : demandes, bordereaux, règlements.', api: [/^\/insurance-claims(\/|$)/] },
  { key: 'COMPTABILITE', group: 'Gestion', label: 'Comptabilité SYSCOHADA', description: 'Écritures, grand livre, balance, résultat.', api: [/^\/accounting(\/|$)/] },
  { key: 'FACTURE_NORMALISEE', group: 'Gestion', label: 'Facture normalisée (DGI)', description: 'Factures conformes au dispositif fiscal.', api: [/^\/fiscal(\/|$)/] },
  { sharedReads: true, key: 'RH', group: 'Gestion', label: 'Ressources humaines et paie', description: 'Contrats, présences, congés, paie.', api: [/^\/hr(\/|$)/] },
  { key: 'ACCUEIL_AVANCE', group: 'Gestion', label: 'Accueil avancé', description: 'Tickets d’appel et écran, bracelets, accompagnants.', api: [/^\/reception-desk(\/|$)/] },
  { key: 'LOGISTIQUE', group: 'Gestion', label: 'Logistique et maintenance', description: 'Matériel, maintenance biomédicale, pannes.', api: [/^\/operations\/(equipment|tickets)(\/|$)/] },
  { key: 'MESSAGERIE_SMS', group: 'Gestion', label: 'Rappels SMS / WhatsApp', description: 'Rappels de rendez-vous aux patients.', api: [/^\/messaging(\/|$)/] },
  { key: 'PILOTAGE', group: 'Pilotage et qualité', label: 'Pilotage de la direction', description: 'Indicateurs d’occupation, DMS, mortalité, recettes.', requires: ['HOSPITALISATION'], api: [/^\/indicators\/?$/] },
  { key: 'SNIS', group: 'Pilotage et qualité', label: 'Rapport SNIS / DHIS2', description: 'Rapport mensuel national.', api: [/^\/snis(\/|$)/] },
  { key: 'QUALITE', group: 'Pilotage et qualité', label: 'Qualité et sécurité des soins', description: 'Échelles, hygiène, déchets, événements indésirables, plaintes, satisfaction.', api: [/^\/quality(\/|$)/, /^\/patient-safety(\/|$)/] },
  { key: 'DOCUMENTS', group: 'Pilotage et qualité', label: 'Documents médicaux signés', description: 'Certificats, arrêts, lettres, comptes rendus, consentements.', api: [/^\/medical-documents(\/|$)/] },
];

export const MODULE_KEYS = CARE_MODULES.map((module) => module.key);
const byKey = new Map(CARE_MODULES.map((module) => [module.key, module]));

export const SIZE_PRESETS: Record<string, { label: string; description: string; modules: string[] }> = {
  POSTE_SANTE: { label: 'Poste ou centre de santé', description: 'Consultations, CPN, petit laboratoire, dépôt pharmaceutique.', modules: ['MATERNITE', 'LABORATOIRE', 'PHARMACIE', 'SNIS', 'DOCUMENTS'] },
  PETITE_CLINIQUE: { label: 'Petite clinique', description: 'Quelques lits, urgences, laboratoire, pharmacie, caisse en deux devises.', modules: ['HOSPITALISATION', 'URGENCES', 'MATERNITE', 'LABORATOIRE', 'PHARMACIE', 'CAISSE_AVANCEE', 'SNIS', 'DOCUMENTS', 'RH'] },
  CLINIQUE: { label: 'Clinique / polyclinique', description: 'Bloc, imagerie, assurances, pilotage et qualité.', modules: ['HOSPITALISATION', 'URGENCES', 'MATERNITE', 'BLOC', 'LABORATOIRE', 'IMAGERIE', 'PHARMACIE', 'REGISTRES', 'CAISSE_AVANCEE', 'TIERS_PAYANT', 'RH', 'ACCUEIL_AVANCE', 'MESSAGERIE_SMS', 'PILOTAGE', 'SNIS', 'QUALITE', 'DOCUMENTS'] },
  HOPITAL_GENERAL: { label: 'Hôpital général', description: 'Tous les services courants, comptabilité, logistique, morgue, ambulance.', modules: ['HOSPITALISATION', 'URGENCES', 'MATERNITE', 'BLOC', 'AMBULANCE', 'MORGUE', 'LABORATOIRE', 'MICROBIOLOGIE', 'BANQUE_SANG', 'IMAGERIE', 'PHARMACIE', 'REGISTRES', 'CAISSE_AVANCEE', 'TIERS_PAYANT', 'COMPTABILITE', 'FACTURE_NORMALISEE', 'RH', 'ACCUEIL_AVANCE', 'LOGISTIQUE', 'MESSAGERIE_SMS', 'PILOTAGE', 'SNIS', 'QUALITE', 'DOCUMENTS'] },
  HOPITAL_REFERENCE: { label: 'Hôpital de référence', description: 'Tous les modules, dialyse et interopérabilité comprises.', modules: [...MODULE_KEYS] },
};

/** Validates a selection: known keys, dependencies satisfied. Returns the sorted unique list. */
export function validateModules(modules: unknown): string[] {
  if (!Array.isArray(modules)) throw new Error('Liste de modules attendue.');
  const selected = [...new Set(modules.map(String))];
  const unknown = selected.filter((key) => !byKey.has(key));
  if (unknown.length) throw new Error(`Modules inconnus : ${unknown.join(', ')}.`);
  for (const key of selected) {
    const module = byKey.get(key)!;
    const missing = (module.requires ?? []).filter((dependency) => !selected.includes(dependency));
    if (missing.length) throw new Error(`${module.label} nécessite : ${missing.map((m) => byKey.get(m)?.label ?? m).join(', ')}.`);
    if (module.requiresAny?.length && !module.requiresAny.some((dependency) => selected.includes(dependency))) {
      throw new Error(`${module.label} nécessite au moins : ${module.requiresAny.map((m) => byKey.get(m)?.label ?? m).join(' ou ')}.`);
    }
  }
  return selected.sort((a, b) => MODULE_KEYS.indexOf(a) - MODULE_KEYS.indexOf(b));
}

/** The module an API path belongs to, or null for the essentials. */
export function moduleForApiPath(path: string): string | null {
  const normalized = path.split('?')[0].replace(/^\/api(?=\/)/, '').replace(/\/+$/, '') || '/';
  for (const module of CARE_MODULES) if (module.api.some((pattern) => pattern.test(normalized))) return module.key;
  return null;
}

/** The module that must be enabled for this request, or null (essential, or a shared read). */
export function moduleRequiredFor(path: string, method: string): string | null {
  const key = moduleForApiPath(path);
  if (!key) return null;
  const read = ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  return read && byKey.get(key)?.sharedReads ? null : key;
}

/** The module needed to create a care unit of this kind, or null. */
export function moduleForUnitKind(kind: string): string | null {
  return CARE_MODULES.find((module) => module.unitKinds?.includes(kind))?.key ?? null;
}

export const moduleLabel = (key: string) => byKey.get(key)?.label ?? key;

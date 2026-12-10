/** Screens of each optional module (the server holds the same list for its API). */
const SCREENS: Array<[string, string[]]> = [
  ["HOSPITALISATION", ["/reception/hospitalisations", "/nurse/hospitalized", "/doctor/hospitalizations", "/pilotage", "/alerte-precoce"]],
  ["MATERNITE", ["/reception/cpn", "/sage-femme"]],
  ["BLOC", ["/chirurgie", "/anesthesie", "/doctor/surgery"]],
  ["AMBULANCE", ["/ambulance", "/regulation"]],
  ["MORGUE", ["/morgue"]],
  ["MICROBIOLOGIE", ["/microbiologie"]],
  ["BANQUE_SANG", ["/banque-de-sang"]],
  ["LABORATOIRE", ["/laboratoire"]],
  ["IMAGERIE", ["/radiologie"]],
  ["INTEROP", ["/interoperabilite"]],
  ["PHARMACIE", ["/pharmacie"]],
  ["REGISTRES", ["/registres"]],
  ["CAISSE_AVANCEE", ["/caissier/caisse", "/finance/caisse"]],
  ["TIERS_PAYANT", ["/finance/tiers-payant"]],
  ["COMPTABILITE", ["/finance/comptabilite"]],
  ["FACTURE_NORMALISEE", ["/finance/facture-normalisee"]],
  ["RH", ["/finance/rh", "/administration/rh", "/admin/rh", "/mon-espace-rh"]],
  ["ACCUEIL_AVANCE", ["/accueil-guichet", "/ecran-appel"]],
  ["LOGISTIQUE", ["/logistique"]],
  ["MESSAGERIE_SMS", ["/administration/messagerie"]],
  ["SNIS", ["/direction/snis"]],
  ["QUALITE", ["/qualite", "/securite-patient"]],
  ["DOCUMENTS", ["/documents-medicaux"]],
];

/** Module of a screen path, or null for the essentials. The longest matching prefix wins. */
export function moduleForPath(path: string): string | null {
  let best: { key: string; length: number } | null = null;
  for (const [key, prefixes] of SCREENS) for (const prefix of prefixes) {
    if ((path === prefix || path.startsWith(`${prefix}/`)) && (!best || prefix.length > best.length)) best = { key, length: prefix.length };
  }
  return best?.key ?? null;
}

/** Module of a care unit kind (units of a disabled module are hidden). */
export const UNIT_KIND_MODULE: Record<string, string> = {
  HOSPITALIZATION: "HOSPITALISATION", EMERGENCY: "URGENCES", MATERNITY: "MATERNITE", NEONATAL: "MATERNITE", SURGERY: "BLOC",
  DIALYSIS: "DIALYSE", AMBULANCE: "AMBULANCE", LABORATORY: "LABORATOIRE", IMAGING: "IMAGERIE", PHARMACY: "PHARMACIE",
};

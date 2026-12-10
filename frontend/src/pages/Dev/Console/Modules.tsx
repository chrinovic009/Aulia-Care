import { tr, tx } from "../../../i18n";
import ModulesEtablissement from "../ModulesEtablissement";
import { Panel, Table, useConsole } from "./shared";

type Clinic = { id: string; name: string; layerConfiguration: { enabledLayers: string[] } | null };
const PRODUCTS = [
  { key: "CORE", name: "Aulia Care Core", status: "Disponible", detail: "Socle hospitalier : admissions, dossier, soins, pharmacie, laboratoire, imagerie, facturation. Dimensionné module par module ci-dessous." },
  { key: "DIAGNOSTIC", name: "Diagnostic Agent", status: "Disponible", detail: "Assistance clinique, transcription, suggestions à vérifier par le soignant." },
  { key: "CONNECTED", name: "Connected Care", status: "Disponible", detail: "Objets connectés, suivi à distance, téléconsultation." },
  { key: "ANIMA", name: "ANIMA", status: "Plateforme", detail: "Analyse stratégique du parc (métadonnées et agrégats) — onglet ANIMA. Capacités par établissement à venir." },
  { key: "FUTURE", name: "Modules futurs", status: "Feuille de route", detail: "S’ajoutent au catalogue sans toucher aux établissements existants." },
];

/** Onglet 8 — catalogue produit et modules activés par établissement (fonctionnement inchangé). */
export default function Modules() {
  const { data } = useConsole<Clinic[]>("/platform/provisioning/clinics");
  const using = (key: string) => (data ?? []).filter((clinic) => clinic.layerConfiguration?.enabledLayers.includes(key)).length;
  return (
    <div className="space-y-6">
      <Panel title="Catalogue Aulia Care">
        <Table head={["Produit", "Statut", "Établissements", "Description"]} rows={PRODUCTS.map((product) => [product.name, tx(product.status), ["CORE", "DIAGNOSTIC", "CONNECTED"].includes(product.key) ? tr("{0} / {1}", using(product.key), data?.length ?? 0) : "—", tx(product.detail)])} />
        <p className="mt-3 text-xs text-gray-500">{tx("Les fonctionnalités données par chaque licence se définissent dans l’onglet Abonnements et licences ; les couches s’activent dans l’onglet Établissements.")}</p>
      </Panel>
      <ModulesEtablissement />
    </div>
  );
}

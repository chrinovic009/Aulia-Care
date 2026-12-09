import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, RefreshCw, Search, Utensils } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { appLocale, tr, tx, txn } from "../../i18n";

type Kind = { kind: string; label: string; roles: string[]; patient: boolean };
type RecordRow = { id: string; kind: string; data: Record<string, unknown>; score: number | null; level: string | null; alert: boolean; message: string | null; note: string | null; recordedAt: string; acknowledgedAt: string | null; patient?: { firstName: string; lastName: string } | null };
type Summary = { kinds: Array<{ kind: string; label: string; total: number; alerts: number; open: number }>; wasteByCategory: Record<string, number> };
type Diet = { patientId: string; patient: { firstName: string; lastName: string }; service: string | null; room: string | null; bed: string | null; diet: { data: { regime?: string; texture?: string; consignes?: string } } | null; allergies: string[] };
type Field = { key: string; label: string; type: "number" | "text" | "bool" | "select" | "list" | "items"; options?: Array<[string, string]> };

const opts = (...values: Array<[string, string]>) => values;
const posneg = opts(["NEG", "Négatif"], ["POS", "Positif"]);
const FORMS: Record<string, Field[]> = {
  BRADEN: [
    { key: "perception", label: "Perception sensorielle (1-4)", type: "select", options: opts(["1", "1 — Complètement limitée"], ["2", "2 — Très limitée"], ["3", "3 — Légèrement limitée"], ["4", "4 — Aucune atteinte"]) },
    { key: "humidite", label: "Humidité (1-4)", type: "select", options: opts(["1", "1 — Constamment humide"], ["2", "2 — Très humide"], ["3", "3 — Parfois humide"], ["4", "4 — Rarement humide"]) },
    { key: "activite", label: "Activité (1-4)", type: "select", options: opts(["1", "1 — Alité"], ["2", "2 — Au fauteuil"], ["3", "3 — Marche parfois"], ["4", "4 — Marche souvent"]) },
    { key: "mobilite", label: "Mobilité (1-4)", type: "select", options: opts(["1", "1 — Immobile"], ["2", "2 — Très limitée"], ["3", "3 — Légèrement limitée"], ["4", "4 — Aucune limitation"]) },
    { key: "nutrition", label: "Nutrition (1-4)", type: "select", options: opts(["1", "1 — Très pauvre"], ["2", "2 — Probablement insuffisante"], ["3", "3 — Correcte"], ["4", "4 — Excellente"]) },
    { key: "friction", label: "Friction / cisaillement (1-3)", type: "select", options: opts(["1", "1 — Problème"], ["2", "2 — Problème potentiel"], ["3", "3 — Pas de problème"]) },
  ],
  MORSE: [
    { key: "antecedentChute", label: "Chute dans les 3 derniers mois", type: "bool" }, { key: "diagnosticSecondaire", label: "Diagnostic secondaire", type: "bool" },
    { key: "aideMarche", label: "Aide à la marche", type: "select", options: opts(["0", "Aucune / alité / aide d’un soignant"], ["1", "Béquilles, canne, déambulateur"], ["2", "S’appuie sur le mobilier"]) },
    { key: "perfusion", label: "Perfusion / cathéter", type: "bool" },
    { key: "demarche", label: "Démarche", type: "select", options: opts(["0", "Normale / alité"], ["1", "Faible"], ["2", "Altérée"]) },
    { key: "etatMental", label: "Surestime ses capacités / oublie ses limites", type: "bool" },
  ],
  DOULEUR: [
    { key: "echelle", label: "Échelle", type: "select", options: opts(["EVA", "EVA / EN (0-10, adulte)"], ["FLACC", "FLACC (enfant, non communicant)"]) },
    { key: "valeur", label: "EVA / EN (0-10)", type: "number" }, { key: "visage", label: "FLACC — visage (0-2)", type: "number" }, { key: "jambes", label: "FLACC — jambes (0-2)", type: "number" },
    { key: "activite", label: "FLACC — activité (0-2)", type: "number" }, { key: "cris", label: "FLACC — cris (0-2)", type: "number" }, { key: "consolabilite", label: "FLACC — consolabilité (0-2)", type: "number" },
  ],
  LAB_QC: [
    { key: "analyte", label: "Analyte", type: "text" }, { key: "niveau", label: "Niveau", type: "select", options: opts(["N1", "Niveau 1"], ["N2", "Niveau 2"], ["N3", "Niveau 3"]) },
    { key: "valeur", label: "Valeur mesurée", type: "number" }, { key: "moyenne", label: "Moyenne cible", type: "number" }, { key: "ecartType", label: "Écart-type cible", type: "number" },
    { key: "lot", label: "Lot du contrôle", type: "text" }, { key: "automate", label: "Automate", type: "text" },
  ],
  SURGICAL_COUNT: [
    { key: "temps", label: "Temps du comptage", type: "select", options: opts(["AVANT_INCISION", "Avant incision"], ["AVANT_FERMETURE", "Avant fermeture"], ["FIN", "Fin d’intervention"]) },
    { key: "items", label: "Comptage", type: "items" }, { key: "secondCompteur", label: "Second compteur (nom)", type: "text" },
    { key: "sets", label: "Sets / boîtes utilisés (séparés par des virgules)", type: "list" }, { key: "cycleSterilisation", label: "N° de cycle de stérilisation", type: "text" },
  ],
  STERILIZATION: [
    { key: "autoclave", label: "Autoclave", type: "text" }, { key: "numeroCycle", label: "N° de cycle", type: "text" }, { key: "sets", label: "Sets / boîtes (séparés par des virgules)", type: "list" },
    { key: "temperature", label: "Température (°C)", type: "number" }, { key: "dureeMinutes", label: "Durée du plateau (min)", type: "number" },
    { key: "indicateurChimique", label: "Indicateur chimique viré", type: "bool" }, { key: "bowieDick", label: "Test de Bowie-Dick conforme", type: "bool" }, { key: "peremption", label: "Date de péremption", type: "text" },
  ],
  INFECTION_NOSOCOMIALE: [
    { key: "site", label: "Site", type: "select", options: opts(["SITE_OPERATOIRE", "Site opératoire"], ["URINAIRE", "Urinaire"], ["PNEUMOPATHIE", "Pneumopathie"], ["BACTERIEMIE", "Bactériémie"], ["CATHETER", "Cathéter"], ["AUTRE", "Autre"]) },
    { key: "germe", label: "Germe", type: "text" }, { key: "dateDebut", label: "Date de début", type: "text" }, { key: "apres48h", label: "Apparue plus de 48 h après l’admission", type: "bool" },
    { key: "dispositif", label: "Dispositif en cause", type: "text" }, { key: "service", label: "Service", type: "text" },
  ],
  DECHETS: [
    { key: "categorie", label: "Catégorie", type: "select", options: opts(["INFECTIEUX", "Infectieux"], ["PIQUANTS_COUPANTS", "Piquants / coupants"], ["ANATOMIQUE", "Anatomiques"], ["PHARMACEUTIQUE", "Pharmaceutiques"], ["CHIMIQUE", "Chimiques"], ["ORDINAIRE", "Ordinaires"]) },
    { key: "poidsKg", label: "Poids (kg)", type: "number" },
    { key: "filiere", label: "Filière", type: "select", options: opts(["INCINERATION", "Incinération"], ["AUTOCLAVE_BROYAGE", "Autoclave-broyage"], ["ENFOUISSEMENT", "Enfouissement contrôlé"], ["PRESTATAIRE", "Prestataire agréé"], ["DECHARGE_MUNICIPALE", "Décharge municipale"]) },
    { key: "service", label: "Service producteur", type: "text" }, { key: "bordereau", label: "N° de bordereau", type: "text" },
  ],
  DIALYSE_SEROLOGIE: [{ key: "agHBs", label: "Ag HBs", type: "select", options: posneg }, { key: "vhc", label: "Anticorps VHC", type: "select", options: posneg }, { key: "vih", label: "VIH", type: "select", options: posneg }, { key: "antiHBs", label: "Anti-HBs (UI/L)", type: "number" }],
  DIALYSE_EAU: [{ key: "chloreTotalMgL", label: "Chlore total (mg/L)", type: "number" }, { key: "bacteriesUfcMl", label: "Bactéries (UFC/mL)", type: "number" }, { key: "endotoxinesUiMl", label: "Endotoxines (UI/mL)", type: "number" }, { key: "conductiviteUsCm", label: "Conductivité (µS/cm)", type: "number" }, { key: "pointPrelevement", label: "Point de prélèvement", type: "text" }],
  VACCINATION_VHB: [{ key: "dose", label: "Dose (1-4)", type: "number" }, { key: "lot", label: "Lot", type: "text" }, { key: "antiHBs", label: "Anti-HBs de contrôle (UI/L)", type: "number" }],
  DOSE_IMAGERIE: [
    { key: "modalite", label: "Modalité", type: "select", options: opts(["SCANNER", "Scanner"], ["RADIOGRAPHIE", "Radiographie"], ["MAMMOGRAPHIE", "Mammographie"], ["FLUOROSCOPIE", "Fluoroscopie"]) },
    { key: "region", label: "Région (CRANE, THORAX, ABDOMEN_PELVIS, RACHIS_LOMBAIRE…)", type: "text" }, { key: "examen", label: "Examen", type: "text" },
    { key: "dlp", label: "PDL / DLP (mGy·cm)", type: "number" }, { key: "ctdi", label: "IDSV / CTDIvol (mGy)", type: "number" }, { key: "pds", label: "PDS / DAP (Gy·cm²)", type: "number" }, { key: "grossesse", label: "Patiente enceinte", type: "bool" },
  ],
  REGIME: [
    { key: "regime", label: "Régime", type: "select", options: opts(["NORMAL", "Normal"], ["DIABETIQUE", "Diabétique"], ["SANS_SEL", "Sans sel"], ["HYPOPROTIDIQUE", "Hypoprotidique"], ["HYPERPROTIDIQUE", "Hyperprotidique"], ["LIQUIDE", "Liquide"], ["MIXE", "Mixé"], ["A_JEUN", "À jeun"], ["ENTERAL", "Nutrition entérale"], ["SANS_RESIDU", "Sans résidu"]) },
    { key: "texture", label: "Texture", type: "text" }, { key: "consignes", label: "Consignes", type: "text" },
  ],
};
const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";

/** Qualité et sécurité des soins : échelles, CQ labo, bloc, stérilisation, hygiène, déchets, dialyse, dose, régimes. */
export default function Qualite() {
  const { currentUser } = useAuth();
  const role = currentUser?.primaryRole ?? "";
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [kind, setKind] = useState("");
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [items, setItems] = useState([{ nom: "Compresses", avant: "", ajoutes: "", apres: "" }, { nom: "Aiguilles", avant: "", ajoutes: "", apres: "" }, { nom: "Instruments", avant: "", ajoutes: "", apres: "" }]);
  const [patient, setPatient] = useState<{ id: string; firstName: string; lastName: string } | null>(null);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [diets, setDiets] = useState<Diet[] | null>(null);
  const [trace, setTrace] = useState<{ set: string; cycles: RecordRow[]; uses: RecordRow[] } | null>(null);
  const [traceSet, setTraceSet] = useState("");
  const [result, setResult] = useState<RecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [k, r, s] = await Promise.all([apiFetch<Kind[]>("/quality/kinds"), apiFetch<RecordRow[]>(`/quality/records${kind ? `?kind=${kind}` : "?alerts=open"}`), apiFetch<Summary>("/quality/summary")]);
      setKinds(k); setRecords(r); setSummary(s); setError(null);
      if (!kind) { const first = k.find((row) => row.roles.includes(role)); if (first) setKind(first.kind); }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [kind, role]);
  useEffect(() => { void load(); }, [load]);
  const current = kinds.find((row) => row.kind === kind);
  const mine = useMemo(() => kinds.filter((row) => row.roles.includes(role) || ["MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"].includes(role)), [kinds, role]);
  const submit = async () => {
    const data: Record<string, unknown> = {};
    for (const field of FORMS[kind] ?? []) {
      const value = values[field.key];
      if (field.type === "items") data.items = items.filter((row) => row.nom && row.avant !== "").map((row) => ({ nom: row.nom, avant: Number(row.avant), ajoutes: Number(row.ajoutes || 0), apres: Number(row.apres) }));
      else if (field.type === "list") data[field.key] = String(value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      else if (field.type === "bool") data[field.key] = Boolean(value);
      else if (value !== undefined && value !== "") data[field.key] = field.type === "number" || (field.type === "select" && /^\d+$/.test(String(value))) ? Number(value) : value;
    }
    try {
      const row = await apiFetch<RecordRow>("/quality/records", { method: "POST", body: JSON.stringify({ kind, patientId: patient?.id, data }) });
      setResult(row); setValues({}); await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Enregistrement impossible."); }
  };
  const acknowledge = async (row: RecordRow) => {
    const note = window.prompt(tx("Mesure prise :"));
    if (!note) return;
    try { await apiFetch(`/quality/records/${row.id}/acknowledge`, { method: "POST", body: JSON.stringify({ note }) }); await load(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); }
  };

  return (
    <AdminPageShell title={tx("Qualité et sécurité des soins")} subtitle={tx("Échelles de Braden, Morse et douleur, contrôle qualité du laboratoire (Westgard), comptage au bloc, stérilisation, infections associées aux soins, déchets, dialyse, dose en imagerie et régimes — scores calculés par le serveur.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Qualité et sécurité des soins")} description={tx("Enregistrements qualité et alertes")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={<AlertTriangle size={18} />} tone="red" label={tx("Alertes ouvertes")} value={summary.kinds.reduce((s, row) => s + row.open, 0)} />
          <StatCard icon={<ClipboardCheck size={18} />} label={tx("Enregistrements (30 j)")} value={summary.kinds.reduce((s, row) => s + row.total, 0)} />
          <StatCard icon={<AlertTriangle size={18} />} tone="amber" label={tx("Infections associées aux soins (30 j)")} value={summary.kinds.find((row) => row.kind === "INFECTION_NOSOCOMIALE")?.total ?? 0} />
          <StatCard icon={<CheckCircle2 size={18} />} tone="blue" label={tx("Déchets pesés (kg, 30 j)")} value={Object.values(summary.wasteByCategory).reduce((s, v) => s + v, 0).toLocaleString(appLocale())} />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tx("Nouvel enregistrement")}>
          <select className={input} value={kind} onChange={(e) => { setKind(e.target.value); setValues({}); setResult(null); }}>{mine.map((row) => <option key={row.kind} value={row.kind}>{txn(row.label)}</option>)}</select>
          {current?.patient && <div className="mt-2">{patient ? <p className="text-sm">{tx("Patient :")} <b>{txn(patient.lastName)} {txn(patient.firstName)}</b> <button className="underline" onClick={() => setPatient(null)}>{tx("changer")}</button></p> : <PatientSearch onPick={(p) => setPatient(p)} />}</div>}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {(FORMS[kind] ?? []).map((field) => field.type === "items" ? (
              <div key={field.key} className="sm:col-span-2">
                <p className="text-sm font-semibold">{txn(field.label)}</p>
                {items.map((row, index) => (
                  <div key={index} className="mt-1 grid grid-cols-4 gap-1">
                    {(["nom", "avant", "ajoutes", "apres"] as const).map((key) => <input key={key} className={input} placeholder={txn({ nom: "Élément", avant: "Avant", ajoutes: "Ajoutés", apres: "Fin" }[key])} value={row[key]} onChange={(e) => setItems(items.map((r, i) => (i === index ? { ...r, [key]: e.target.value } : r)))} />)}
                  </div>
                ))}
              </div>
            ) : field.type === "bool" ? (
              <label key={field.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(values[field.key])} onChange={(e) => setValues({ ...values, [field.key]: e.target.checked })} /> {txn(field.label)}</label>
            ) : field.type === "select" ? (
              <label key={field.key} className="text-sm">{txn(field.label)}<select className={input} value={String(values[field.key] ?? "")} onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}><option value="">—</option>{field.options?.map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}</select></label>
            ) : (
              <label key={field.key} className="text-sm">{txn(field.label)}<input className={input} type={field.type === "number" ? "number" : "text"} step="any" value={String(values[field.key] ?? "")} onChange={(e) => setValues({ ...values, [field.key]: e.target.value })} /></label>
            ))}
          </div>
          <button className={`${btn} mt-3`} onClick={() => void submit()}>{tx("Enregistrer")}</button>
          {result && <p className={`mt-3 rounded-lg p-3 text-sm ${result.alert ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{result.score !== null ? tr("Score {0} · ", result.score) : ""}{txn(result.level) ?? ""}{result.message ? ` — ${result.message}` : ""}</p>}
        </Panel>
        <div className="space-y-4">
          <Panel title={tx("Traçabilité d’un set stérilisé")}>
            <div className="flex gap-2"><input className={input} placeholder={tx("Nom du set (ex. Boîte césarienne 1)")} value={traceSet} onChange={(e) => setTraceSet(e.target.value)} /><button className={ghost} onClick={() => void apiFetch<{ set: string; cycles: RecordRow[]; uses: RecordRow[] }>(`/quality/sterilization/trace?set=${encodeURIComponent(traceSet)}`).then(setTrace).catch((e) => setError(e instanceof Error ? e.message : "Recherche impossible."))}><Search size={16} /></button></div>
            {trace && <div className="mt-2 text-sm"><p className="font-semibold">{tx("Cycles")}</p>{trace.cycles.map((c) => <p key={c.id}>{txn(new Date(c.recordedAt).toLocaleString(appLocale()))} {tx("· cycle")} {txn(String(c.data.numeroCycle))} ({txn(String(c.data.autoclave))}) · {txn(c.level)}</p>)}<p className="mt-2 font-semibold">{tx("Utilisations au bloc")}</p>{trace.uses.map((u) => <p key={u.id}>{txn(new Date(u.recordedAt).toLocaleString(appLocale()))} · {u.patient ? `${u.patient.lastName} ${u.patient.firstName}` : "—"} · {txn(u.level)}</p>)}</div>}
          </Panel>
          <Panel title={tx("Régimes des patients hospitalisés (cuisine)")}>
            <button className={ghost} onClick={() => void apiFetch<Diet[]>("/quality/diets").then(setDiets).catch((e) => setError(e instanceof Error ? e.message : "Liste indisponible."))}><Utensils size={16} /> {tx("Afficher la liste des repas")}</button>
            {diets && <table className="mt-2 w-full text-sm"><tbody>{diets.map((row) => <tr key={row.patientId} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1">{txn(row.service)} · {txn(row.room) ?? ""} {txn(row.bed) ?? ""}</td><td>{txn(row.patient.lastName)} {txn(row.patient.firstName)}</td><td className="font-semibold">{txn(row.diet?.data.regime) ?? tx("NORMAL (non prescrit)")}</td><td className="text-red-700">{txn(row.allergies.join(", "))}</td></tr>)}</tbody></table>}
          </Panel>
        </div>
      </div>
      <Panel title={kind ? tr("Historique — {0}", current?.label ?? kind) : tx("Alertes ouvertes")}>
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>{tx("Date")}</th><th>{tx("Patient")}</th><th>{tx("Score")}</th><th>{tx("Niveau")}</th><th>{tx("Message")}</th><th /></tr></thead>
          <tbody>{records.map((row) => (
            <tr key={row.id} className={`border-t border-slate-100 dark:border-slate-800 ${row.alert && !row.acknowledgedAt ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}>
              <td className="py-1">{txn(new Date(row.recordedAt).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }))}</td><td>{row.patient ? `${row.patient.lastName} ${row.patient.firstName}` : "—"}</td><td>{txn(row.score) ?? ""}</td><td>{txn(row.level)}</td><td>{txn(row.message)}{row.note ? <span className="block text-xs text-slate-500">{txn(row.note)}</span> : null}</td>
              <td>{row.alert && !row.acknowledgedAt && <button className={ghost} onClick={() => void acknowledge(row)}>{tx("Prendre en charge")}</button>}</td>
            </tr>
          ))}</tbody></table>
      </Panel>
    </AdminPageShell>
  );
}

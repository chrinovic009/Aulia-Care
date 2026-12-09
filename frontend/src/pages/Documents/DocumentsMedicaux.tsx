import { useCallback, useEffect, useRef, useState } from "react";
import { FilePlus2, Printer, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { appLocale, tr, tx, txn } from "../../i18n";

type Kind = { kind: string; label: string; roles: string[]; required: string[] };
type Person = { id: string; firstName: string; lastName: string; middleName?: string | null; gender?: string | null; dateOfBirth?: string | null; address?: string | null };
type Doc = { id: string; kind: string; number: string; status: string; content: Record<string, string | number | boolean>; signedAt: string; patient: Person; cancelReason?: string | null };
type FullDoc = Doc & { label: string; intact: boolean; author: { firstName: string; lastName: string; primaryRole: string } | null; clinic: { name: string; address: string | null; phone: string | null } };

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const LABELS: Record<string, string> = {
  constatations: "Constatations", conclusion: "Conclusion", du: "Du", au: "Au", motif: "Motif", destinataire: "Destinataire (confrère, service)", resume: "Résumé clinique",
  traitement: "Traitement en cours", hospitalizationId: "Hospitalisation", service: "Service", dateEntree: "Date d’entrée", dateSortie: "Date de sortie", motifAdmission: "Motif d’admission",
  diagnosticPrincipal: "Diagnostic principal", diagnosticsAssocies: "Diagnostics associés", traitementsRecus: "Traitements reçus", traitementSortie: "Traitement de sortie", suivi: "Suivi et rendez-vous",
  modeSortie: "Mode de sortie", nomEnfant: "Nom de l’enfant", sexe: "Sexe (M/F)", dateHeure: "Date et heure de naissance", lieu: "Lieu de naissance", poids: "Poids (g)", nomMere: "Nom de la mère",
  dateNaissanceMere: "Date de naissance de la mère", nomPere: "Nom du père", adresse: "Adresse des parents", acte: "Acte proposé", benefices: "Bénéfices attendus", risques: "Risques expliqués",
  alternatives: "Alternatives", signataireNom: "Nom du signataire", signataireQualite: "Qualité (patient, parent, tuteur)", jours: "Jours",
  lignes: "Médicaments (une ligne par médicament : nom, dosage, posologie, durée)", nombreLignes: "Nombre de lignes", risquesExpliques: "Risques de la sortie expliqués au patient",
  temoin1: "Témoin 1 (nom et fonction)", temoin2: "Témoin 2 (nom et fonction)",
};
const FIELDS: Record<string, string[]> = {
  CERTIFICAT_MEDICAL: ["constatations", "conclusion"],
  ARRET_TRAVAIL: ["du", "au", "motif"],
  LETTRE_LIAISON: ["destinataire", "motif", "resume", "traitement"],
  CR_SORTIE: ["service", "dateEntree", "dateSortie", "motifAdmission", "diagnosticPrincipal", "diagnosticsAssocies", "traitementsRecus", "resume", "traitementSortie", "suivi", "modeSortie"],
  DECLARATION_NAISSANCE: ["nomEnfant", "sexe", "dateHeure", "lieu", "poids", "nomMere", "dateNaissanceMere", "nomPere", "adresse"],
  CONSENTEMENT: ["acte", "benefices", "risques", "alternatives", "signataireNom", "signataireQualite"],
  ORDONNANCE_SORTIE: ["lignes"],
  DECHARGE_CONTRE_AVIS: ["risquesExpliques", "signataireNom", "signataireQualite", "temoin1", "temoin2"],
};
const SIGNED_BY_PATIENT = new Set(["CONSENTEMENT", "DECHARGE_CONTRE_AVIS"]);
const PREFILLED = new Set(["CR_SORTIE", "DECLARATION_NAISSANCE", "ORDONNANCE_SORTIE", "DECHARGE_CONTRE_AVIS"]);
const LONG = new Set(["lignes", "risquesExpliques", "constatations", "conclusion", "resume", "traitement", "traitementsRecus", "traitementSortie", "suivi", "risques", "benefices", "alternatives", "diagnosticsAssocies"]);
const fullName = (p?: Person | null) => (p ? [p.lastName, p.middleName, p.firstName].filter(Boolean).join(" ") : "");
const display = (key: string, value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value).toLocaleString(appLocale(), { dateStyle: "long", timeStyle: key === "dateHeure" ? "short" : undefined }) : String(value));

function SignaturePad({ onChange }: { onChange: (value: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const point = (event: React.PointerEvent<HTMLCanvasElement>) => { const rect = event.currentTarget.getBoundingClientRect(); return [event.clientX - rect.left, event.clientY - rect.top] as const; };
  return (
    <div>
      <canvas ref={canvas} width={420} height={140} className="touch-none rounded-lg border border-dashed border-slate-400 bg-white"
        onPointerDown={(event) => { drawing.current = true; const ctx = event.currentTarget.getContext("2d"); const [x, y] = point(event); ctx?.beginPath(); ctx?.moveTo(x, y); }}
        onPointerMove={(event) => { if (!drawing.current) return; const ctx = event.currentTarget.getContext("2d"); if (!ctx) return; const [x, y] = point(event); ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineTo(x, y); ctx.stroke(); }}
        onPointerUp={() => { drawing.current = false; onChange(canvas.current?.toDataURL("image/png") ?? null); }} />
      <button type="button" className="mt-1 text-xs text-slate-500 underline" onClick={() => { const ctx = canvas.current?.getContext("2d"); if (canvas.current && ctx) ctx.clearRect(0, 0, canvas.current.width, canvas.current.height); onChange(null); }}>{tx("Effacer la signature")}</button>
    </div>
  );
}

/** Documents médicaux signés : certificats, arrêts, lettres de liaison, comptes rendus de sortie, déclarations de naissance, consentements. */
export default function DocumentsMedicaux() {
  const { currentUser } = useAuth();
  const role = currentUser?.primaryRole ?? "";
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [patient, setPatient] = useState<Person | null>(null);
  const [kind, setKind] = useState("CERTIFICAT_MEDICAL");
  const [content, setContent] = useState<Record<string, string>>({});
  const [informed, setInformed] = useState(false);
  const [paper, setPaper] = useState(false);
  const [refused, setRefused] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [printing, setPrinting] = useState<FullDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [k, d] = await Promise.all([apiFetch<Kind[]>("/medical-documents/kinds"), apiFetch<Doc[]>(`/medical-documents${patient ? `?patientId=${patient.id}` : ""}`)]);
      setKinds(k); setDocs(d); setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [patient]);
  useEffect(() => { void load(); }, [load]);
  const allowed = kinds.filter((row) => row.roles.includes(role));
  const prefill = async () => {
    if (!patient) return;
    try { const data = await apiFetch<Record<string, string>>(`/medical-documents/prefill?kind=${kind}&patientId=${patient.id}`); setContent((current) => ({ ...data, ...Object.fromEntries(Object.entries(current).filter(([, v]) => v)) })); } catch (caught) { setError(caught instanceof Error ? caught.message : "Pré-remplissage impossible."); }
  };
  useEffect(() => { setContent({}); setSignature(null); setInformed(false); setPaper(false); setRefused(false); if (patient && PREFILLED.has(kind)) void prefill(); }, [kind, patient?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const sign = async () => {
    try {
      const body = { kind, patientId: patient?.id, content: { ...content, ...(kind === "CONSENTEMENT" ? { informationDonnee: informed, modeSignature: paper ? "PAPIER" : "TACTILE", signature: paper ? undefined : signature } : {}),
        ...(kind === "DECHARGE_CONTRE_AVIS" ? { modeSignature: refused ? "REFUS" : paper ? "PAPIER" : "ELECTRONIQUE", signature: refused || paper ? undefined : signature } : {}) } };
      const created = await apiFetch<Doc>("/medical-documents", { method: "POST", body: JSON.stringify(body) });
      setMessage(`Document ${created.number} signé et archivé.`); setContent({}); setSignature(null); setError(null); await load();
      await openPrint(created.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Signature impossible."); }
  };
  const openPrint = async (id: string) => { try { setPrinting(await apiFetch<FullDoc>(`/medical-documents/${id}`)); } catch (caught) { setError(caught instanceof Error ? caught.message : "Document indisponible."); } };
  const cancel = async (doc: Doc) => {
    const reason = window.prompt(tr("Motif d’annulation de {0} :", doc.number));
    if (!reason) return;
    try { await apiFetch(`/medical-documents/${doc.id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }); setMessage("Document annulé ; émettez-en un nouveau si nécessaire."); await load(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Annulation impossible."); }
  };

  if (printing) {
    return (
      <div className="mx-auto max-w-3xl bg-white p-8 text-slate-900 print:p-0">
        <div className="mb-4 flex gap-2 print:hidden"><button className={btn} onClick={() => window.print()}><Printer size={16} /> {tx("Imprimer")}</button><button className={ghost} onClick={() => setPrinting(null)}>{tx("Retour")}</button></div>
        <header className="border-b pb-3"><p className="text-lg font-bold">{txn(printing.clinic.name)}</p><p className="text-sm">{txn([printing.clinic.address, printing.clinic.phone].filter(Boolean).join(" · "))}</p></header>
        <h1 className="mt-6 text-center text-xl font-bold uppercase">{txn(printing.label)}</h1>
        <p className="text-center text-sm">{tx("N°")} {txn(printing.number)}{printing.status === "CANCELLED" ? tx(" — ANNULÉ") : ""}</p>
        <p className="mt-6 text-sm">{tx("Patient :")} <b>{txn(fullName(printing.patient))}</b>{printing.patient.dateOfBirth ? tr(", né(e) le {0}", new Date(printing.patient.dateOfBirth).toLocaleDateString(appLocale())) : ""}</p>
        <dl className="mt-4 space-y-3 text-sm">
          {Object.entries(printing.content).filter(([key]) => !["signature", "hospitalizationId", "modeSignature", "informationDonnee"].includes(key)).map(([key, value]) => (
            <div key={key}><dt className="font-semibold">{txn(LABELS[key]) ?? txn(key)}</dt><dd className="whitespace-pre-wrap">{txn(display(key, value))}</dd></div>
          ))}
          {printing.kind === "DECHARGE_CONTRE_AVIS" && <p>{tx("Je soussigné(e) déclare quitter l’établissement contre l’avis médical, après avoir été informé(e) des risques ci-dessus, et décharge l’établissement de toute responsabilité quant aux suites de cette décision.")}</p>}
          {printing.kind === "CONSENTEMENT" && <p>{tx("Je reconnais avoir reçu une information claire sur l’acte, ses bénéfices, ses risques et ses alternatives, et j’y consens librement.")}</p>}
        </dl>
        <footer className="mt-10 grid grid-cols-2 gap-6 text-sm">
          <div>{tx("Fait le")} {txn(new Date(printing.signedAt).toLocaleString(appLocale(), { dateStyle: "long", timeStyle: "short" }))}<br />{tx("Signé électroniquement par")} <b>{printing.author ? `${printing.author.lastName} ${printing.author.firstName}` : "—"}</b></div>
          {SIGNED_BY_PATIENT.has(printing.kind) && <div>{tx("Signature de")} {txn(String(printing.content.signataireNom ?? ""))}<br />{typeof printing.content.signature === "string" ? <img alt={tx("Signature")} src={printing.content.signature} className="mt-1 h-20" /> : <span className="italic">{tx("(signé sur papier, archivé)")}</span>}</div>}
        </footer>
        <p className="mt-8 text-[10px] text-slate-500">{printing.intact ? <><ShieldCheck className="inline" size={12} /> {tx("Empreinte vérifiée : document conforme à l’archive.")}</> : tx("ATTENTION : le contenu ne correspond plus à l’empreinte archivée.")}</p>
      </div>
    );
  }

  return (
    <AdminPageShell title={tx("Documents médicaux")} subtitle={tx("Certificats, arrêts de travail, lettres de liaison, comptes rendus d’hospitalisation, déclarations de naissance et consentements éclairés : signés, numérotés, archivés avec empreinte, jamais réécrits.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /> {tx("Actualiser")}</button>}>
      <PageMeta title={tx("Documents médicaux")} description={tx("Documents médicaux signés et archivés")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <Panel title={tx("Patient")}>{patient ? <div className="flex items-center gap-3 text-sm"><b>{txn(fullName(patient))}</b><button className={ghost} onClick={() => setPatient(null)}>{tx("Changer")}</button></div> : <PatientSearch onPick={(p) => setPatient(p)} />}</Panel>
      {patient && allowed.length > 0 && (
        <Panel title={tx("Nouveau document")}>
          <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}>{allowed.map((row) => <option key={row.kind} value={row.kind}>{txn(row.label)}</option>)}</select>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {(FIELDS[kind] ?? []).map((key) => (
              <label key={key} className={`text-sm ${LONG.has(key) ? "sm:col-span-2" : ""}`}>{txn(LABELS[key]) ?? txn(key)}
                {LONG.has(key) ? <textarea className={input} rows={3} value={content[key] ?? ""} onChange={(e) => setContent({ ...content, [key]: e.target.value })} />
                  : <input className={input} type={key === "du" || key === "au" ? "date" : "text"} value={content[key] ?? ""} onChange={(e) => setContent({ ...content, [key]: e.target.value })} />}
              </label>
            ))}
          </div>
          {kind === "CONSENTEMENT" && (
            <div className="mt-3 space-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={informed} onChange={(e) => setInformed(e.target.checked)} /> {tx("L’information (bénéfices, risques, alternatives) a été donnée et comprise.")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} /> {tx("Consentement signé sur papier (original archivé au dossier)")}</label>
              {!paper && <SignaturePad onChange={setSignature} />}
            </div>
          )}
          {kind === "DECHARGE_CONTRE_AVIS" && (
            <div className="mt-3 space-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={paper} disabled={refused} onChange={(e) => setPaper(e.target.checked)} /> {tx("Décharge signée sur papier (original archivé au dossier)")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={refused} onChange={(e) => setRefused(e.target.checked)} /> {tx("Le patient refuse de signer : deux témoins attestent l’information donnée")}</label>
              {!paper && !refused && <SignaturePad onChange={setSignature} />}
            </div>
          )}
          <button className={`${btn} mt-3`} onClick={() => void sign()}><FilePlus2 size={16} /> {tx("Signer et archiver")}</button>
        </Panel>
      )}
      <Panel title={patient ? tr("Documents de {0}", fullName(patient)) : tx("Derniers documents de l’établissement")}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th>{tx("N°")}</th><th>{tx("Document")}</th><th>{tx("Patient")}</th><th>{tx("Signé le")}</th><th>{tx("Statut")}</th><th /></tr></thead>
          <tbody>{docs.map((doc) => (
            <tr key={doc.id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1 font-mono text-xs">{txn(doc.number)}</td><td>{txn(kinds.find((k) => k.kind === doc.kind)?.label) ?? txn(doc.kind)}</td><td>{txn(fullName(doc.patient))}</td><td>{txn(new Date(doc.signedAt).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }))}</td>
              <td>{doc.status === "CANCELLED" ? <span className="text-red-600">{tx("Annulé")}</span> : tx("Signé")}</td>
              <td className="flex gap-1 py-1"><button className={ghost} onClick={() => void openPrint(doc.id)}><Printer size={14} /></button>{doc.status !== "CANCELLED" && role !== "RECEPTIONIST" && role !== "NURSE" && <button className={ghost} onClick={() => void cancel(doc)}><XCircle size={14} /></button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </Panel>
    </AdminPageShell>
  );
}

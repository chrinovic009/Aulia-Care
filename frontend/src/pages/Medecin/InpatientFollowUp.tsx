import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { CheckCircle2, DoorOpen, FileText, NotebookPen, ShieldCheck, Wind } from "lucide-react";
import { dischargeWithMode, fetchNotes, fetchReadiness, NOTE_KINDS, setScale2, writeNote, type ProgressNote, type Readiness } from "../../api/inpatient";
import { appLocale, tx, txn } from "../../i18n";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const time = (value: string) => new Date(value).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" });
const DOC_LABELS: Record<string, string> = { CR_SORTIE: "Compte rendu", ORDONNANCE_SORTIE: "Ordonnance de sortie", LETTRE_LIAISON: "Lettre de liaison", DECHARGE_CONTRE_AVIS: "Décharge contre avis" };

/**
 * The physician's follow-up of a stay: dated progress notes (never rewritten,
 * corrected by addendum), the SpO2 scale used by NEWS2, and a discharge that
 * names its mode and shows which signed documents that mode still needs.
 */
export function ProgressNotesSection({ stayId, onChanged }: { stayId: string; onChanged?: () => void }) {
  const [notes, setNotes] = useState<ProgressNote[]>([]);
  const [form, setForm] = useState({ kind: "VISITE", evolution: "", examination: "", assessment: "", plan: "", correctsId: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const load = useCallback(async () => { setNotes(await fetchNotes(stayId).catch(() => [])); }, [stayId]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setBusy(true); setMessage(null);
    try {
      await writeNote(stayId, { kind: form.kind, evolution: form.evolution || undefined, examination: form.examination || undefined, assessment: form.assessment, plan: form.plan, correctsId: form.kind === "ADDENDUM" ? form.correctsId : undefined });
      setForm({ kind: "VISITE", evolution: "", examination: "", assessment: "", plan: "", correctsId: "" });
      setMessage({ text: "Note signée et ajoutée au dossier." });
      await load(); onChanged?.();
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : "Note non enregistrée.", error: true }); } finally { setBusy(false); }
  };

  return (
    <section>
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><NotebookPen size={16} className="text-blue-600" /> {tx("Notes d’évolution")}</p>
      {message && <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{txn(message.text)}</p>}
      <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={field} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>{Object.entries(NOTE_KINDS).map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}</select>
          {form.kind === "ADDENDUM" && <select className={field} value={form.correctsId} onChange={(event) => setForm({ ...form, correctsId: event.target.value })}><option value="">{tx("Note corrigée…")}</option>{notes.filter((note) => note.kind !== "ADDENDUM").map((note) => <option key={note.id} value={note.id}>{txn(time(note.writtenAt))} — {note.assessment.slice(0, 40)}</option>)}</select>}
        </div>
        <textarea className={field} rows={2} placeholder={tx("Évolution depuis la dernière visite (plaintes, nuit, constantes)")} value={form.evolution} onChange={(event) => setForm({ ...form, evolution: event.target.value })} />
        <textarea className={field} rows={2} placeholder={tx("Examen clinique")} value={form.examination} onChange={(event) => setForm({ ...form, examination: event.target.value })} />
        <textarea className={field} rows={2} placeholder={tx("Synthèse : diagnostic retenu, état du patient *")} value={form.assessment} onChange={(event) => setForm({ ...form, assessment: event.target.value })} />
        <textarea className={field} rows={2} placeholder={tx("Conduite à tenir : traitements, examens, avis, sortie prévue *")} value={form.plan} onChange={(event) => setForm({ ...form, plan: event.target.value })} />
        <button type="button" disabled={busy || form.assessment.trim().length < 3 || form.plan.trim().length < 3} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"><CheckCircle2 size={15} /> {tx("Signer la note")}</button>
      </div>
      <ol className="mt-3 space-y-2">
        {notes.map((note) => (
          <li key={note.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
            <p className="text-xs text-slate-500">{txn(time(note.writtenAt))} · {txn(note.kindLabel)} · {txn(note.author?.displayName) ?? "—"}{note.intact ? <ShieldCheck size={12} className="ml-1 inline text-emerald-600" /> : <span className="ml-1 font-semibold text-rose-600">{tx("empreinte altérée")}</span>}</p>
            {note.evolution && <p className="mt-1 whitespace-pre-wrap"><b>{tx("Évolution :")}</b> {txn(note.evolution)}</p>}
            {note.examination && <p className="whitespace-pre-wrap"><b>{tx("Examen :")}</b> {txn(note.examination)}</p>}
            <p className="whitespace-pre-wrap"><b>{tx("Synthèse :")}</b> {txn(note.assessment)}</p>
            <p className="whitespace-pre-wrap"><b>{tx("Conduite :")}</b> {txn(note.plan)}</p>
          </li>
        ))}
        {!notes.length && <li className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{tx("Aucune note médicale pour ce séjour : la visite du jour est à rédiger.")}</li>}
      </ol>
    </section>
  );
}

export function Scale2Toggle({ stayId }: { stayId: string }) {
  const [value, setValue] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { fetchReadiness(stayId).then((readiness) => setValue(readiness.spo2Scale2)).catch(() => undefined); }, [stayId]);
  return (
    <label className="flex items-start gap-2 rounded-lg border border-slate-100 p-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
      <input type="checkbox" checked={value} onChange={async (event) => { const next = event.target.checked; try { await setScale2(stayId, next); setValue(next); setError(null); } catch (caught) { setError(caught instanceof Error ? caught.message : "Modification impossible."); } }} />
      <span><Wind size={13} className="mr-1 inline" /><b>{tx("NEWS2 — échelle SpO₂ 2")}</b> {tx("(insuffisance respiratoire hypercapnique, cible 88–92 %). Prescription médicale ; par défaut l’échelle 1 s’applique.")}{error && <span className="block text-rose-600">{txn(error)}</span>}</span>
    </label>
  );
}

export function DischargeSection({ stayId, onDone }: { stayId: string; onDone: () => void }) {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [mode, setMode] = useState("DOMICILE");
  const [reason, setReason] = useState("");
  const [noTreatment, setNoTreatment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const load = useCallback(async () => { setReadiness(await fetchReadiness(stayId).catch(() => null)); }, [stayId]);
  useEffect(() => { void load(); }, [load]);
  const selected = readiness?.modes.find((item) => item.mode === mode);
  const missing = (selected?.missing ?? []).filter((item) => !(noTreatment && item.startsWith("Ordonnance de sortie")));

  const discharge = async () => {
    setBusy(true); setMessage(null);
    try { await dischargeWithMode(stayId, { dischargeReason: reason.trim(), dischargeMode: mode, noDischargeTreatment: noTreatment }); setMessage({ text: "Sortie enregistrée : lit libéré, solde du séjour envoyé à la caisse." }); onDone(); }
    catch (error) { setMessage({ text: error instanceof Error ? error.message : "Sortie impossible.", error: true }); await load(); }
    finally { setBusy(false); }
  };

  return (
    <section className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-500/30 dark:bg-amber-500/5">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-100"><DoorOpen size={16} /> {tx("Sortie du patient")}</p>
      <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">{tx("Chaque mode de sortie exige ses documents signés. La sortie libère le lit, arrête le plan de soins et envoie le solde à la caisse.")}</p>
      {message && <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{txn(message.text)}</p>}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <select className={field} value={mode} onChange={(event) => setMode(event.target.value)}>{(readiness?.modes ?? []).map((item) => <option key={item.mode} value={item.mode}>{txn(item.label)}</option>)}</select>
        <input className={field} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder={mode === "EVASION" ? tx("Circonstances (heure constatée, recherches, famille prévenue)") : tx("Motif / résumé de sortie")} />
      </div>
      {mode === "DOMICILE" && <label className="mt-2 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200"><input type="checkbox" checked={noTreatment} onChange={(event) => setNoTreatment(event.target.checked)} /> {tx("J’atteste qu’aucun traitement n’est à poursuivre après la sortie (pas d’ordonnance de sortie).")}</label>}
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {Object.entries(DOC_LABELS).map(([kind, label]) => <span key={kind} className={`rounded-full px-2 py-0.5 ${readiness?.signedDocuments.includes(kind) ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>{readiness?.signedDocuments.includes(kind) ? "✓" : "○"} {txn(label)}</span>)}
      </div>
      {missing.length > 0 && (
        <div className="mt-2 rounded-lg bg-white p-2 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200">
          <p className="font-semibold">{tx("À faire avant cette sortie :")}</p>
          <ul className="ml-4 list-disc">{missing.map((item) => <li key={item}>{txn(item)}</li>)}</ul>
          <Link to="/documents-medicaux" className="mt-1 inline-flex items-center gap-1 font-semibold text-blue-700 underline"><FileText size={12} /> {tx("Rédiger et signer dans Documents médicaux")}</Link>
        </div>
      )}
      <button type="button" disabled={busy || reason.trim().length < 3 || missing.length > 0} onClick={() => void discharge()} className="mt-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tx("Faire sortir")}</button>
    </section>
  );
}

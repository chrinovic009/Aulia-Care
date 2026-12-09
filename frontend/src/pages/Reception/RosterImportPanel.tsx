import { useRef, useState } from "react";
import { ArrowLeftRight, Check, FileUp, Plus, Trash2, UserCheck, UserMinus, UserPlus, Users } from "lucide-react";
import { applyRoster, extractRosterPdf, monthLabel, previewRoster, type RosterEmployee, type RosterPreview } from "../../api/subscriptionRoster";
import { tx, txn } from "../../i18n";

const cell = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const blank = (): RosterEmployee => ({ lastName: "", firstName: "", middleName: "", policyNumber: "", gender: "", dateOfBirth: "", phone: "" });
const fullName = (item: { lastName: string; middleName?: string | null; firstName: string }) => [item.lastName, item.middleName, item.firstName].filter(Boolean).join(" ");

type Step = "upload" | "review" | "compare" | "done";

/**
 * Monthly list of a company's covered employees: the PDF the company sends
 * is read, the reception corrects it, sees who enters, who leaves and who
 * stays, then confirms. Those who leave become private patients.
 */
export default function RosterImportPanel({ companyId, companyName, lastPeriod, onApplied }: { companyId: string; companyName: string; lastPeriod?: string | null; onApplied: () => void }) {
  const [step, setStep] = useState<Step>("upload");
  const [rows, setRows] = useState<RosterEmployee[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<RosterPreview | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); } finally { setBusy(false); }
  };

  const read = (file: File) => run(async () => {
    const extracted = await extractRosterPdf(companyId, file);
    setRows(extracted.employees.length ? extracted.employees.map((item) => ({ ...blank(), ...item })) : [blank()]);
    setWarnings(extracted.warnings);
    setStep("review");
  });
  const update = (index: number, key: keyof RosterEmployee, value: string) => setRows((current) => current.map((row, position) => (position === index ? { ...row, [key]: value } : row)));
  const usable = rows.filter((row) => (row.lastName.trim() || row.firstName.trim()) || row.policyNumber.trim());
  const compare = () => run(async () => { setPreview(await previewRoster(companyId, usable)); setStep("compare"); });
  const confirm = () => preview && run(async () => {
    const applied = await applyRoster(companyId, usable, preview.period);
    setResult(`Liste de ${monthLabel(applied.period)} enregistrée : ${applied.added} entrée(s), ${applied.returning} retour(s), ${applied.unchanged} inchangé(s), ${applied.removed} sortie(s) devenue(s) particulier(s).`);
    setStep("done");
    onApplied();
  });

  const current = new Date();
  const thisMonth = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}`;
  return (
    <section className="rounded-2xl border border-teal-200 bg-gradient-to-br from-white to-teal-50/60 p-5 dark:border-teal-500/30 dark:from-slate-900 dark:to-teal-500/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white"><ArrowLeftRight size={18} className="text-teal-600" /> {tx("Liste du mois —")} {txn(companyName)}</p>
          <p className="mt-1 text-sm text-slate-500">{tx("Dernière liste :")} <strong>{txn(monthLabel(lastPeriod))}</strong>{lastPeriod !== thisMonth && <span className="ml-1 font-semibold text-amber-700">{tx("· la liste de")} {txn(monthLabel(thisMonth))} {tx("n’est pas encore importée")}</span>}</p>
        </div>
        {step !== "upload" && <button type="button" onClick={() => { setStep("upload"); setRows([]); setPreview(null); setResult(null); setWarnings([]); }} className="text-sm font-semibold text-teal-700">{tx("Recommencer")}</button>}
      </div>
      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}

      {step === "upload" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void read(file); event.target.value = ""; }} />
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><FileUp size={16} /> {busy ? tx("Lecture du PDF…") : tx("Importer le PDF de l’entreprise")}</button>
          <button type="button" onClick={() => { setRows([blank()]); setStep("review"); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">{tx("Saisir à la main")}</button>
          <p className="w-full text-xs text-slate-500">{tx("Le système lit le tableau du PDF (nom, prénom, post-nom, n° de police…). Vous vérifiez et corrigez avant d’enregistrer. Un PDF scanné (image) se saisit à la main.")}</p>
        </div>
      )}

      {step === "review" && (
        <div className="mt-4 space-y-3">
          {warnings.map((warning) => <p key={warning} className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{txn(warning)}</p>)}
          <p className="text-sm text-slate-600 dark:text-slate-300"><strong>{usable.length}</strong> {tx("employé(s) lu(s). Corrigez les erreurs, puis comparez avec la liste actuelle.")}</p>
          <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900"><tr>{["Nom", "Post-nom", "Prénom", "N° police *", "Sexe", "Naissance", "Téléphone", ""].map((label) => <th key={label} className="px-2 py-2">{txn(label)}</th>)}</tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index} className={`border-t border-slate-100 dark:border-slate-800 ${!row.policyNumber.trim() ? "bg-amber-50/70 dark:bg-amber-500/5" : ""}`}>
                    <td className="p-1"><input value={row.lastName} onChange={(event) => update(index, "lastName", event.target.value)} className={cell} /></td>
                    <td className="p-1"><input value={row.middleName ?? ""} onChange={(event) => update(index, "middleName", event.target.value)} className={cell} /></td>
                    <td className="p-1"><input value={row.firstName} onChange={(event) => update(index, "firstName", event.target.value)} className={cell} /></td>
                    <td className="p-1"><input value={row.policyNumber} onChange={(event) => update(index, "policyNumber", event.target.value)} className={cell} /></td>
                    <td className="p-1"><select value={row.gender ?? ""} onChange={(event) => update(index, "gender", event.target.value)} className={cell}><option value="">—</option><option value="M">{tx("M")}</option><option value="F">{tx("F")}</option></select></td>
                    <td className="p-1"><input type="date" value={row.dateOfBirth ?? ""} onChange={(event) => update(index, "dateOfBirth", event.target.value)} className={cell} /></td>
                    <td className="p-1"><input value={row.phone ?? ""} onChange={(event) => update(index, "phone", event.target.value)} className={cell} /></td>
                    <td className="p-1"><button type="button" onClick={() => setRows((current) => current.filter((_, position) => position !== index))} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" aria-label={tx("Retirer")}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setRows((current) => [...current, blank()])} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"><Plus size={15} /> {tx("Ajouter une ligne")}</button>
            <button type="button" disabled={busy || !usable.length} onClick={() => void compare()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><ArrowLeftRight size={15} /> {tx("Comparer avec la liste actuelle")}</button>
          </div>
        </div>
      )}

      {step === "compare" && preview && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Group icon={UserPlus} tone="text-emerald-700 bg-emerald-50" title={tx("Entrées")} items={[...preview.added.map(fullName), ...preview.returning.map((item) => `${fullName(item)} (retour)`)]} />
            <Group icon={UserMinus} tone="text-rose-700 bg-rose-50" title={tx("Sorties → particuliers")} items={preview.removed.map(fullName)} />
            <Group icon={UserCheck} tone="text-sky-700 bg-sky-50" title={tx("Inchangés")} items={preview.unchanged.map(fullName)} />
            <Group icon={Users} tone="text-amber-700 bg-amber-50" title={tx("En double dans la liste")} items={preview.duplicates} />
          </div>
          {preview.removed.length > 0 && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">{preview.removed.length} {tx("employé(s) ne sont plus sur la liste : ils ne seront plus couverts. À leur prochaine visite, ils seront admis comme particuliers.")}</p>}
          <button type="button" disabled={busy || preview.duplicates.length > 0} onClick={() => void confirm()} className="inline-flex items-center gap-1.5 rounded-xl bg-aulia-navy px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Check size={16} /> {tx("Confirmer la liste de")} {txn(monthLabel(preview.period))}</button>
          {preview.duplicates.length > 0 && <p className="text-xs text-amber-700">{tx("Corrigez les numéros de police en double avant de confirmer.")}</p>}
        </div>
      )}

      {step === "done" && result && <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(result)}</p>}
    </section>
  );
}

function Group({ icon: Icon, tone, title, items }: { icon: typeof Users; tone: string; title: string; items: string[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className={`rounded-lg p-1.5 ${tone}`}><Icon size={14} /></span>{txn(title)}<span className="ml-auto text-lg tabular-nums">{items.length}</span></p>
      <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-xs text-slate-600 dark:text-slate-300">{items.slice(0, 200).map((item, index) => <li key={`${item}-${index}`} className="truncate">{txn(item)}</li>)}</ul>
    </div>
  );
}

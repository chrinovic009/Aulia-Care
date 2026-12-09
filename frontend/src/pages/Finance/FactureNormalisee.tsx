import { useCallback, useEffect, useState } from "react";
import { FileCheck2, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { btn, errorText, fc, ghost, input, when } from "../Logistique/ui";
import { useAuth } from "../../context/AuthContext";
import { fetchFiscalPending, fetchFiscalSettings, normalizeInvoice, updateFiscalSettings, type FiscalPending, type FiscalSettings } from "../../api/hospitalFlows";
import { tr, tx, txn } from "../../i18n";

const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const empty = () => ({ buyerType: "PARTICULIER", buyerName: "", buyerNif: "", defCode: "", defCounters: "", defDateTime: localInput(new Date()), qrPayload: "" });

/**
 * Facture normalisée (DGI). Aulia does not talk to the certified device (DEF):
 * the cashier passes the invoice on the device and records here the elements
 * it printed (code, counters, date). The record is permanent and freezes the
 * invoice amount; until then the invoice prints as provisional.
 */
export default function FactureNormalisee() {
  const { currentUser } = useAuth();
  const configurer = ["FINANCE", "ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [settings, setSettings] = useState<FiscalSettings | null>(null);
  const [form, setForm] = useState({ enabled: false, nif: "", defNim: "" });
  const [pending, setPending] = useState<FiscalPending | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [entry, setEntry] = useState(empty());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextSettings, nextPending] = await Promise.all([fetchFiscalSettings(), fetchFiscalPending()]);
      setSettings(nextSettings); setPending(nextPending); setForm({ enabled: nextSettings.enabled, nif: nextSettings.nif ?? "", defNim: nextSettings.defNim ?? "" }); setError(null);
    } catch (caught) { setError(errorText(caught, "Paramètres fiscaux indisponibles.")); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); setMessage(null); return false; }
  };

  return (
    <AdminPageShell title={tx("Facture normalisée (DGI)")} subtitle={tx("Chaque facture est passée sur le dispositif électronique fiscal (DEF) ; les éléments qu’il imprime sont enregistrés ici et figent la facture.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Facture normalisée")} description={tx("Normalisation DGI des factures")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{tx("Aulia n’est pas connecté au dispositif fiscal : aucune normalisation n’est simulée. Saisissez exactement ce que le DEF a imprimé. Une facture normalisée ne peut plus être modifiée ni annulée (un avoir passe par une nouvelle facture).")}</p>

      {configurer && settings && (
        <Panel title={tx("Paramètres")} subtitle={`${settings.legalName ?? ""}${settings.rccm ? ` · RCCM ${settings.rccm}` : ""}`}>
          <div className="grid gap-2 sm:grid-cols-3">
            <input className={input} placeholder={tx("NIF de l’établissement")} value={form.nif} onChange={(event) => setForm({ ...form, nif: event.target.value })} />
            <input className={input} placeholder={tx("Identifiant du DEF (NIM)")} value={form.defNim} onChange={(event) => setForm({ ...form, defNim: event.target.value })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} /> {tx("Facture normalisée active")}</label>
          </div>
          <button className={`${btn} mt-2`} onClick={() => void act(() => updateFiscalSettings(form), "Paramètres fiscaux enregistrés.")}>{tx("Enregistrer")}</button>
        </Panel>
      )}

      <Panel title={tx("Factures à normaliser")}>
        {!pending?.enabled ? <p className="text-sm text-slate-500">{tx("La facture normalisée n’est pas activée")}{configurer ? tx(" : renseignez le NIF et le DEF ci-dessus.") : tx(" (à faire par la finance).")}</p> : (
          <ul className="space-y-2">
            {pending.invoices.map((invoice) => (
              <li key={invoice.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><b>{invoice.patient ? `${invoice.patient.lastName} ${invoice.patient.firstName}` : "—"}</b> · {txn(fc(invoice.totalAmount))} · {txn(when(invoice.issuedAt))} · {txn(invoice.status)}</span>
                  <button className={ghost} onClick={() => { setOpen(open === invoice.id ? null : invoice.id); setEntry(empty()); }}><FileCheck2 size={14} /> {tx("Saisir la normalisation")}</button>
                </div>
                {open === invoice.id && settings && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <select className={input} value={entry.buyerType} onChange={(event) => setEntry({ ...entry, buyerType: event.target.value })}>{Object.entries(settings.buyerTypes).map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}</select>
                    <input className={input} placeholder={tx("Nom / raison sociale de l’acheteur")} value={entry.buyerName} onChange={(event) => setEntry({ ...entry, buyerName: event.target.value })} />
                    {entry.buyerType !== "PARTICULIER" && <input className={input} placeholder={tx("NIF de l’acheteur")} value={entry.buyerNif} onChange={(event) => setEntry({ ...entry, buyerNif: event.target.value })} />}
                    <input className={input} placeholder={tx("Code DEF/DGI imprimé")} value={entry.defCode} onChange={(event) => setEntry({ ...entry, defCode: event.target.value })} />
                    <input className={input} placeholder={tx("Compteurs (tels qu’imprimés)")} value={entry.defCounters} onChange={(event) => setEntry({ ...entry, defCounters: event.target.value })} />
                    <label className="text-xs text-slate-500">{tx("Date et heure du DEF")}<input type="datetime-local" className={input} value={entry.defDateTime} onChange={(event) => setEntry({ ...entry, defDateTime: event.target.value })} /></label>
                    <input className={`${input} sm:col-span-2`} placeholder={tx("Contenu du QR code (facultatif)")} value={entry.qrPayload} onChange={(event) => setEntry({ ...entry, qrPayload: event.target.value })} />
                    <button className={btn} disabled={entry.defCode.trim().length < 8 || !entry.defCounters.trim()} onClick={() => { if (window.confirm(tr("Normaliser définitivement la facture de {0} ? Elle ne pourra plus être modifiée ni annulée.", fc(invoice.totalAmount)))) void act(() => normalizeInvoice(invoice.id, { ...entry, buyerName: entry.buyerName || undefined, buyerNif: entry.buyerNif || undefined, qrPayload: entry.qrPayload || undefined, defDateTime: new Date(entry.defDateTime).toISOString() }), "Facture normalisée.").then((ok) => ok && setOpen(null)); }}>{tx("Enregistrer")}</button>
                  </div>
                )}
              </li>
            ))}
            {!pending.invoices.length && <li className="text-sm text-slate-500">{tx("Toutes les factures sont normalisées.")}</li>}
          </ul>
        )}
      </Panel>
    </AdminPageShell>
  );
}

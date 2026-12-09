import { useCallback, useEffect, useState } from "react";
import { BookOpen, Calculator, Landmark, RefreshCw, Scale, Wand2 } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { appLocale, tr, tx, txn } from "../../i18n";

type Account = { number: string; label: string; class: string; debit: number; credit: number; debitBalance: number; creditBalance: number };
type Amount = { number: string; label: string; amount: number };
type Balance = {
  draftsPending: number; accounts: Account[]; uncoded: number;
  totals: { debit: number; credit: number; debitBalance: number; creditBalance: number };
  income: { products: number; charges: number; result: number; productsByAccount: Amount[]; chargesByAccount: Amount[] };
  treasury: { cash: number; bank: number }; receivables: { patients: number; thirdPartyPayers: number; depositsHeld: number }; payables: { suppliers: number; withheld: number };
};
type Ledger = { account: string; label: string; opening: number; closing: number; totalDebit: number; totalCredit: number; movements: Array<{ date: string; reference: string; description: string; label: string; debit: number; credit: number; balance: number; status: string }> };
type Chart = { classes: Record<string, string>; accounts: Array<{ number: string; label: string }> };

const input = "h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const fc = (value: number) => (value ? Math.round(value).toLocaleString(appLocale()) : "—");
const yearStart = () => `${new Date().getFullYear()}-01-01`;
const iso = (day: string, end = false) => { const d = new Date(day); if (end) d.setDate(d.getDate() + 1); return d.toISOString(); };

/** Comptabilité SYSCOHADA : balance générale, compte de résultat, grand livre, plan comptable, génération des écritures. */
export default function Comptabilite() {
  const { currentUser } = useAuth();
  const canGenerate = ["FINANCE", "ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [tab, setTab] = useState<"balance" | "ledger" | "chart">("balance");
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [drafts, setDrafts] = useState(false);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [account, setAccount] = useState("571");
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [chart, setChart] = useState<Chart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const range = `from=${encodeURIComponent(iso(from))}&to=${encodeURIComponent(iso(to, true))}&drafts=${drafts}`;

  const load = useCallback(async () => {
    try {
      setBalance(await apiFetch<Balance>(`/accounting/balance?${range}`));
      if (!chart) setChart(await apiFetch<Chart>("/accounting/chart"));
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [range, chart]);
  useEffect(() => { void load(); }, [load]);
  const openLedger = async (number = account) => {
    try { setAccount(number); setLedger(await apiFetch<Ledger>(`/accounting/ledger?account=${encodeURIComponent(number)}&${range}`)); setTab("ledger"); setError(null); } catch (caught) { setError(caught instanceof Error ? caught.message : "Grand livre indisponible."); }
  };
  const generate = async () => {
    try {
      const result = await apiFetch<{ total: number; skipped: number }>(`/accounting/generate?from=${encodeURIComponent(iso(from))}&to=${encodeURIComponent(iso(to, true))}`, { method: "POST" });
      setMessage(`${result.total} écriture(s) brouillon générée(s), ${result.skipped} déjà au journal. Elles doivent être comptabilisées par un second contrôleur dans le journal.`);
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Génération impossible."); }
  };

  return (
    <AdminPageShell title={tx("Comptabilité SYSCOHADA")} subtitle={tx("Plan comptable OHADA, écritures générées depuis les factures, cautions, achats, paie et remboursements, grand livre, balance générale et compte de résultat.")}
      actions={<>{canGenerate && <button className={btn} onClick={() => void generate()}><Wand2 size={16} /> {tx("Générer les écritures de la période")}</button>}<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /> {tx("Actualiser")}</button></>}>
      <PageMeta title={tx("Comptabilité SYSCOHADA")} description={tx("Grand livre, balance et états SYSCOHADA")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>{tx("Du")} <input className={input} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>{tx("au")} <input className={input} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} /> {tx("Inclure les brouillons")}</label>
        <button className={tab === "balance" ? btn : ghost} onClick={() => setTab("balance")}><Scale size={16} /> {tx("Balance et résultat")}</button>
        <button className={tab === "ledger" ? btn : ghost} onClick={() => void openLedger()}><BookOpen size={16} /> {tx("Grand livre")}</button>
        <button className={tab === "chart" ? btn : ghost} onClick={() => setTab("chart")}><Calculator size={16} /> {tx("Plan comptable")}</button>
      </div>

      {tab === "balance" && balance && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={<Landmark size={18} />} tone="green" label={tx("Produits (classe 7)")} value={`${fc(balance.income.products)} FC`} />
            <StatCard icon={<Landmark size={18} />} tone="amber" label={tx("Charges (classe 6)")} value={`${fc(balance.income.charges)} FC`} />
            <StatCard icon={<Scale size={18} />} tone={balance.income.result >= 0 ? "blue" : "red"} label={tx("Résultat de la période")} value={`${fc(balance.income.result)} FC`} />
            <StatCard icon={<BookOpen size={18} />} tone={balance.draftsPending ? "amber" : "slate"} label={tx("Brouillons à comptabiliser")} value={balance.draftsPending} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title={tx("Trésorerie")}><p className="text-sm">{tx("Caisse (57) :")} <b>{txn(fc(balance.treasury.cash))} {tx("FC")}</b><br />{tx("Banques et mobile money (52) :")} <b>{txn(fc(balance.treasury.bank))} {tx("FC")}</b></p></Panel>
            <Panel title={tx("Créances")}><p className="text-sm">{tx("Patients (411) :")} <b>{txn(fc(balance.receivables.patients))} {tx("FC")}</b><br />{tx("Tiers payants (4111) :")} <b>{txn(fc(balance.receivables.thirdPartyPayers))} {tx("FC")}</b><br />{tx("Cautions détenues (4191) :")} <b>{txn(fc(balance.receivables.depositsHeld))} {tx("FC")}</b></p></Panel>
            <Panel title={tx("Dettes")}><p className="text-sm">{tx("Fournisseurs (40) :")} <b>{txn(fc(balance.payables.suppliers))} {tx("FC")}</b><br />{tx("Retenues à reverser (447) :")} <b>{txn(fc(balance.payables.withheld))} {tx("FC")}</b></p></Panel>
          </div>
          <Panel title={tx("Balance générale")} subtitle={balance.uncoded ? tx("Des lignes du journal n’ont pas de numéro de compte SYSCOHADA.") : tx("Cliquez un compte pour ouvrir son grand livre.")}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500"><th>{tx("Compte")}</th><th>{tx("Intitulé")}</th><th className="text-right">{tx("Débit")}</th><th className="text-right">{tx("Crédit")}</th><th className="text-right">{tx("Solde débiteur")}</th><th className="text-right">{tx("Solde créditeur")}</th></tr></thead>
                <tbody>
                  {balance.accounts.map((row) => (
                    <tr key={row.number} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-white/5" onClick={() => void openLedger(row.number)}>
                      <td className="py-1 font-mono">{txn(row.number)}</td><td>{txn(row.label)}</td><td className="text-right">{txn(fc(row.debit))}</td><td className="text-right">{txn(fc(row.credit))}</td><td className="text-right">{txn(fc(row.debitBalance))}</td><td className="text-right">{txn(fc(row.creditBalance))}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 font-semibold"><td /><td>{tx("Totaux")}</td><td className="text-right">{txn(fc(balance.totals.debit))}</td><td className="text-right">{txn(fc(balance.totals.credit))}</td><td className="text-right">{txn(fc(balance.totals.debitBalance))}</td><td className="text-right">{txn(fc(balance.totals.creditBalance))}</td></tr>
                </tbody>
              </table>
            </div>
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={tx("Produits par compte")}>{balance.income.productsByAccount.map((row) => <p key={row.number} className="flex justify-between text-sm"><span>{txn(row.number)} · {txn(row.label)}</span><b>{txn(fc(row.amount))}</b></p>)}</Panel>
            <Panel title={tx("Charges par compte")}>{balance.income.chargesByAccount.map((row) => <p key={row.number} className="flex justify-between text-sm"><span>{txn(row.number)} · {txn(row.label)}</span><b>{txn(fc(row.amount))}</b></p>)}</Panel>
          </div>
        </>
      )}

      {tab === "ledger" && (
        <Panel title={ledger ? tr("Grand livre {0} — {1}", ledger.account, ledger.label) : tx("Grand livre")}>
          <div className="mb-3 flex gap-2"><input className={input} value={account} onChange={(e) => setAccount(e.target.value)} placeholder={tx("N° de compte (ex. 571, 411, 7062)")} /><button className={btn} onClick={() => void openLedger()}>{tx("Afficher")}</button></div>
          {ledger && (
            <div className="overflow-x-auto">
              <p className="mb-2 text-sm">{tx("Solde d’ouverture :")} <b>{txn(fc(ledger.opening))}</b> {tx("· Solde de clôture :")} <b>{txn(fc(ledger.closing))}</b></p>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500"><th>{tx("Date")}</th><th>{tx("Pièce")}</th><th>{tx("Libellé")}</th><th className="text-right">{tx("Débit")}</th><th className="text-right">{tx("Crédit")}</th><th className="text-right">{tx("Solde")}</th></tr></thead>
                <tbody>{ledger.movements.map((row, index) => (
                  <tr key={`${row.reference}-${index}`} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1">{txn(new Date(row.date).toLocaleDateString(appLocale()))}</td><td className="font-mono text-xs">{txn(row.reference)}{row.status === "DRAFT" ? tx(" (brouillon)") : ""}</td><td>{txn(row.label)}</td><td className="text-right">{txn(fc(row.debit))}</td><td className="text-right">{txn(fc(row.credit))}</td><td className="text-right">{txn(fc(row.balance))}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr className="border-t-2 font-semibold"><td colSpan={3}>{tx("Totaux")}</td><td className="text-right">{txn(fc(ledger.totalDebit))}</td><td className="text-right">{txn(fc(ledger.totalCredit))}</td><td /></tr></tfoot>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "chart" && chart && (
        <Panel title={tx("Plan comptable SYSCOHADA (comptes utilisés par l’établissement)")} subtitle={tx("Un compte du journal s’écrit « numéro-LIBELLÉ » ; un sous-compte (ex. 70621) est accepté sous un compte du plan.")}>
          {Object.entries(chart.classes).map(([cls, label]) => (
            <div key={cls} className="mb-3">
              <p className="text-sm font-semibold">{tx("Classe")} {txn(cls)} — {txn(label)}</p>
              <div className="grid gap-x-4 sm:grid-cols-2">{chart.accounts.filter((row) => row.number.startsWith(cls)).map((row) => <p key={row.number} className="text-sm"><span className="font-mono">{txn(row.number)}</span> {txn(row.label)}</p>)}</div>
            </div>
          ))}
        </Panel>
      )}
    </AdminPageShell>
  );
}

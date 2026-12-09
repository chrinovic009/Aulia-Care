import { useCallback, useEffect, useState } from "react";
import { Archive, Printer, RefreshCw, UserCheck } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { appLocale, tr, tx, txn } from "../../i18n";

type Person = { id: string; firstName: string; lastName: string; middleName?: string | null; gender?: string | null; dateOfBirth?: string | null };
type Stay = {
  id: string; patientId: string; patient: Person; receivedAt: string; compartment: string | null; conservation: string | null; belongings: string | null; notes: string | null; days: number;
  death: { status: string; certificateNumber: string | null; occurredAt: string | null; causeOfDeath: string | null } | null;
  releasedAt?: string | null; releasedToName?: string | null; releasedToRelation?: string | null; funeralHome?: string | null;
};
type Overview = {
  policy: { dailyRate: number; freeDays: number };
  inMorgue: Stay[]; released: Stay[];
  awaiting: Array<{ id: string; status: string; occurredAt: string | null; certificateNumber: string | null; patient: Person }>;
};

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const name = (person?: Person | null) => (person ? [person.lastName, person.middleName, person.firstName].filter(Boolean).join(" ") : "—");
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }) : "—");

/**
 * Morgue: bodies received after a declared death, conservation and personal
 * effects, release to the family once the death is medically certified, with
 * the fees of the establishment's policy invoiced at release.
 */
export default function Morgue() {
  const { currentUser } = useAuth();
  const isAdmin = ["ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [receive, setReceive] = useState<{ patientId: string; label: string } | null>(null);
  const [receiveForm, setReceiveForm] = useState({ compartment: "", conservation: "Réfrigération", belongings: "", notes: "" });
  const [release, setRelease] = useState<Stay | null>(null);
  const [releaseForm, setReleaseForm] = useState({ releasedToName: "", releasedToRelation: "", releasedToDocument: "", funeralHome: "", notes: "" });
  const [policy, setPolicy] = useState({ dailyRate: "", freeDays: "" });
  const [printing, setPrinting] = useState<Stay | null>(null);

  const load = useCallback(async () => {
    try { setData(await apiFetch<Overview>("/morgue")); setError(null); } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); return false; }
  };
  const post = (path: string, body: unknown, method = "POST") => apiFetch(path, { method, body: JSON.stringify(body) });

  return (
    <AdminPageShell title={tx("Morgue")} subtitle={tx("Réception des corps après déclaration du décès, conservation, effets personnels et remise à la famille après certification médicale.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={15} /> {tx("Actualiser")}</button>}>
      <PageMeta title={tx("Morgue | Aulia Care")} description={tx("Morgue et décès")} />
      <PageBreadcrumb pageTitle={tx("Morgue")} />
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{txn(error)}</p>}
      {message && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{txn(message)}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard icon={<Archive size={18} />} label={tx("Corps en conservation")} value={data?.inMorgue.length ?? 0} tone="blue" />
        <StatCard icon={<UserCheck size={18} />} label={tx("Décès à recevoir")} value={data?.awaiting.length ?? 0} tone="amber" />
        <StatCard icon={<Archive size={18} />} label={tx("Tarif journalier")} value={data ? `${data.policy.dailyRate.toLocaleString(appLocale())} FC` : "—"} hint={data ? tr("{0} jour(s) gratuit(s)", data.policy.freeDays) : undefined} />
      </div>

      <Panel title={tx("Décès déclarés à recevoir")} subtitle={tx("Le corps n’est reçu qu’après déclaration du décès dans le dossier du patient.")}>
        {!data?.awaiting.length ? <p className="text-sm text-slate-500">{tx("Aucun.")}</p> : <ul className="space-y-2 text-sm">{data.awaiting.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
            <span><strong>{txn(name(row.patient))}</strong> {tx("· décès")} {txn(when(row.occurredAt))} · {row.status === "CERTIFIED" ? tr("certifié ({0})", row.certificateNumber) : tx("déclaré, certificat à établir")}</span>
            <button className={btn} onClick={() => setReceive({ patientId: row.patient.id, label: name(row.patient) })}>{tx("Recevoir le corps")}</button>
          </li>
        ))}</ul>}
      </Panel>

      {receive && (
        <Panel title={tr("Réception — {0}", receive.label)}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">{tx("Casier / emplacement")}<input className={input} value={receiveForm.compartment} onChange={(e) => setReceiveForm({ ...receiveForm, compartment: e.target.value })} /></label>
            <label className="text-sm">{tx("Conservation")}<select className={input} value={receiveForm.conservation} onChange={(e) => setReceiveForm({ ...receiveForm, conservation: e.target.value })}>{["Réfrigération", "Formolisation / thanatopraxie", "Sans conservation"].map((item) => <option key={item}>{txn(item)}</option>)}</select></label>
            <label className="text-sm sm:col-span-2">{tx("Inventaire des effets personnels")}<textarea className={`${input} h-20 py-2`} value={receiveForm.belongings} onChange={(e) => setReceiveForm({ ...receiveForm, belongings: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2">{tx("Observations")}<input className={input} value={receiveForm.notes} onChange={(e) => setReceiveForm({ ...receiveForm, notes: e.target.value })} /></label>
          </div>
          <div className="mt-3 flex gap-2"><button className={ghost} onClick={() => setReceive(null)}>{tx("Annuler")}</button><button className={btn} onClick={() => void act(() => post("/morgue/stays", { patientId: receive.patientId, ...receiveForm }), "Corps enregistré à la morgue.").then((ok) => { if (ok) setReceive(null); })}>{tx("Enregistrer la réception")}</button></div>
        </Panel>
      )}

      <Panel title={tx("Corps en conservation")}>
        {!data?.inMorgue.length ? <p className="text-sm text-slate-500">{tx("Aucun corps en conservation.")}</p> : <ul className="space-y-2 text-sm">{data.inMorgue.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
            <span><strong>{txn(name(row.patient))}</strong> {tx("· reçu")} {txn(when(row.receivedAt))} · {txn(row.days)} {tx("jour(s) ·")} {txn(row.compartment) ?? tx("emplacement non noté")} · {txn(row.conservation) ?? ""} · {row.death?.status === "CERTIFIED" ? tr("certificat {0}", row.death.certificateNumber) : <span className="font-semibold text-amber-700">{tx("certificat médical manquant")}</span>}</span>
            <span className="flex gap-2">
              {row.death?.status === "CERTIFIED" && <button className={ghost} onClick={() => setPrinting(row)}><Printer size={14} /> {tx("Certificat")}</button>}
              <button className={btn} disabled={row.death?.status !== "CERTIFIED"} onClick={() => setRelease(row)}>{tx("Remettre à la famille")}</button>
            </span>
          </li>
        ))}</ul>}
      </Panel>

      {release && (
        <Panel title={tr("Remise du corps — {0}", name(release.patient))} subtitle={tx("Identifiez la personne qui reçoit le corps ; les frais de conservation sont facturés selon le tarif de l’établissement.")}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">{tx("Reçu par (nom complet)")}<input className={input} value={releaseForm.releasedToName} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToName: e.target.value })} /></label>
            <label className="text-sm">{tx("Lien avec le défunt")}<input className={input} value={releaseForm.releasedToRelation} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToRelation: e.target.value })} /></label>
            <label className="text-sm">{tx("Pièce d’identité présentée (type)")}<input className={input} placeholder={tx("Carte d’électeur, passeport…")} value={releaseForm.releasedToDocument} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToDocument: e.target.value })} /></label>
            <label className="text-sm">{tx("Pompes funèbres")}<input className={input} value={releaseForm.funeralHome} onChange={(e) => setReleaseForm({ ...releaseForm, funeralHome: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2">{tx("Effets personnels remis / observations")}<input className={input} value={releaseForm.notes} onChange={(e) => setReleaseForm({ ...releaseForm, notes: e.target.value })} /></label>
          </div>
          {data && data.policy.dailyRate > 0 && <p className="mt-2 text-xs text-slate-500">{tx("Frais estimés :")} {Math.max(0, release.days - data.policy.freeDays) * data.policy.dailyRate} {tx("FC (")}{txn(release.days)} {tx("jour(s),")} {txn(data.policy.freeDays)} {tx("gratuit(s)).")}</p>}
          <div className="mt-3 flex gap-2"><button className={ghost} onClick={() => setRelease(null)}>{tx("Annuler")}</button><button className={btn} disabled={!releaseForm.releasedToName.trim() || !releaseForm.releasedToRelation.trim()} onClick={() => void act(() => post(`/morgue/stays/${release.id}/release`, releaseForm), "Corps remis à la famille.").then((ok) => { if (ok) { setRelease(null); setReleaseForm({ releasedToName: "", releasedToRelation: "", releasedToDocument: "", funeralHome: "", notes: "" }); } })}>{tx("Confirmer la remise")}</button></div>
        </Panel>
      )}

      {isAdmin && (
        <Panel title={tx("Tarif de la morgue")}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">{tx("Prix par jour (FC)")}<input className={`${input} w-40`} inputMode="decimal" placeholder={txn(String(data?.policy.dailyRate ?? 0))} value={policy.dailyRate} onChange={(e) => setPolicy({ ...policy, dailyRate: e.target.value })} /></label>
            <label className="text-sm">{tx("Jours gratuits")}<input className={`${input} w-28`} inputMode="numeric" placeholder={txn(String(data?.policy.freeDays ?? 0))} value={policy.freeDays} onChange={(e) => setPolicy({ ...policy, freeDays: e.target.value })} /></label>
            <button className={btn} onClick={() => void act(() => post("/morgue/policy", { dailyRate: Number(policy.dailyRate || data?.policy.dailyRate || 0), freeDays: Number(policy.freeDays || data?.policy.freeDays || 0) }, "PUT"), "Tarif enregistré.")}>{tx("Enregistrer")}</button>
          </div>
        </Panel>
      )}

      <Panel title={tx("Remises des 90 derniers jours")}>
        {!data?.released.length ? <p className="text-sm text-slate-500">{tx("Aucune.")}</p> : <ul className="space-y-1 text-sm">{data.released.map((row) => <li key={row.id}>{txn(when(row.releasedAt))} · <strong>{txn(name(row.patient))}</strong> → {txn(row.releasedToName)} ({txn(row.releasedToRelation)}){row.funeralHome ? ` · ${row.funeralHome}` : ""}</li>)}</ul>}
      </Panel>

      {printing && (
        <><style>{`@media print { body * { visibility: hidden; } #morgue-certificate, #morgue-certificate * { visibility: visible; } #morgue-certificate { position: fixed; inset: 0; padding: 20mm; background: white; } }`}</style>
          <section id="morgue-certificate" className="fixed inset-0 z-[100002] overflow-auto bg-white p-8 text-slate-900">
            <div className="mx-auto max-w-2xl border-2 border-slate-900 p-8">
              <p className="text-center text-xs font-bold uppercase tracking-[.2em]">{tx("Certificat médical de décès — extrait pour la famille")}</p>
              <h2 className="mt-5 text-center text-2xl font-bold">{txn(name(printing.patient))}</h2>
              <dl className="mt-6 grid gap-3 text-sm">
                <div><dt className="font-bold">{tx("N° du certificat")}</dt><dd>{txn(printing.death?.certificateNumber)}</dd></div>
                <div><dt className="font-bold">{tx("Né(e) le")}</dt><dd>{printing.patient.dateOfBirth ? txn(new Date(printing.patient.dateOfBirth).toLocaleDateString(appLocale())) : "—"}</dd></div>
                <div><dt className="font-bold">{tx("Date et heure du décès")}</dt><dd>{txn(when(printing.death?.occurredAt))}</dd></div>
                <div><dt className="font-bold">{tx("Corps conservé depuis le")}</dt><dd>{txn(when(printing.receivedAt))}</dd></div>
              </dl>
              <p className="mt-6 text-xs text-slate-500">{tx("La cause médicale figure sur le certificat complet remis à l’état civil ; cet extrait sert à la remise du corps et aux démarches de la famille.")}</p>
            </div>
            <div className="mx-auto mt-6 flex max-w-2xl justify-end gap-3 print:hidden"><button onClick={() => setPrinting(null)} className="rounded-xl border px-4 py-2 font-semibold">{tx("Fermer")}</button><button onClick={() => window.print()} className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white">{tx("Imprimer")}</button></div>
          </section></>
      )}
    </AdminPageShell>
  );
}

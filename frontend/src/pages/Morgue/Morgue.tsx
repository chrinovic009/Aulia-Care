import { useCallback, useEffect, useState } from "react";
import { Archive, Printer, RefreshCw, UserCheck } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";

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
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—");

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
    <AdminPageShell title="Morgue" subtitle="Réception des corps après déclaration du décès, conservation, effets personnels et remise à la famille après certification médicale."
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={15} /> Actualiser</button>}>
      <PageMeta title="Morgue | Aulia Care" description="Morgue et décès" />
      <PageBreadcrumb pageTitle="Morgue" />
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {message && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard icon={<Archive size={18} />} label="Corps en conservation" value={data?.inMorgue.length ?? 0} tone="blue" />
        <StatCard icon={<UserCheck size={18} />} label="Décès à recevoir" value={data?.awaiting.length ?? 0} tone="amber" />
        <StatCard icon={<Archive size={18} />} label="Tarif journalier" value={data ? `${data.policy.dailyRate.toLocaleString("fr-FR")} FC` : "—"} hint={data ? `${data.policy.freeDays} jour(s) gratuit(s)` : undefined} />
      </div>

      <Panel title="Décès déclarés à recevoir" subtitle="Le corps n’est reçu qu’après déclaration du décès dans le dossier du patient.">
        {!data?.awaiting.length ? <p className="text-sm text-slate-500">Aucun.</p> : <ul className="space-y-2 text-sm">{data.awaiting.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
            <span><strong>{name(row.patient)}</strong> · décès {when(row.occurredAt)} · {row.status === "CERTIFIED" ? `certifié (${row.certificateNumber})` : "déclaré, certificat à établir"}</span>
            <button className={btn} onClick={() => setReceive({ patientId: row.patient.id, label: name(row.patient) })}>Recevoir le corps</button>
          </li>
        ))}</ul>}
      </Panel>

      {receive && (
        <Panel title={`Réception — ${receive.label}`}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Casier / emplacement<input className={input} value={receiveForm.compartment} onChange={(e) => setReceiveForm({ ...receiveForm, compartment: e.target.value })} /></label>
            <label className="text-sm">Conservation<select className={input} value={receiveForm.conservation} onChange={(e) => setReceiveForm({ ...receiveForm, conservation: e.target.value })}>{["Réfrigération", "Formolisation / thanatopraxie", "Sans conservation"].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="text-sm sm:col-span-2">Inventaire des effets personnels<textarea className={`${input} h-20 py-2`} value={receiveForm.belongings} onChange={(e) => setReceiveForm({ ...receiveForm, belongings: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2">Observations<input className={input} value={receiveForm.notes} onChange={(e) => setReceiveForm({ ...receiveForm, notes: e.target.value })} /></label>
          </div>
          <div className="mt-3 flex gap-2"><button className={ghost} onClick={() => setReceive(null)}>Annuler</button><button className={btn} onClick={() => void act(() => post("/morgue/stays", { patientId: receive.patientId, ...receiveForm }), "Corps enregistré à la morgue.").then((ok) => { if (ok) setReceive(null); })}>Enregistrer la réception</button></div>
        </Panel>
      )}

      <Panel title="Corps en conservation">
        {!data?.inMorgue.length ? <p className="text-sm text-slate-500">Aucun corps en conservation.</p> : <ul className="space-y-2 text-sm">{data.inMorgue.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
            <span><strong>{name(row.patient)}</strong> · reçu {when(row.receivedAt)} · {row.days} jour(s) · {row.compartment ?? "emplacement non noté"} · {row.conservation ?? ""} · {row.death?.status === "CERTIFIED" ? `certificat ${row.death.certificateNumber}` : <span className="font-semibold text-amber-700">certificat médical manquant</span>}</span>
            <span className="flex gap-2">
              {row.death?.status === "CERTIFIED" && <button className={ghost} onClick={() => setPrinting(row)}><Printer size={14} /> Certificat</button>}
              <button className={btn} disabled={row.death?.status !== "CERTIFIED"} onClick={() => setRelease(row)}>Remettre à la famille</button>
            </span>
          </li>
        ))}</ul>}
      </Panel>

      {release && (
        <Panel title={`Remise du corps — ${name(release.patient)}`} subtitle="Identifiez la personne qui reçoit le corps ; les frais de conservation sont facturés selon le tarif de l’établissement.">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Reçu par (nom complet)<input className={input} value={releaseForm.releasedToName} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToName: e.target.value })} /></label>
            <label className="text-sm">Lien avec le défunt<input className={input} value={releaseForm.releasedToRelation} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToRelation: e.target.value })} /></label>
            <label className="text-sm">Pièce d’identité présentée (type)<input className={input} placeholder="Carte d’électeur, passeport…" value={releaseForm.releasedToDocument} onChange={(e) => setReleaseForm({ ...releaseForm, releasedToDocument: e.target.value })} /></label>
            <label className="text-sm">Pompes funèbres<input className={input} value={releaseForm.funeralHome} onChange={(e) => setReleaseForm({ ...releaseForm, funeralHome: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2">Effets personnels remis / observations<input className={input} value={releaseForm.notes} onChange={(e) => setReleaseForm({ ...releaseForm, notes: e.target.value })} /></label>
          </div>
          {data && data.policy.dailyRate > 0 && <p className="mt-2 text-xs text-slate-500">Frais estimés : {Math.max(0, release.days - data.policy.freeDays) * data.policy.dailyRate} FC ({release.days} jour(s), {data.policy.freeDays} gratuit(s)).</p>}
          <div className="mt-3 flex gap-2"><button className={ghost} onClick={() => setRelease(null)}>Annuler</button><button className={btn} disabled={!releaseForm.releasedToName.trim() || !releaseForm.releasedToRelation.trim()} onClick={() => void act(() => post(`/morgue/stays/${release.id}/release`, releaseForm), "Corps remis à la famille.").then((ok) => { if (ok) { setRelease(null); setReleaseForm({ releasedToName: "", releasedToRelation: "", releasedToDocument: "", funeralHome: "", notes: "" }); } })}>Confirmer la remise</button></div>
        </Panel>
      )}

      {isAdmin && (
        <Panel title="Tarif de la morgue">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">Prix par jour (FC)<input className={`${input} w-40`} inputMode="decimal" placeholder={String(data?.policy.dailyRate ?? 0)} value={policy.dailyRate} onChange={(e) => setPolicy({ ...policy, dailyRate: e.target.value })} /></label>
            <label className="text-sm">Jours gratuits<input className={`${input} w-28`} inputMode="numeric" placeholder={String(data?.policy.freeDays ?? 0)} value={policy.freeDays} onChange={(e) => setPolicy({ ...policy, freeDays: e.target.value })} /></label>
            <button className={btn} onClick={() => void act(() => post("/morgue/policy", { dailyRate: Number(policy.dailyRate || data?.policy.dailyRate || 0), freeDays: Number(policy.freeDays || data?.policy.freeDays || 0) }, "PUT"), "Tarif enregistré.")}>Enregistrer</button>
          </div>
        </Panel>
      )}

      <Panel title="Remises des 90 derniers jours">
        {!data?.released.length ? <p className="text-sm text-slate-500">Aucune.</p> : <ul className="space-y-1 text-sm">{data.released.map((row) => <li key={row.id}>{when(row.releasedAt)} · <strong>{name(row.patient)}</strong> → {row.releasedToName} ({row.releasedToRelation}){row.funeralHome ? ` · ${row.funeralHome}` : ""}</li>)}</ul>}
      </Panel>

      {printing && (
        <><style>{`@media print { body * { visibility: hidden; } #morgue-certificate, #morgue-certificate * { visibility: visible; } #morgue-certificate { position: fixed; inset: 0; padding: 20mm; background: white; } }`}</style>
          <section id="morgue-certificate" className="fixed inset-0 z-[100002] overflow-auto bg-white p-8 text-slate-900">
            <div className="mx-auto max-w-2xl border-2 border-slate-900 p-8">
              <p className="text-center text-xs font-bold uppercase tracking-[.2em]">Certificat médical de décès — extrait pour la famille</p>
              <h2 className="mt-5 text-center text-2xl font-bold">{name(printing.patient)}</h2>
              <dl className="mt-6 grid gap-3 text-sm">
                <div><dt className="font-bold">N° du certificat</dt><dd>{printing.death?.certificateNumber}</dd></div>
                <div><dt className="font-bold">Né(e) le</dt><dd>{printing.patient.dateOfBirth ? new Date(printing.patient.dateOfBirth).toLocaleDateString("fr-FR") : "—"}</dd></div>
                <div><dt className="font-bold">Date et heure du décès</dt><dd>{when(printing.death?.occurredAt)}</dd></div>
                <div><dt className="font-bold">Corps conservé depuis le</dt><dd>{when(printing.receivedAt)}</dd></div>
              </dl>
              <p className="mt-6 text-xs text-slate-500">La cause médicale figure sur le certificat complet remis à l’état civil ; cet extrait sert à la remise du corps et aux démarches de la famille.</p>
            </div>
            <div className="mx-auto mt-6 flex max-w-2xl justify-end gap-3 print:hidden"><button onClick={() => setPrinting(null)} className="rounded-xl border px-4 py-2 font-semibold">Fermer</button><button onClick={() => window.print()} className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white">Imprimer</button></div>
          </section></>
      )}
    </AdminPageShell>
  );
}

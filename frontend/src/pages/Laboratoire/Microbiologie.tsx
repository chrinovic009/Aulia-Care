import { useCallback, useEffect, useState } from "react";
import { FlaskConical, Microscope, RefreshCw, ShieldAlert } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, errorText, ghost, input, post, when } from "../Logistique/ui";

type Person = { id: string; firstName: string; lastName: string };
type Sus = { antibiotic: string; sir: "S" | "I" | "R"; value: number | null; method: string };
type Isolate = { id: string; organism: string; cfuPerMl: number | null; significant: boolean | null; susceptibility: Sus[] | null; flags: string[] };
type Culture = { id: string; specimenType: string; status: string; directExam: string | null; gramStain: string | null; conclusion: string | null; inoculatedAt: string; patient: Person; isolates: Isolate[]; labRequestItem: { specimenLabel: string | null; labTest: { name: string } } };
type Waiting = { id: string; specimenLabel: string | null; requestedAt: string; labTest: { name: string }; labRequest: { patient: Person } };
type Stats = { isolates: number; flags: Record<string, number>; rates: Array<{ organism: string; antibiotic: string; tested: number; resistant: number; rate: number }> };
const STATUS: Record<string, string> = { EN_CULTURE: "En culture", NEGATIVE: "Lue négative", POSITIVE: "Positive", VALIDE: "Validée" };
const FLAGS: Record<string, string> = { SARM: "SARM", BLSE_SUSPECTEE: "BLSE suspectée", RESISTANCE_CARBAPENEMES: "Résistance carbapénèmes", ERV: "ERV" };

/** Paillasse de microbiologie : cultures, germes, antibiogrammes, validation biologique, résistances locales. */
export default function Microbiologie() {
  const { currentUser } = useAuth();
  const role = currentUser?.primaryRole ?? "";
  const lab = ["LAB_TECHNICIAN", "LAB_MANAGER"].includes(role);
  const [ref, setRef] = useState<{ specimens: string[]; antibiotics: string[] } | null>(null);
  const [bench, setBench] = useState<{ waiting: Waiting[]; cultures: Culture[] } | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [starting, setStarting] = useState<Waiting | null>(null);
  const [startForm, setStartForm] = useState({ specimenType: "URINES", directExam: "", gramStain: "" });
  const [isolateFor, setIsolateFor] = useState<Culture | null>(null);
  const [organism, setOrganism] = useState("");
  const [cfu, setCfu] = useState("");
  const [sir, setSir] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const [r, b, s] = await Promise.all([apiFetch("/microbiology/reference"), apiFetch("/microbiology/bench"), apiFetch("/microbiology/statistics")]); setRef(r); setBench(b); setStats(s); setError(null); } catch (caught) { setError(errorText(caught, "Chargement impossible.")); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); return false; } };

  return (
    <AdminPageShell title="Microbiologie" subtitle="Mise en culture, lecture, identification, numération et antibiogramme ; bactéries multirésistantes signalées à l’hygiène ; validation biologique par un autre biologiste ; taux de résistance locaux pour guider les antibiotiques." actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title="Microbiologie" description="Cultures et antibiogrammes" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard icon={<FlaskConical size={18} />} label="Échantillons à mettre en culture" value={bench?.waiting.length ?? 0} />
        <StatCard icon={<Microscope size={18} />} tone="blue" label="Cultures en cours" value={bench?.cultures.filter((c) => c.status !== "VALIDE").length ?? 0} />
        <StatCard icon={<ShieldAlert size={18} />} tone="red" label="BMR (12 mois)" value={Object.values(stats?.flags ?? {}).reduce((a, b) => a + b, 0)} hint={Object.entries(stats?.flags ?? {}).map(([k, v]) => `${FLAGS[k] ?? k} ${v}`).join(" · ")} />
        <StatCard icon={<Microscope size={18} />} label="Isolats validés (12 mois)" value={stats?.isolates ?? 0} />
      </div>
      {lab && bench && bench.waiting.length > 0 && (
        <Panel title="À mettre en culture">
          {bench.waiting.map((w) => <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0"><span><b>{w.labRequest.patient.lastName} {w.labRequest.patient.firstName}</b> · {w.labTest.name} · {w.specimenLabel ?? "sans étiquette"} · {when(w.requestedAt)}</span><button className={ghost} onClick={() => setStarting(w)}>Ensemencer</button></div>)}
          {starting && ref && (
            <div className="mt-3 grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700">
              <select className={input} value={startForm.specimenType} onChange={(e) => setStartForm({ ...startForm, specimenType: e.target.value })}>{ref.specimens.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ").toLowerCase()}</option>)}</select>
              <input className={input} placeholder="Examen direct (cytologie)" value={startForm.directExam} onChange={(e) => setStartForm({ ...startForm, directExam: e.target.value })} />
              <input className={input} placeholder="Coloration de Gram" value={startForm.gramStain} onChange={(e) => setStartForm({ ...startForm, gramStain: e.target.value })} />
              <button className={btn} onClick={() => void act(() => post("/microbiology/cultures", { ...startForm, labRequestItemId: starting.id }), "Culture ensemencée.").then((ok) => ok && setStarting(null))}>Ensemencer {starting.specimenLabel ?? ""}</button>
            </div>
          )}
        </Panel>
      )}
      <Panel title="Cultures">
        {bench?.cultures.map((c) => (
          <div key={c.id} className="mb-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <div className="flex flex-wrap justify-between gap-2"><b>{c.patient.lastName} {c.patient.firstName} · {c.labRequestItem.labTest.name} · {c.specimenType.toLowerCase()}</b><span>{STATUS[c.status] ?? c.status} · {when(c.inoculatedAt)}</span></div>
            {(c.directExam || c.gramStain) && <p className="text-xs text-slate-500">{[c.directExam, c.gramStain].filter(Boolean).join(" · ")}</p>}
            {c.isolates.map((i) => (
              <div key={i.id} className="mt-2">
                <p><b>{i.organism}</b>{i.cfuPerMl !== null ? ` · ${i.cfuPerMl.toLocaleString("fr-FR")} UFC/mL` : ""}{i.significant === false ? " · non significatif" : ""} {i.flags.map((f) => <span key={f} className="ml-1 rounded bg-red-100 px-1.5 text-xs font-semibold text-red-700">{FLAGS[f] ?? f}</span>)}</p>
                <div className="mt-1 flex flex-wrap gap-1">{(i.susceptibility ?? []).map((s) => <span key={s.antibiotic} className={`rounded px-1.5 text-xs ${s.sir === "R" ? "bg-red-100 text-red-700" : s.sir === "I" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{s.antibiotic} {s.sir}</span>)}</div>
              </div>
            ))}
            {c.conclusion && <p className="mt-1"><b>Conclusion :</b> {c.conclusion}</p>}
            {lab && c.status !== "VALIDE" && (
              <div className="mt-2 flex flex-wrap gap-2">
                {c.status === "EN_CULTURE" && <button className={ghost} onClick={() => { const conclusion = window.prompt("Conclusion (culture négative) :", "Culture stérile après 48 h."); if (conclusion !== null) void act(() => post(`/microbiology/cultures/${c.id}/read`, { result: "NEGATIVE", conclusion }), "Lecture négative enregistrée."); }}>Lue négative</button>}
                {c.status !== "NEGATIVE" && <button className={ghost} onClick={() => { setIsolateFor(c); setOrganism(""); setCfu(""); setSir({}); }}>Ajouter un germe et son antibiogramme</button>}
                {role === "LAB_MANAGER" && c.status !== "EN_CULTURE" && <button className={btn} onClick={() => { const conclusion = window.prompt("Conclusion biologique :", c.conclusion ?? ""); if (conclusion) void act(() => post(`/microbiology/cultures/${c.id}/validate`, { conclusion }), "Résultat validé et transmis au prescripteur."); }}>Valider</button>}
              </div>
            )}
            {isolateFor?.id === c.id && ref && (
              <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className={input} placeholder="Germe identifié (ex. Escherichia coli)" value={organism} onChange={(e) => setOrganism(e.target.value)} />
                  <input className={input} type="number" placeholder="Numération (UFC/mL)" value={cfu} onChange={(e) => setCfu(e.target.value)} />
                </div>
                <p className="mt-2 text-xs text-slate-500">Antibiogramme : cliquez S, I ou R selon votre lecture (référentiel CA-SFM/EUCAST du laboratoire).</p>
                <div className="mt-1 grid gap-1 sm:grid-cols-3">{ref.antibiotics.map((ab) => (
                  <div key={ab} className="flex items-center justify-between gap-1 text-xs"><span>{ab}</span><span className="flex gap-0.5">{["S", "I", "R"].map((v) => <button key={v} className={`rounded border px-1.5 ${sir[ab] === v ? (v === "R" ? "bg-red-600 text-white" : v === "I" ? "bg-amber-500 text-white" : "bg-emerald-600 text-white") : ""}`} onClick={() => setSir({ ...sir, [ab]: sir[ab] === v ? "" : v })}>{v}</button>)}</span></div>
                ))}</div>
                <button className={`${btn} mt-2`} disabled={!organism} onClick={() => void act(() => post(`/microbiology/cultures/${c.id}/isolates`, { organism, cfuPerMl: cfu ? Number(cfu) : undefined, susceptibility: Object.entries(sir).filter(([, v]) => v).map(([antibiotic, v]) => ({ antibiotic, sir: v, method: "DISQUE" })) }), "Germe enregistré.").then((ok) => ok && setIsolateFor(null))}>Enregistrer</button>
              </div>
            )}
          </div>
        ))}
      </Panel>
      {stats && stats.rates.length > 0 && (
        <Panel title="Résistances locales (premier isolat par patient, 12 mois)" subtitle="À utiliser pour choisir un antibiotique probabiliste ; au-delà de 20 % de résistance, évitez-le en première intention.">
          <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Germe</th><th>Antibiotique</th><th>Testés</th><th>Résistance (I+R)</th></tr></thead>
            <tbody>{stats.rates.map((r) => <tr key={`${r.organism}-${r.antibiotic}`} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1">{r.organism}</td><td>{r.antibiotic}</td><td>{r.tested}</td><td className={r.rate > 20 ? "font-semibold text-red-600" : ""}>{r.rate} %</td></tr>)}</tbody></table>
        </Panel>
      )}
    </AdminPageShell>
  );
}

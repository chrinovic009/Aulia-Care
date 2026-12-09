import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ClipboardList, Clock, RefreshCw, Search } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { fetchEpisode, fetchMyUnits, fetchWorklist, patientName, PRIORITY_RANK, recordCareEvent, type CarePriority, type CareTask, type Worklist } from "../../api/careWorkflow";
import { fetchMyServiceRounds, type CareSchedule } from "../../api/careRounds";
import { finishWorkflow, startWorkflow } from "../../config/workflowTimer";
import { Badge, Button, Card, Dialog, Empty } from "../Unites/ui";
import DictationButton from "../../components/form/DictationButton";
import { appLocale, tr, tx, txn } from "../../i18n";

type Item = { id: string; patientId: string; patient: string; title: string; detail?: string; dueAt: string | null; priority: CarePriority; source: string; link: string };
const CLOSED = new Set(["COMPLETED", "CANCELLED", "ENTERED_IN_ERROR"]);
const RANK_OF = (item: Item, now: number) => (item.dueAt && Date.parse(item.dueAt) < now ? -1 : PRIORITY_RANK[item.priority]);
const when = (iso: string) => new Date(iso).toLocaleString(appLocale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const late = (iso: string | null, now: number) => (iso && Date.parse(iso) < now ? Math.round((now - Date.parse(iso)) / 60_000) : 0);

/**
 * One prioritised work list per professional, across their units: tasks and
 * rounds grouped by patient, urgent and late first. A task never disappears
 * because it is old: it stays until it is done or cancelled.
 */
export default function MaListeDeTravail() {
  const [worklists, setWorklists] = useState<Worklist[]>([]);
  const [rounds, setRounds] = useState<CareSchedule[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [handover, setHandover] = useState(false);
  const [now, setNow] = useState(Date.now());
  const load = useCallback(async () => {
    try {
      const units = await fetchMyUnits();
      setWorklists(await Promise.all(units.filter((item) => item.careUnit.active !== false).map((item) => fetchWorklist(item.careUnit.id))));
      setRounds(((await fetchMyServiceRounds().catch(() => [])) as CareSchedule[]).filter((round) => round.active));
      setNow(Date.now()); setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(timer); }, [load]);

  const items = useMemo<Item[]>(() => [
    ...worklists.flatMap((worklist) => worklist.tasks.filter((task: CareTask) => !CLOSED.has(task.status) && task.patient).map((task) => ({
      id: `t-${task.id}`, patientId: task.patient!.id, patient: patientName(task.patient), title: task.title, detail: task.request ? `Demande : ${task.request.label}` : task.description ?? undefined,
      dueAt: task.dueAt ?? null, priority: task.priority, source: worklist.unit.name, link: `/unites/${worklist.unit.id}?onglet=tasks`,
    }))),
    ...rounds.filter((round) => round.nextDueAt).map((round) => ({
      id: `r-${round.id}`, patientId: round.patientId, patient: round.patientName, title: round.title, detail: round.instructions ?? undefined,
      dueAt: round.nextDueAt, priority: (round.late > 0 ? "URGENT" : "ROUTINE") as CarePriority, source: "Tournée", link: "/nurse/rounds",
    })),
  ], [worklists, rounds]);

  const groups = useMemo(() => {
    const filter = query.trim().toLowerCase();
    const map = new Map<string, Item[]>();
    for (const item of items) if (!filter || `${item.patient} ${item.title}`.toLowerCase().includes(filter)) map.set(item.patientId, [...(map.get(item.patientId) ?? []), item]);
    return [...map.entries()].map(([patientId, list]) => ({ patientId, patient: list[0].patient, list: list.sort((a, b) => RANK_OF(a, now) - RANK_OF(b, now) || String(a.dueAt).localeCompare(String(b.dueAt))) }))
      .sort((a, b) => RANK_OF(a.list[0], now) - RANK_OF(b.list[0], now) || String(a.list[0].dueAt).localeCompare(String(b.list[0].dueAt)));
  }, [items, query, now]);
  const overdue = items.filter((item) => late(item.dueAt, now) > 0).length;
  const urgent = items.filter((item) => ["STAT", "ASAP", "URGENT"].includes(item.priority)).length;

  return (
    <section className="space-y-4 p-4 sm:p-6">
      <PageMeta title={tx("Ma liste de travail | Aulia Care")} description={tx("Liste de travail priorisée")} />
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-white/[0.03]">
        <div>
          <h1 className="text-2xl font-bold text-aulia-navy dark:text-white">{tx("Ma liste de travail")}</h1>
          <p className="mt-1 text-sm text-slate-500">{tx("Tâches et tournées de toutes vos unités, regroupées par patient : en retard et urgentes d’abord.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button tone="secondary" onClick={() => void load()}><RefreshCw size={14} className="mr-1 inline" />{tx("Actualiser")}</Button>
          <Button onClick={() => setHandover(true)}>{tx("Préparer la relève")}</Button>
        </div>
      </header>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 dark:bg-slate-800"><ClipboardList size={14} /> {items.length} {tx("à faire ·")} {groups.length} {tx("patient(s)")}</span>
        {overdue > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 font-semibold text-rose-700"><Clock size={14} /> {txn(overdue)} {tx("en retard")}</span>}
        {urgent > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-800"><AlertTriangle size={14} /> {txn(urgent)} {tx("urgente(s)")}</span>}
        <label className="ml-auto flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900"><Search size={14} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx("Patient ou tâche…")} className="h-9 bg-transparent text-sm outline-none" /></label>
      </div>
      {!groups.length ? <Empty>{tx("Rien à faire pour l’instant.")}</Empty> : groups.map((group) => (
        <Card key={group.patientId} title={txn(group.patient)}>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{group.list.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                {late(item.dueAt, now) > 0 ? <Badge tone="red">{tx("en retard de")} {late(item.dueAt, now) >= 60 ? `${Math.floor(late(item.dueAt, now) / 60)} h` : tr("{0} min", late(item.dueAt, now))}</Badge> : item.dueAt ? <Badge>{txn(when(item.dueAt))}</Badge> : null}
                {["STAT", "ASAP", "URGENT"].includes(item.priority) && <Badge tone="amber">{item.priority === "STAT" ? tx("immédiate") : tx("urgente")}</Badge>}
                {" "}<strong>{txn(item.title)}</strong>{item.detail ? <span className="text-slate-500"> · {txn(item.detail)}</span> : null}
                <span className="text-xs text-slate-400"> · {txn(item.source)}</span>
              </span>
              <Link to={item.link} className="text-sm font-semibold text-aulia-teal">{tx("Ouvrir →")}</Link>
            </li>
          ))}</ul>
        </Card>
      ))}
      {handover && <HandoverDialog worklists={worklists} openItems={items} onClose={() => setHandover(false)} />}
    </section>
  );
}

/**
 * Prepares the hand-off from what was documented during the shift (events,
 * open tasks, alerts per patient). The professional reviews, completes and
 * validates; it is then recorded as a transmission on each episode.
 */
function HandoverDialog({ worklists, openItems, onClose }: { worklists: Worklist[]; openItems: Item[]; onClose: () => void }) {
  const [hours, setHours] = useState(12);
  const [drafts, setDrafts] = useState<Array<{ episodeId: string; unitId: string; patient: string; text: string; include: boolean }> | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => { startWorkflow("HANDOVER"); return () => finishWorkflow("CANCELLED", "HANDOVER"); }, []);
  useEffect(() => {
    const since = Date.now() - hours * 3_600_000;
    const episodes = worklists.flatMap((worklist) => worklist.episodes.map((episode) => ({ episode, unitId: worklist.unit.id }))).slice(0, 40);
    setDrafts(null);
    void Promise.all(episodes.map(async ({ episode, unitId }) => {
      const detail = await fetchEpisode(episode.id).catch(() => null);
      const events = (detail?.events ?? []).filter((event) => Date.parse(event.occurredAt) >= since && !event.correctsEventId && event.type !== "HANDOVER_NOTE");
      const tasks = openItems.filter((item) => item.patientId === episode.patientId);
      const lines = [
        `Motif : ${episode.reason ?? "—"}${episode.stage ? ` · étape : ${episode.stage}` : ""}`,
        ...events.slice(-12).map((event) => `• ${new Date(event.occurredAt).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" })} ${event.summary.slice(0, 140)}`),
        tasks.length ? `Reste à faire : ${tasks.map((item) => item.title).join(" ; ")}` : "Reste à faire : rien d’ouvert.",
      ];
      return { episodeId: episode.id, unitId, patient: patientName(episode.patient), text: lines.join("\n"), include: events.length > 0 || tasks.length > 0 };
    })).then(setDrafts);
  }, [worklists, openItems, hours]);
  const validate = async () => {
    if (!drafts) return;
    setSaving(true);
    try {
      const chosen = drafts.filter((draft) => draft.include && draft.text.trim());
      for (const draft of chosen) await recordCareEvent({ careUnitId: draft.unitId, episodeId: draft.episodeId, type: "HANDOVER_NOTE", summary: draft.text.trim().slice(0, 1900), payload: { text: draft.text.trim(), periodHours: hours } }, `Relève · ${draft.patient}`);
      finishWorkflow("SAVED", "HANDOVER");
      setDone(`Relève validée pour ${chosen.length} patient(s) : elle apparaît dans le dossier de chacun.`);
    } catch { /* reported globally */ } finally { setSaving(false); }
  };
  return (
    <Dialog title={tx("Préparer la relève")} onClose={onClose} wide>
      {done ? <div className="space-y-3"><p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(done)}</p><Button onClick={onClose}>{tx("Fermer")}</Button></div> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">{tx("Depuis")}
            <select className="rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-700 dark:bg-slate-900" value={hours} onChange={(e) => setHours(Number(e.target.value))}>{[6, 8, 12, 24].map((value) => <option key={value} value={value}>{txn(value)} {tx("h")}</option>)}</select>
            <span className="text-xs text-slate-500">{tx("Préparée depuis ce qui a été documenté : relisez, complétez ce qui n’a pas été saisi, puis validez.")}</span>
          </div>
          {!drafts ? <Empty>{tx("Préparation…")}</Empty> : !drafts.length ? <Empty>{tx("Aucun patient dans vos unités.")}</Empty> : (
            <ul className="max-h-[60vh] space-y-3 overflow-y-auto">{drafts.map((draft, index) => (
              <li key={draft.episodeId} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={draft.include} onChange={() => setDrafts(drafts.map((item, position) => position === index ? { ...item, include: !item.include } : item))} />{txn(draft.patient)}</label><DictationButton value={draft.text} onChange={(next) => setDrafts(drafts.map((item, position) => position === index ? { ...item, text: next } : item))} /></div>
                <textarea className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700 dark:bg-slate-950" rows={Math.min(10, draft.text.split("\n").length + 1)} value={draft.text} onChange={(e) => setDrafts(drafts.map((item, position) => position === index ? { ...item, text: e.target.value } : item))} />
              </li>
            ))}</ul>
          )}
          <div className="flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button><Button disabled={saving || !drafts?.some((draft) => draft.include)} onClick={() => void validate()}>{tx("Valider la relève")}</Button></div>
        </div>
      )}
    </Dialog>
  );
}

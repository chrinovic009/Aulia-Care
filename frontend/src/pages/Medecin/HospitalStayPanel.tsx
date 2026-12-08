import { useCallback, useEffect, useState } from "react";
import { BedDouble, CalendarClock, Check, ClipboardList, DoorOpen, Repeat, Square, Timer } from "lucide-react";
import {
  createCareTask, createStaySchedule, dischargeStay, fetchStayBilling, fetchStayPlan, intervalLabel, money, ROUND_INTERVALS, stopSchedule,
  type CareSchedule, type StayBilling,
} from "../../api/careRounds";
import { invoiceStatusLabel } from "../../api/antenatal";

const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const time = (value: string | null) => (value ? new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—");
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const PRESETS = ["Constantes (TA, pouls, température, SpO2)", "Glycémie capillaire", "Diurèse", "Évaluation de la douleur", "Pansement", "Retournement (prévention d’escarres)"];

/**
 * The physician's view of a stay in progress: what it costs (room price,
 * nights, invoices sent to the cashier), the care plan (one care or a care
 * repeated every N hours, shown in the nurses' rounds) and the discharge.
 */
export default function HospitalStayPanel({ stayId, onChanged }: { stayId: string; onChanged: () => void }) {
  const [billing, setBilling] = useState<StayBilling | null>(null);
  const [plan, setPlan] = useState<CareSchedule[]>([]);
  const [mode, setMode] = useState<"repeat" | "once">("repeat");
  const [form, setForm] = useState({ title: "", instructions: "", interval: 240, startsAt: localInput(new Date()), days: "" });
  const [discharge, setDischarge] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const load = useCallback(async () => {
    const [nextBilling, nextPlan] = await Promise.all([fetchStayBilling(stayId).catch(() => null), fetchStayPlan(stayId).catch(() => [])]);
    setBilling(nextBilling);
    setPlan(nextPlan);
  }, [stayId]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ text: success });
      await load();
      onChanged();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Action impossible.", error: true });
    } finally {
      setBusy(false);
    }
  };

  const addCare = () => {
    const startsAt = new Date(form.startsAt);
    if (mode === "once") {
      return run(() => createCareTask(stayId, { title: form.title.trim(), instructions: form.instructions.trim() || undefined, dueAt: startsAt.toISOString() }), "Soin planifié : il apparaît dans la tournée des infirmiers.");
    }
    const days = Number(form.days);
    return run(() => createStaySchedule(stayId, {
      title: form.title.trim(), instructions: form.instructions.trim() || undefined, intervalMinutes: form.interval, startsAt: startsAt.toISOString(),
      endsAt: days > 0 ? new Date(startsAt.getTime() + days * 86_400_000).toISOString() : undefined,
    }), `Soin programmé toutes les ${intervalLabel(form.interval)} : chaque échéance apparaît dans la tournée des infirmiers.`).then(() => setForm((current) => ({ ...current, title: "", instructions: "" })));
  };

  const active = plan.filter((item) => item.active);
  const ended = plan.filter((item) => !item.active).slice(0, 5);

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-blue-100 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{message.text}</p>}

      <section>
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><BedDouble size={16} className="text-blue-600" /> Facturation du séjour</p>
        {!billing ? <p className="mt-2 text-xs text-slate-500">Chargement…</p> : (
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950"><p className="text-xs text-slate-500">Chambre · prix par nuit</p><p className="mt-1 text-sm font-semibold">{billing.room ? `${billing.room.name || billing.room.number}${billing.room.bed ? ` · lit ${billing.room.bed}` : ""}` : "—"}</p><p className={`text-sm ${billing.dailyRate ? "text-slate-700 dark:text-slate-200" : "font-semibold text-amber-700"}`}>{billing.dailyRate ? money(billing.dailyRate) : "Prix non fixé par l’administration"}</p></div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950"><p className="text-xs text-slate-500">Nuits passées</p><p className="mt-1 text-xl font-semibold tabular-nums">{billing.nightsSoFar}</p><p className="text-xs text-slate-500">{billing.billedNights} déjà facturée(s)</p></div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950"><p className="text-xs text-slate-500">À facturer à la sortie</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(billing.unbilledAmount)}</p><p className="text-xs text-slate-500">Facture intermédiaire chaque 7 nuits</p></div>
            {billing.charges.length > 0 && (
              <ul className="space-y-1 sm:col-span-3">
                {billing.charges.map((charge) => <li key={charge.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"><span>{charge.kind === "INTERIM" ? "Intermédiaire" : "Sortie"} · {charge.nights} nuit(s) · {time(charge.fromAt)} → {time(charge.toAt)}</span><span className="font-semibold">{money(charge.amount)} · {charge.invoiceStatus ? invoiceStatusLabel(charge.invoiceStatus) : "—"}</span></li>)}
              </ul>
            )}
          </div>
        )}
      </section>

      <section>
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><ClipboardList size={16} className="text-blue-600" /> Plan de soins</p>
        <ul className="mt-2 space-y-2">
          {active.map((item) => (
            <li key={item.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white"><Repeat size={13} className="mr-1 inline text-blue-600" />{item.title} · toutes les {intervalLabel(item.intervalMinutes)}</p>
                  <p className="text-xs text-slate-500">Prochaine : {time(item.nextDueAt)}{item.endsAt ? ` · jusqu’au ${time(item.endsAt)}` : " · jusqu’à la sortie"}{item.late ? <span className="ml-1 font-semibold text-rose-600">· {item.late} en retard</span> : null}</p>
                  {item.instructions && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{item.instructions}</p>}
                </div>
                <button type="button" disabled={busy} onClick={() => void run(() => stopSchedule(item.id, "Arrêté par le médecin"), "Soin arrêté.")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700"><Square size={12} /> Arrêter</button>
              </div>
              {item.records.length > 0 && <p className="mt-2 text-xs text-slate-500">Dernières : {item.records.slice(0, 3).map((record) => `${time(record.dueAt)} ${record.status === "DONE" ? "✓" : record.status === "PROBLEM" ? "⚠" : "✗"} ${record.by}`).join(" · ")}</p>}
            </li>
          ))}
          {!active.length && <li className="rounded-lg bg-slate-50 px-3 py-3 text-xs text-slate-500 dark:bg-slate-950">Aucun soin programmé : la tournée des infirmiers reste vide pour ce patient.</li>}
          {ended.map((item) => <li key={item.id} className="px-1 text-xs text-slate-400">Terminé · {item.title} ({intervalLabel(item.intervalMinutes)}){item.stopReason ? ` — ${item.stopReason}` : ""}</li>)}
        </ul>

        <div className="mt-3 space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button type="button" onClick={() => setMode("repeat")} className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${mode === "repeat" ? "bg-blue-600 text-white" : "text-slate-600"}`}><Timer size={13} /> À répéter</button>
            <button type="button" onClick={() => setMode("once")} className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${mode === "once" ? "bg-blue-600 text-white" : "text-slate-600"}`}><CalendarClock size={13} /> Une fois</button>
          </div>
          <input list={`care-presets-${stayId}`} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Soin (ex. Constantes, Glycémie capillaire…)" className={field} />
          <datalist id={`care-presets-${stayId}`}>{PRESETS.map((item) => <option key={item} value={item} />)}</datalist>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs text-slate-500">{mode === "repeat" ? "Premier soin" : "À faire le"}<input type="datetime-local" value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} className={`${field} mt-1`} /></label>
            {mode === "repeat" && <label className="text-xs text-slate-500">Toutes les<select value={form.interval} onChange={(event) => setForm((current) => ({ ...current, interval: Number(event.target.value) }))} className={`${field} mt-1`}>{ROUND_INTERVALS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
            {mode === "repeat" && <label className="text-xs text-slate-500">Pendant (jours)<input type="number" min={1} max={60} value={form.days} onChange={(event) => setForm((current) => ({ ...current, days: event.target.value }))} placeholder="Jusqu’à la sortie" className={`${field} mt-1`} /></label>}
          </div>
          <textarea value={form.instructions} onChange={(event) => setForm((current) => ({ ...current, instructions: event.target.value }))} rows={2} maxLength={1000} placeholder="Consignes pour l’infirmier (valeurs d’alerte, quand prévenir…)" className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" />
          <button type="button" disabled={busy || form.title.trim().length < 2} onClick={() => void addCare()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"><Check size={15} /> {mode === "repeat" ? "Programmer le soin" : "Planifier le soin"}</button>
        </div>
      </section>

      <section className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-500/30 dark:bg-amber-500/5">
        <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-100"><DoorOpen size={16} /> Sortie du patient</p>
        <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">La sortie libère le lit, arrête le plan de soins et envoie à la caisse le solde des nuits non encore facturées.</p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input value={discharge} onChange={(event) => setDischarge(event.target.value)} maxLength={500} placeholder="Motif de sortie (guérison, transfert, contre avis…)" className={field} />
          <button type="button" disabled={busy || discharge.trim().length < 3} onClick={() => void run(() => dischargeStay(stayId, discharge.trim()), "Sortie enregistrée : le solde du séjour est à la caisse.")} className="shrink-0 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Faire sortir</button>
        </div>
      </section>
    </div>
  );
}

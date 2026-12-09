import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck2, CalendarPlus, Clock3, Phone, Search, X } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { fetchDoctorVisiblePatients, formatDoctorPatientName, type DoctorPatient } from "../../api/doctor";
import { bookAppointment, cancelMyAppointment, fetchMyAppointments, type PhysicianAppointment } from "../../api/physicianAppointments";
import { appLocale, tx, txn } from "../../i18n";

const field = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const STATUS: Record<PhysicianAppointment["status"], [string, string]> = {
  SCHEDULED: ["En attente", "bg-amber-50 text-amber-800"], CONFIRMED: ["Confirmé", "bg-emerald-50 text-emerald-700"], CHECKED_IN: ["Arrivé", "bg-sky-50 text-sky-700"],
  COMPLETED: ["Effectué", "bg-slate-100 text-slate-600"], CANCELLED: ["Annulé", "bg-rose-50 text-rose-700"], NO_SHOW: ["Absent", "bg-slate-100 text-slate-500"],
};
const tomorrowAt = (hour: number) => { const date = new Date(); date.setDate(date.getDate() + 1); date.setHours(hour, 0, 0, 0); return date; };
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const dayLabel = (value: string) => new Date(value).toLocaleDateString(appLocale(), { weekday: "long", day: "numeric", month: "long" });
const patientName = (patient: PhysicianAppointment["patient"]) => [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ");

/**
 * The physician's appointments: book one with a patient (a follow-up, a
 * result to give), confirmed at once and shown to the reception and in the
 * patient's portal; see the coming ones day by day; cancel one.
 */
export default function RendezVousMedecin() {
  const [appointments, setAppointments] = useState<PhysicianAppointment[]>([]);
  const [patients, setPatients] = useState<DoctorPatient[]>([]);
  const [query, setQuery] = useState("");
  const [patient, setPatient] = useState<DoctorPatient | null>(null);
  const [form, setForm] = useState({ at: localInput(tomorrowAt(9)), duration: 30, reason: "" });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetchMyAppointments().then(setAppointments).catch(() => setAppointments([])), []);
  useEffect(() => { void load(); fetchDoctorVisiblePatients().then(setPatients).catch(() => setPatients([])); }, [load]);

  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    return patients.filter((item) => `${formatDoctorPatientName(item)} ${item.phone ?? ""}`.toLowerCase().includes(text)).slice(0, 8);
  }, [patients, query]);

  const days = useMemo(() => {
    const map = new Map<string, PhysicianAppointment[]>();
    for (const item of appointments) {
      const key = new Date(item.scheduledAt).toDateString();
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.values()];
  }, [appointments]);

  const book = async () => {
    if (!patient) return;
    setBusy(true);
    setMessage(null);
    try {
      await bookAppointment({ patientId: patient.id, scheduledAt: new Date(form.at).toISOString(), durationMinutes: form.duration, reason: form.reason.trim() || undefined });
      setMessage({ text: `Rendez-vous confirmé avec ${formatDoctorPatientName(patient)} : la réception le voit et le patient est prévenu dans son espace.` });
      setPatient(null);
      setQuery("");
      setForm((current) => ({ ...current, reason: "" }));
      await load();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Rendez-vous impossible.", error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <PageMeta title={tx("Mes rendez-vous | Aulia Care")} description={tx("Rendez-vous pris par le médecin avec ses patients.")} />
      <section className="rounded-3xl bg-gradient-to-br from-blue-700 via-blue-600 to-sky-500 p-6 text-white shadow-lg sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-white/75">{tx("Espace médecin")}</p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{tx("Mes rendez-vous")}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/85">{tx("Fixez un rendez-vous avec un de vos patients : il est confirmé tout de suite, la réception le voit et le patient est prévenu. Les demandes des patients passent toujours par la réception.")}</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="space-y-4">
          {!days.length && <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">{tx("Aucun rendez-vous à venir.")}</p>}
          {days.map((items) => (
            <div key={items[0].id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="mb-3 text-sm font-semibold capitalize text-slate-700 dark:text-slate-200">{txn(dayLabel(items[0].scheduledAt))}</p>
              <ul className="space-y-2">
                {items.map((item) => {
                  const [label, tone] = STATUS[item.status] ?? [item.status, "bg-slate-100 text-slate-600"];
                  const open = !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(item.status);
                  return (
                    <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-sm font-semibold tabular-nums text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"><Clock3 size={14} />{txn(new Date(item.scheduledAt).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" }))}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{txn(patientName(item.patient))}</p>
                        <p className="truncate text-xs text-slate-500">{txn(item.reason) || tx("Rendez-vous")} · {txn(item.durationMinutes)} {tx("min")}{item.patient.phone ? <span className="ml-1 inline-flex items-center gap-0.5"><Phone size={11} />{txn(item.patient.phone)}</span> : null}</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{txn(label)}</span>
                      {open && <button type="button" onClick={() => void cancelMyAppointment(item.id).then(load).catch((error: unknown) => setMessage({ text: error instanceof Error ? error.message : "Annulation impossible.", error: true }))} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700" title={tx("Annuler")}><X size={15} /></button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>

        <aside className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-24">
          <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><CalendarPlus size={18} className="text-blue-600" /> {tx("Nouveau rendez-vous")}</p>
          {message && <p className={`rounded-xl px-3 py-2 text-sm ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{txn(message.text)}</p>}
          {patient ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-blue-50 px-3 py-2.5 dark:bg-blue-500/10">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{txn(formatDoctorPatientName(patient))}</span>
              <button type="button" onClick={() => setPatient(null)} className="text-xs font-semibold text-blue-700">{tx("Changer")}</button>
            </div>
          ) : (
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-3.5 text-slate-400" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tx("Patient (nom ou téléphone)")} className={`${field} pl-9`} />
              {matches.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-950">
                  {matches.map((item) => <li key={item.id}><button type="button" onClick={() => { setPatient(item); setQuery(""); }} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-900">{txn(formatDoctorPatientName(item))}</button></li>)}
                </ul>
              )}
            </div>
          )}
          <label className="block text-xs text-slate-500">{tx("Date et heure")}<input type="datetime-local" value={form.at} onChange={(event) => setForm((current) => ({ ...current, at: event.target.value }))} className={`${field} mt-1`} /></label>
          <label className="block text-xs text-slate-500">{tx("Durée")}<select value={form.duration} onChange={(event) => setForm((current) => ({ ...current, duration: Number(event.target.value) }))} className={`${field} mt-1`}>{[15, 20, 30, 45, 60, 90].map((value) => <option key={value} value={value}>{txn(value)} {tx("min")}</option>)}</select></label>
          <label className="block text-xs text-slate-500">{tx("Motif")}<input value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} maxLength={300} placeholder={tx("Ex. Contrôle, résultats d’examens")} className={`${field} mt-1`} /></label>
          <button type="button" disabled={!patient || busy} onClick={() => void book()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><CalendarCheck2 size={16} /> {tx("Confirmer le rendez-vous")}</button>
        </aside>
      </div>
    </div>
  );
}

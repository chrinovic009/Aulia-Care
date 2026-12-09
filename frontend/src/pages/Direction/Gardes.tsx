import { useCallback, useEffect, useState } from "react";
import { PhoneCall, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { btn, errorText, ghost, input, when } from "../Logistique/ui";
import { hasRole, useAuth } from "../../context/AuthContext";
import {
  cancelOnCallShift, createOnCallLine, createOnCallShift, fetchCandidates, fetchOnCallGaps, fetchOnCallLines, fetchOnCallNow, fetchOnCallPlanning, fetchOnCallReference, setOnCallLineActive,
  type Candidate, type OnCallLine, type OnCallNow, type OnCallShift,
} from "../../api/hospitalFlows";
import { tx, txn } from "../../i18n";

const ROLE_LABELS: Record<string, string> = { PHYSICIAN: "Médecin", SURGEON: "Chirurgien", ANESTHESIOLOGIST: "Anesthésiste", MIDWIFE: "Sage-femme", RADIOLOGIST: "Radiologue", LAB_MANAGER: "Biologiste", PHARMACIST: "Pharmacien" };
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const at = (hours: number, dayOffset = 0) => { const date = new Date(); date.setDate(date.getDate() + dayOffset); date.setHours(hours, 0, 0, 0); return date; };

/**
 * Medical on-call roster: who answers now (with a phone number), the planning
 * of the coming days, uncovered periods, and the director's planning tools.
 * Early-warning alerts and urgent requests reach the on-call clinician.
 */
export default function Gardes() {
  const { currentUser } = useAuth();
  const manager = hasRole(currentUser, "MEDICAL_DIRECTOR") || ["ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [now, setNow] = useState<OnCallNow[]>([]);
  const [planning, setPlanning] = useState<OnCallShift[]>([]);
  const [gaps, setGaps] = useState<Array<{ line: { id: string; name: string }; gaps: Array<{ start: string; end: string }> }>>([]);
  const [lines, setLines] = useState<OnCallLine[]>([]);
  const [kinds, setKinds] = useState<Record<string, string>>({});
  const [roles, setRoles] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [lineForm, setLineForm] = useState({ name: "", kind: "GARDE", roles: ["PHYSICIAN"] as string[] });
  const [shift, setShift] = useState({ lineId: "", userId: "", startsAt: localInput(at(18)), endsAt: localInput(at(8, 1)), contactPhone: "" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const from = new Date(); const to = new Date(from.getTime() + 7 * 86_400_000);
      const [nextNow, nextPlanning, nextGaps, nextLines] = await Promise.all([fetchOnCallNow(), fetchOnCallPlanning(from.toISOString(), to.toISOString()), fetchOnCallGaps(7), fetchOnCallLines()]);
      setNow(nextNow); setPlanning(nextPlanning); setGaps(nextGaps); setLines(nextLines); setError(null);
    } catch (caught) { setError(errorText(caught, "Planning de garde indisponible.")); }
  }, []);
  useEffect(() => { void load(); fetchOnCallReference().then((ref) => { setKinds(ref.kinds); setRoles(ref.roles); }).catch(() => undefined); }, [load]);
  useEffect(() => { if (manager && shift.lineId) fetchCandidates(shift.lineId).then(setCandidates).catch(() => setCandidates([])); else setCandidates([]); }, [manager, shift.lineId]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); setMessage(null); return false; }
  };

  return (
    <AdminPageShell title={tx("Gardes et astreintes")} subtitle={tx("Qui répond la nuit, le week-end et en urgence. Les alertes NEWS2 et les urgences sont transmises au médecin de garde.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Gardes et astreintes")} description={tx("Tableau de garde médical")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}

      <Panel title={tx("De garde maintenant")}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {now.map((item) => (
            <div key={item.line.id} className={`rounded-lg border p-3 ${item.onCall.length ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/60"}`}>
              <p className="text-sm font-semibold">{txn(item.line.name)}</p>
              <p className="text-xs text-slate-500">{txn(item.line.kindLabel)}</p>
              {item.onCall.map((person) => <p key={person.shiftId} className="mt-2 text-sm"><PhoneCall size={13} className="mr-1 inline" /><b>{txn(person.name)}</b>{person.specialty ? ` · ${person.specialty}` : ""}<br /><span className="text-xs">{txn(person.phone) ?? tx("pas de téléphone")} {tx("· jusqu’à")} {txn(when(person.until))}</span></p>)}
              {!item.onCall.length && <p className="mt-2 text-sm font-semibold text-rose-700">{tx("Personne de garde")}</p>}
            </div>
          ))}
          {!now.length && <p className="text-sm text-slate-500">{tx("Aucune ligne de garde n’est définie.")}</p>}
        </div>
      </Panel>

      {gaps.some((item) => item.gaps.length) && (
        <Panel title={tx("Périodes non couvertes (7 jours)")}>
          <ul className="space-y-1 text-sm">{gaps.flatMap((item) => item.gaps.map((gap) => <li key={`${item.line.id}-${gap.start}`} className="text-rose-700">{txn(item.line.name)} : {txn(when(gap.start))} → {txn(when(gap.end))}</li>))}</ul>
        </Panel>
      )}

      <Panel title={tx("Planning des 7 prochains jours")}>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {planning.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><b>{txn(item.line.name)}</b> · {txn(item.person?.displayName) ?? "—"} · {txn(when(item.startsAt))} → {txn(when(item.endsAt))}{item.contactPhone ? ` · ${item.contactPhone}` : ""}</span>
              {manager && <button className={ghost} onClick={() => { const reason = window.prompt(tx("Motif de l’annulation"))?.trim(); if (reason) void act(() => cancelOnCallShift(item.id, reason), "Garde annulée."); }}>{tx("Annuler")}</button>}
            </li>
          ))}
          {!planning.length && <li className="py-2 text-slate-500">{tx("Aucune garde planifiée.")}</li>}
        </ul>
      </Panel>

      {manager && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={tx("Planifier une garde")} subtitle={tx("Une personne ne peut pas être de garde deux fois en même temps, ni pendant un congé approuvé.")}>
            <div className="grid gap-2">
              <select className={input} value={shift.lineId} onChange={(event) => setShift({ ...shift, lineId: event.target.value, userId: "" })}><option value="">{tx("Ligne de garde…")}</option>{lines.filter((line) => line.active).map((line) => <option key={line.id} value={line.id}>{txn(line.name)}</option>)}</select>
              <select className={input} value={shift.userId} onChange={(event) => setShift({ ...shift, userId: event.target.value, contactPhone: candidates.find((item) => item.id === event.target.value)?.phone ?? shift.contactPhone })}><option value="">{tx("Professionnel…")}</option>{candidates.map((item) => <option key={item.id} value={item.id}>{txn(item.displayName)}{item.specialty ? ` · ${item.specialty}` : ""}</option>)}</select>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-500">{tx("Début")}<input type="datetime-local" className={input} value={shift.startsAt} onChange={(event) => setShift({ ...shift, startsAt: event.target.value })} /></label>
                <label className="text-xs text-slate-500">{tx("Fin")}<input type="datetime-local" className={input} value={shift.endsAt} onChange={(event) => setShift({ ...shift, endsAt: event.target.value })} /></label>
              </div>
              <input className={input} placeholder={tx("Téléphone joignable pendant la garde")} value={shift.contactPhone} onChange={(event) => setShift({ ...shift, contactPhone: event.target.value })} />
              <button className={btn} disabled={!shift.lineId || !shift.userId} onClick={() => void act(() => createOnCallShift({ ...shift, startsAt: new Date(shift.startsAt).toISOString(), endsAt: new Date(shift.endsAt).toISOString(), contactPhone: shift.contactPhone || undefined }), "Garde planifiée.")}>{tx("Planifier")}</button>
            </div>
          </Panel>
          <Panel title={tx("Lignes de garde")} subtitle={tx("Ex. « Médecine — garde sur place », « Chirurgie — astreinte ».")}>
            <ul className="mb-3 space-y-1 text-sm">{lines.map((line) => <li key={line.id} className="flex items-center justify-between gap-2"><span className={line.active ? "" : "text-slate-400 line-through"}>{txn(line.name)} · {txn(kinds[line.kind]) ?? txn(line.kind)} · {txn(line.roles.map((role) => ROLE_LABELS[role] ?? role).join(", "))}</span><button className={ghost} onClick={() => void act(() => setOnCallLineActive(line.id, !line.active), line.active ? "Ligne désactivée." : "Ligne réactivée.")}>{line.active ? tx("Désactiver") : tx("Réactiver")}</button></li>)}</ul>
            <div className="grid gap-2">
              <input className={input} placeholder={tx("Nom de la ligne")} value={lineForm.name} onChange={(event) => setLineForm({ ...lineForm, name: event.target.value })} />
              <select className={input} value={lineForm.kind} onChange={(event) => setLineForm({ ...lineForm, kind: event.target.value })}>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}</select>
              <div className="flex flex-wrap gap-3 text-xs">{roles.map((role) => <label key={role} className="flex items-center gap-1"><input type="checkbox" checked={lineForm.roles.includes(role)} onChange={(event) => setLineForm({ ...lineForm, roles: event.target.checked ? [...lineForm.roles, role] : lineForm.roles.filter((item) => item !== role) })} />{txn(ROLE_LABELS[role]) ?? txn(role)}</label>)}</div>
              <button className={btn} disabled={lineForm.name.trim().length < 3 || !lineForm.roles.length} onClick={() => void act(() => createOnCallLine(lineForm), "Ligne de garde créée.").then((ok) => ok && setLineForm({ name: "", kind: "GARDE", roles: ["PHYSICIAN"] }))}>{tx("Créer la ligne")}</button>
            </div>
          </Panel>
        </div>
      )}
    </AdminPageShell>
  );
}

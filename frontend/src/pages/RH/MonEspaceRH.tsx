import { useCallback, useEffect, useState } from "react";
import { hrApi, type Colleague, type DeductionRule, type MySpace } from "../../api/hr";
import { refreshNavBadges } from "../../layout/useNavBadges";
import { Badge, Button, Card, dateTime, day, errorText, Field, inputClass, LEAVE_STATUS, Modal, money, monthLabel, Notice, PAY_STATE, REPLACEMENT_STATUS, Stat } from "./ui";
import { appLocale, tr, tx, txn } from "../../i18n";

/**
 * Each employee's HR space: leave balance, leave requests and events
 * (bereavement, illness…), replacements asked by or of them, their lateness
 * of the month and their payslips.
 */
export default function MonEspaceRH() {
  const [space, setSpace] = useState<MySpace | null>(null);
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "leave" | "replacement">(null);
  const load = useCallback(() => {
    setError(null);
    hrApi.me().then(setSpace).catch((reason) => setError(errorText(reason, "Votre espace RH n’a pas pu être chargé.")));
  }, []);
  useEffect(() => { load(); hrApi.colleagues().then(setColleagues).catch(() => setColleagues([])); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => {
    try { setError(null); await work(); setNotice(done); load(); refreshNavBadges(); } catch (reason) { setError(errorText(reason, "Action impossible.")); }
  };

  return (
    <section className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-aulia-teal">{tx("Ressources humaines")}</p>
          <h1 className="text-2xl font-bold text-aulia-navy dark:text-white">{tx("Mon espace RH")}</h1>
          {space && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{txn(space.employee.name)}{space.employee.position ? ` · ${space.employee.position}` : ""}{space.employee.hireDate ? tr(" · depuis le {0}", day(space.employee.hireDate)) : ""}</p>}
        </div>
        {space && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog("leave")}>{tx("Demander un congé / signaler un événement")}</Button>
            <Button tone="secondary" onClick={() => setDialog("replacement")}>{tx("Demander un remplacement")}</Button>
          </div>
        )}
      </header>
      {error && <Notice tone="error">{txn(error)}</Notice>}
      {notice && <Notice tone="success">{txn(notice)}</Notice>}
      {!space && !error && <p className="text-sm text-slate-500">{tx("Chargement…")}</p>}
      {space && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={tr("Congé annuel restant {0}", space.balance.year)} value={`${space.balance.remaining} j`} tone={space.balance.remaining <= 0 ? "border-amber-300" : ""} />
            <Stat label={tx("Acquis / pris / en attente")} value={`${space.balance.acquired} / ${space.balance.taken} / ${space.balance.pending} j`} />
            <Stat label={tr("Retards ({0})", space.attendance ? monthLabel(space.attendance.month) : "ce mois")} value={space.attendance ? `${space.attendance.lateCount} · ${space.attendance.lateDuration}` : "—"} tone={space.attendance?.lateCount ? "border-amber-300" : ""} />
            <Stat label={tx("Absences du mois")} value={String(space.attendance?.absences.length ?? 0)} />
          </div>

          <Card title={tx("Mes demandes de congé et événements")}>
            {space.leaves.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucune demande.")}</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Motif")}</th><th>{tx("Période")}</th><th>{tx("Jours")}</th><th>{tx("État")}</th><th>{tx("Décision")}</th><th /></tr></thead>
                <tbody>{space.leaves.map((leave) => (
                  <tr key={leave.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2"><span className="font-medium">{txn(leave.typeLabel)}</span>{leave.reason && <span className="block text-xs text-slate-500">{txn(leave.reason)}</span>}</td>
                    <td>{txn(day(leave.startDate))} → {txn(day(leave.endDate))}</td>
                    <td>{txn(leave.days) ?? "—"}{leave.deductsBalance ? tx(" (solde)") : ""}</td>
                    <td><Badge tone={LEAVE_STATUS[leave.status]?.tone}>{txn(LEAVE_STATUS[leave.status]?.label) ?? txn(leave.status)}</Badge></td>
                    <td className="text-xs text-slate-500">{txn(leave.decisionNote) ?? (leave.decidedAt ? txn(day(leave.decidedAt)) : "")}</td>
                    <td className="text-right">{leave.status === "PENDING" && <Button small tone="secondary" onClick={() => act(() => hrApi.cancelLeave(leave.id), "Demande annulée.")}>{tx("Annuler")}</Button>}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title={tx("On me demande de remplacer")}>
              {space.replacementsAskedOfMe.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucune demande.")}</p> : space.replacementsAskedOfMe.map((row) => (
                <div key={row.id} className="mb-3 rounded-xl border border-slate-200 p-3 text-sm last:mb-0 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{txn(row.colleague)}</span><Badge tone={REPLACEMENT_STATUS[row.status]?.tone}>{txn(REPLACEMENT_STATUS[row.status]?.label) ?? txn(row.status)}</Badge></div>
                  <p className="text-slate-600 dark:text-slate-300">{txn(dateTime(row.startAt))} → {txn(dateTime(row.endAt))}</p>
                  {row.reason && <p className="text-xs text-slate-500">{txn(row.reason)}</p>}
                  {row.status === "PENDING_COLLEAGUE" && (
                    <div className="mt-2 flex gap-2">
                      <Button small onClick={() => act(() => hrApi.respondReplacement(row.id, true), "Vous avez accepté : l’administration doit valider.")}>{tx("Accepter")}</Button>
                      <Button small tone="secondary" onClick={() => { const note = window.prompt(tx("Motif du refus (facultatif)")) ?? undefined; void act(() => hrApi.respondReplacement(row.id, false, note), "Demande refusée."); }}>{tx("Refuser")}</Button>
                    </div>
                  )}
                </div>
              ))}
            </Card>
            <Card title={tx("Mes demandes de remplacement")}>
              {space.replacementsAsked.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucune demande.")}</p> : space.replacementsAsked.map((row) => (
                <div key={row.id} className="mb-3 rounded-xl border border-slate-200 p-3 text-sm last:mb-0 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{tx("Par")} {txn(row.colleague)}</span><Badge tone={REPLACEMENT_STATUS[row.status]?.tone}>{txn(REPLACEMENT_STATUS[row.status]?.label) ?? txn(row.status)}</Badge></div>
                  <p className="text-slate-600 dark:text-slate-300">{txn(dateTime(row.startAt))} → {txn(dateTime(row.endAt))}</p>
                  {(row.colleagueNote || row.decisionNote) && <p className="text-xs text-slate-500">{txn(row.decisionNote) ?? txn(row.colleagueNote)}</p>}
                  {["PENDING_COLLEAGUE", "PENDING_ADMIN"].includes(row.status) && <div className="mt-2"><Button small tone="secondary" onClick={() => act(() => hrApi.cancelReplacement(row.id), "Demande annulée.")}>{tx("Annuler")}</Button></div>}
                </div>
              ))}
            </Card>
          </div>

          {space.attendance && (
            <Card title={tr("Mes retards et absences — {0}", monthLabel(space.attendance.month))}>
              {space.attendance.lateEntries.length === 0 && space.attendance.absences.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucun retard ni absence ce mois-ci.")}</p> : (
                <ul className="space-y-1 text-sm">
                  {space.attendance.lateEntries.map((entry) => (
                    <li key={entry.attendanceId} className="flex flex-wrap justify-between gap-2"><span>{txn(day(entry.date))} {tx(": prévu")} {txn(dateTime(entry.plannedStartAt).split(" ")[1])}{tx(", arrivé")} {txn(dateTime(entry.clockInAt).split(" ")[1])}</span><span className="font-semibold">{txn(entry.duration)} {tx("de retard")}{entry.justified ? tx(" (justifié)") : ""}</span></li>
                  ))}
                  {space.attendance.absences.map((absence) => (
                    <li key={`a-${absence.date}`} className="flex flex-wrap justify-between gap-2"><span>{txn(day(absence.date))} {tx(": absence")}</span><span className="font-semibold">{absence.justified ? tx("justifiée") : tx("non justifiée")}</span></li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {space.deductionRule && <DeductionExplainer rule={space.deductionRule} />}
          <Card title={tx("Mes fiches de paie")}>
            {space.payslips.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucune paie pour l’instant.")}</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Mois")}</th><th>{tx("Brut")}</th><th>{tx("Retenues et primes")}</th><th>{tx("Net")}</th><th>{tx("État")}</th></tr></thead>
                <tbody>{space.payslips.map((slip) => {
                  const lines = slip.appliedLines ?? slip.proposedLines;
                  return (
                    <tr key={slip.id} className="border-t border-slate-100 align-top dark:border-slate-800">
                      <td className="py-2 capitalize">{txn(monthLabel(slip.month))}</td>
                      <td>{txn(money(slip.gross, slip.currency))}</td>
                      <td className="text-xs">{lines.length === 0 ? "—" : lines.map((line, index) => <span key={index} className="block">{txn(line.label)} : {txn(money(line.amount, slip.currency))}</span>)}{slip.state !== "PAID" && lines.length > 0 && <span className="block text-slate-500">{tx("(proposé, fixé au paiement)")}</span>}</td>
                      <td className="font-semibold">{txn(money(slip.state === "PAID" ? slip.net : slip.proposedNet, slip.currency))}</td>
                      <td><Badge tone={PAY_STATE[slip.state].tone}>{txn(PAY_STATE[slip.state].label)}</Badge>{slip.paidAt && <span className="block text-xs text-slate-500">{tx("le")} {txn(day(slip.paidAt))}</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
          </Card>
        </>
      )}
      {dialog === "leave" && space && <LeaveDialog space={space} colleagues={colleagues} onClose={() => setDialog(null)} onDone={(message) => { setDialog(null); setNotice(message); load(); }} />}
      {dialog === "replacement" && <ReplacementDialog colleagues={colleagues} onClose={() => setDialog(null)} onDone={(message) => { setDialog(null); setNotice(message); load(); }} />}
    </section>
  );
}

function LeaveDialog({ space, colleagues, onClose, onDone }: { space: MySpace; colleagues: Colleague[]; onClose: () => void; onDone: (message: string) => void }) {
  const [form, setForm] = useState({ type: "ANNUAL", startDate: "", endDate: "", reason: "", replacementEmployeeId: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const type = space.leaveTypes.find((item) => item.code === form.type);
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      await hrApi.requestLeave({ type: form.type, startDate: form.startDate, endDate: form.endDate || form.startDate, reason: form.reason || undefined, replacementEmployeeId: form.replacementEmployeeId || undefined });
      onDone("Demande envoyée à l’administration.");
    } catch (reason) { setError(errorText(reason, "Demande impossible.")); } finally { setSaving(false); }
  };
  return (
    <Modal title={tx("Demander un congé ou signaler un événement")} onClose={onClose}>
      <Field label={tx("Motif")}>
        <select className={inputClass} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {space.leaveTypes.map((item) => <option key={item.code} value={item.code}>{txn(item.label)}</option>)}
        </select>
      </Field>
      {type?.deductsBalance && <Notice>{tx("Solde disponible :")} {txn(space.balance.remaining)} {tx("jour(s) ouvrable(s).")}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx("Du")}><input type="date" className={inputClass} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label={tx("Au (inclus)")}><input type="date" className={inputClass} value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
      </div>
      <Field label={form.type === "ANNUAL" ? tx("Commentaire (facultatif)") : tx("Précisions (obligatoire)")} hint={tx("Ex. : décès d’un proche, certificat médical, mariage…")}>
        <textarea className={inputClass} rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Field>
      <Field label={tx("Collègue proposé pour me remplacer (facultatif)")} hint={tx("Il devra accepter, puis l’administration validera.")}>
        <select className={inputClass} value={form.replacementEmployeeId} onChange={(e) => setForm({ ...form, replacementEmployeeId: e.target.value })}>
          <option value="">{tx("— Aucun —")}</option>
          {colleagues.map((colleague) => <option key={colleague.id} value={colleague.id}>{txn(colleague.name)}{colleague.position ? ` · ${colleague.position}` : ""}</option>)}
        </select>
      </Field>
      {error && <Notice tone="error">{txn(error)}</Notice>}
      <div className="flex justify-end gap-2"><Button tone="secondary" onClick={onClose}>{tx("Annuler")}</Button><Button onClick={submit} disabled={saving || !form.startDate}>{tx("Envoyer la demande")}</Button></div>
    </Modal>
  );
}

function ReplacementDialog({ colleagues, onClose, onDone }: { colleagues: Colleague[]; onClose: () => void; onDone: (message: string) => void }) {
  const [form, setForm] = useState({ replacerId: "", startAt: "", endAt: "", reason: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      await hrApi.requestReplacement({ replacerId: form.replacerId, startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString(), reason: form.reason });
      onDone("Demande envoyée à votre collègue.");
    } catch (reason) { setError(errorText(reason, "Demande impossible.")); } finally { setSaving(false); }
  };
  return (
    <Modal title={tx("Demander un remplacement")} onClose={onClose}>
      <Field label={tx("Collègue")}>
        <select className={inputClass} value={form.replacerId} onChange={(e) => setForm({ ...form, replacerId: e.target.value })}>
          <option value="">{tx("— Choisir —")}</option>
          {colleagues.map((colleague) => <option key={colleague.id} value={colleague.id}>{txn(colleague.name)}{colleague.position ? ` · ${colleague.position}` : ""}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx("Début")}><input type="datetime-local" className={inputClass} value={form.startAt} onChange={(e) => setForm({ ...form, startAt: e.target.value })} /></Field>
        <Field label={tx("Fin")}><input type="datetime-local" className={inputClass} value={form.endAt} onChange={(e) => setForm({ ...form, endAt: e.target.value })} /></Field>
      </div>
      <Field label={tx("Motif")}><textarea className={inputClass} rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      {error && <Notice tone="error">{txn(error)}</Notice>}
      <div className="flex justify-end gap-2"><Button tone="secondary" onClick={onClose}>{tx("Annuler")}</Button><Button onClick={submit} disabled={saving || !form.replacerId || !form.startAt || !form.endAt || !form.reason.trim()}>{tx("Envoyer")}</Button></div>
    </Modal>
  );
}

const amount = (value: number | null, currency: string) => (value === null ? "—" : `${value.toLocaleString(appLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`);

/** How lateness and absences are deducted from the pay, with the figures of the month so far. */
function DeductionExplainer({ rule }: { rule: DeductionRule }) {
  return (
    <Card title={tx("Comment sont calculées les retenues")}>
      <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
        {!rule.approved && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">{tx("Les retenues pour retard et absence ne sont pas encore appliquées dans votre établissement.")}</p>}
        {rule.salary === null ? <p>{tx("Votre salaire n’est pas encore enregistré : le calcul s’affichera dès qu’il le sera.")}</p> : (
          <>
            <p>{tx("Votre salaire mensuel :")} <strong>{txn(amount(rule.salary, rule.currency))}</strong> {tx("pour")} {txn(rule.monthlyWorkingHours)} {tx("h de travail par mois.")}</p>
            <p>{tx("Une minute de travail vaut donc")} <strong>{txn(amount(rule.perMinute, rule.currency))}</strong> {tx("(salaire ÷")} {txn(rule.monthlyWorkingHours)} {tx("h ÷ 60) et une journée")} <strong>{txn(amount(rule.perDay, rule.currency))}</strong> {tx("(salaire ÷")} {txn(rule.workingDaysPerMonth)} {tx("jours).")}</p>
          </>
        )}
        <ul className="list-disc space-y-1 pl-5">
          <li>{tx("Vous avez")} <strong>{txn(rule.graceMinutes)} {tx("minutes")}</strong> {tx("de tolérance après l’heure prévue. Au-delà,")} <strong>{tx("tout le retard")}</strong> {tx("est retenu, minute par minute, depuis l’heure prévue.")}</li>
          <li>{tx("Une absence non justifiée retire une journée de salaire.")}</li>
          <li>{tx("Un retard ou une absence justifié par l’administration n’est jamais retenu.")}</li>
        </ul>
        {rule.salary !== null && (
          <div className="grid gap-2 sm:grid-cols-2">
            <p className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">{tx("Ce mois-ci :")} <strong>{txn(rule.lateMinutes)} {tx("min")}</strong> {tx("de retard non justifié ×")} {txn(amount(rule.perMinute, rule.currency))} = <strong>{txn(amount(rule.lateAmount, rule.currency))}</strong></p>
            <p className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">{tx("Ce mois-ci :")} <strong>{txn(rule.absentDays)} {tx("j")}</strong> {tx("d’absence non justifiée ×")} {txn(amount(rule.perDay, rule.currency))} = <strong>{txn(amount(rule.absenceAmount, rule.currency))}</strong></p>
          </div>
        )}
        <p className="text-xs text-slate-500">{tx("Montants indicatifs du mois en cours ; la fiche de paie validée par la finance fait foi.")}</p>
      </div>
    </Card>
  );
}

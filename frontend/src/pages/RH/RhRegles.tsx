import { useEffect, useState } from "react";
import { hrApi, type HrPolicy } from "../../api/hr";
import { Button, Card, errorText, Field, inputClass, Notice } from "./ui";
import { appLocale, tr, tx, txn } from "../../i18n";

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

/** HR rules of the establishment: pay date, lateness tolerance, deduction bases and leave entitlement. */
export default function RhRegles() {
  const [policy, setPolicy] = useState<HrPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { hrApi.policy().then(setPolicy).catch((reason) => setError(errorText(reason, "Règles indisponibles."))); }, []);
  if (!policy) return error ? <Notice tone="error">{txn(error)}</Notice> : <p className="text-sm text-slate-500">{tx("Chargement…")}</p>;
  const set = (patch: Partial<HrPolicy>) => setPolicy({ ...policy, ...patch });
  const number = (key: keyof HrPolicy, label: string, hint: string, step = "1") => (
    <Field label={txn(label)} hint={txn(hint)}><input type="number" step={step} className={inputClass} disabled={!policy.canEdit} value={String(policy[key])} onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<HrPolicy>)} /></Field>
  );
  const save = async () => {
    try {
      const { canEdit: _canEdit, attendanceDeductionsApproved, deductionsApprovedAt: _at, deductionsApprovedBy: _by, ...rest } = policy;
      setPolicy(await hrApi.savePolicy({ ...rest, approveAttendanceDeductions: attendanceDeductionsApproved }));
      setNotice("Règles enregistrées."); setError(null);
    } catch (reason) { setError(errorText(reason, "Enregistrement impossible.")); }
  };
  return (
    <Card title={tx("Règles RH de l’établissement")}>
      <div className="grid gap-4 md:grid-cols-2">
        {txn(number("payDay", "Jour de paie", "Jour du mois suivant où la paie est due ; au-delà, elle est en retard."))}
        {txn(number("lateGraceMinutes", "Tolérance de retard (minutes)", "En deçà, l’arrivée n’est pas comptée en retard."))}
        {txn(number("monthlyWorkingHours", "Heures de travail par mois", "Base du taux horaire des retenues pour retard.", "0.5"))}
        {txn(number("workingDaysPerMonth", "Jours de travail par mois", "Base du taux journalier des retenues pour absence."))}
        {txn(number("leaveDaysPerMonth", "Congé acquis par mois de service (jours)", "Code du travail (RDC) : au moins 1 jour ouvrable par mois.", "0.5"))}
        {txn(number("seniorityBonusYears", "Ancienneté pour 1 jour de congé en plus (années)", "0 pour désactiver."))}
      </div>
      <div className="mt-4">
        <p className="mb-1 text-sm font-medium text-slate-600 dark:text-slate-300">{tx("Jours travaillés (horaire de jour permanent)")}</p>
        <div className="flex flex-wrap gap-2">{DAYS.map((label, index) => {
          const value = index + 1;
          const on = policy.workWeekDays.includes(value);
          return <button key={label} type="button" disabled={!policy.canEdit} onClick={() => set({ workWeekDays: on ? policy.workWeekDays.filter((dayValue) => dayValue !== value) : [...policy.workWeekDays, value].sort() })} className={`rounded-lg px-3 py-1.5 text-sm ${on ? "bg-aulia-teal text-white" : "border border-slate-300 text-slate-600"}`}>{txn(label)}</button>;
        })}</div>
      </div>
      <div className="mt-6 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <label className="flex items-start gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
          <input type="checkbox" className="mt-1" disabled={!policy.canEdit} checked={policy.attendanceDeductionsApproved} onChange={(e) => set({ attendanceDeductionsApproved: e.target.checked })} />
          <span>{tx("Retenir les retards et absences non justifiées sur la paie")}</span>
        </label>
        <p className="mt-1 text-xs text-slate-500">{tx("Désactivé par défaut. Ces retenues ne s’appliquent qu’après approbation, avec leur base écrite. Modifier la tolérance ou les bases de calcul annule l’approbation.")}</p>
        {policy.attendanceDeductionsApproved && (
          <div className="mt-3">
            <Field label={tx("Base écrite des retenues")} hint={tx("Contrat, règlement intérieur ou avis juridique (au moins 10 caractères).")}>
              <textarea className={inputClass} rows={2} disabled={!policy.canEdit} value={policy.deductionsLegalBasis ?? ""} onChange={(e) => set({ deductionsLegalBasis: e.target.value })} />
            </Field>
          </div>
        )}
        {policy.deductionsApprovedAt && <p className="mt-2 text-xs text-slate-500">{tx("Approuvé le")} {txn(new Date(policy.deductionsApprovedAt).toLocaleString(appLocale()))}{policy.deductionsApprovedBy ? tr(" par {0}", policy.deductionsApprovedBy) : ""}.</p>}
      </div>
      {error && <div className="mt-4"><Notice tone="error">{txn(error)}</Notice></div>}
      {notice && <div className="mt-4"><Notice tone="success">{txn(notice)}</Notice></div>}
      {policy.canEdit && <div className="mt-4 flex justify-end"><Button onClick={save}>{tx("Enregistrer")}</Button></div>}
    </Card>
  );
}

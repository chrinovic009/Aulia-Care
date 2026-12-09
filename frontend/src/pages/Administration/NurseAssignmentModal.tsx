import { useEffect, useMemo, useState } from "react";
import { Loader2, Stethoscope, X } from "lucide-react";
import {
  fetchNurseAssignments,
  fetchNursingCatalogue,
  saveNurseAssignment,
  type NursingCatalogue,
  type NursingServiceCode,
} from "../../api/nursing";
import { tx, txn } from "../../i18n";

const fieldClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

const toLocalInput = (value: string | null | undefined) => {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

function ServiceSelect({ catalogue, value, onChange, placeholder, exclude, onlyCare }: {
  catalogue: NursingCatalogue;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  exclude?: string;
  onlyCare?: boolean;
}) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={fieldClass}>
      <option value="">{txn(placeholder)}</option>
      {catalogue.families.filter((family) => !onlyCare || family.code !== "MANAGEMENT").map((family) => (
        <optgroup key={family.code} label={txn(family.label)}>
          {catalogue.services.filter((service) => service.family === family.code && service.code !== exclude).map((service) => (
            <option key={service.code} value={service.code}>{txn(service.label)}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/**
 * Administration: the service of a nurse (one main service, an optional
 * temporary reinforcement, the service led by a head nurse).
 */
export default function NurseAssignmentModal({ userId, name, onClose, onSaved }: {
  userId: string;
  name: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [catalogue, setCatalogue] = useState<NursingCatalogue | null>(null);
  const [primary, setPrimary] = useState("");
  const [reinforcement, setReinforcement] = useState("");
  const [until, setUntil] = useState("");
  const [supervised, setSupervised] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchNursingCatalogue(), fetchNurseAssignments()])
      .then(([nextCatalogue, team]) => {
        setCatalogue(nextCatalogue);
        const current = team.find((member) => member.id === userId)?.assignment;
        setPrimary(current?.primaryService ?? "");
        setReinforcement(current?.reinforcementService ?? "");
        setUntil(toLocalInput(current?.reinforcementUntil));
        setSupervised(current?.supervisedService ?? "");
      })
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Chargement impossible."))
      .finally(() => setLoading(false));
  }, [userId]);

  const primaryDefinition = useMemo(() => catalogue?.services.find((service) => service.code === primary), [catalogue, primary]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveNurseAssignment(userId, {
        primaryService: (primary || null) as NursingServiceCode | null,
        reinforcementService: (reinforcement || null) as NursingServiceCode | null,
        reinforcementUntil: reinforcement && until ? new Date(until).toISOString() : null,
        supervisedService: primary === "HEAD_NURSE" ? ((supervised || null) as NursingServiceCode | null) : null,
      });
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="nurse-assignment-title">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-100 dark:bg-teal-500/10 dark:text-teal-200 dark:ring-teal-500/20"><Stethoscope size={20} /></span>
            <div>
              <h2 id="nurse-assignment-title" className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Service infirmier")}</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">{txn(name)}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={tx("Fermer")}><X size={18} /></button>
        </div>

        {loading || !catalogue ? (
          <p className="mt-8 flex items-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" /> {tx("Chargement…")}</p>
        ) : (
          <div className="mt-6 space-y-5">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{tx("Service principal")}</span>
              <ServiceSelect catalogue={catalogue} value={primary} onChange={(value) => { setPrimary(value); if (value === reinforcement) setReinforcement(""); }} placeholder={tx("Aucun service (à attribuer)")} />
              {primaryDefinition && <span className="mt-1.5 block text-xs text-slate-500">{txn(primaryDefinition.description)}</span>}
            </label>

            {primary === "HEAD_NURSE" && (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{tx("Service dirigé")}</span>
                <ServiceSelect catalogue={catalogue} value={supervised} onChange={setSupervised} placeholder={tx("Choisir le service qu’il dirige")} onlyCare />
              </label>
            )}

            {primary && (
              <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{tx("Renfort temporaire")} <span className="font-normal text-slate-400">{tx("(facultatif)")}</span></p>
                <p className="mt-0.5 text-xs text-slate-500">{tx("Par exemple : renfort aux urgences ce week-end. L’accès au service s’arrête seul à la date de fin.")}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <ServiceSelect catalogue={catalogue} value={reinforcement} onChange={setReinforcement} placeholder={tx("Pas de renfort")} exclude={primary} onlyCare />
                  <input type="datetime-local" value={until} onChange={(event) => setUntil(event.target.value)} disabled={!reinforcement} className={`${fieldClass} disabled:opacity-50`} aria-label={tx("Fin du renfort")} />
                </div>
              </div>
            )}

            {error && <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{tx("Annuler")}</button>
              <button type="button" onClick={save} disabled={saving || (primary === "HEAD_NURSE" && !supervised) || (Boolean(reinforcement) && !until)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-aulia-teal px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-aulia-teal/90 disabled:cursor-not-allowed disabled:opacity-50">
                {saving && <Loader2 size={15} className="animate-spin" />}{tx("Enregistrer")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

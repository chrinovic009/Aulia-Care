import { useEffect, useMemo, useState } from "react";
import {
  createPrescription,
  fetchAvailableMedications,
  type AvailableMedication,
} from "../../api/doctor";
import { checkPrescription, safetyAlertsOf, type SafetyAlert } from "../../api/clinicalSafety";
import { PatientAllergiesCard } from "../../components/clinical/PatientAllergiesCard";
import { PrescriptionSafetyDialog } from "../../components/clinical/PrescriptionSafetyDialog";
import { fetchImagingCatalogue, type ImagingCatalogueItem } from "../../api/imaging";
import { fetchLaboratoryCatalogue, type LabCataloguePayload } from "../../api/laboratory";
import { tr, tx, txn } from "../../i18n";

type Ensure = () => Promise<string | null>;
type Notice = { error?: boolean; text: string } | null;
type Exam = { id: string; kind: "LAB" | "IMAGING"; name: string; price: string; priority: string; indication: string };
type Rx = { medicationId: string; dosage: string; quantity: string; route: string; frequency: string; durationDays: string; notes: string };
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-aulia-teal dark:border-slate-700 dark:bg-slate-900 dark:text-white";
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700 dark:text-slate-200">{txn(label)}</span>{children}</label>;
const Alert = ({ value }: { value: Notice }) => value ? <p className={`rounded-lg p-3 text-sm ${value.error ? "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-200" : "bg-aulia-mist text-aulia-navy dark:bg-aulia-teal/15 dark:text-aulia-mist"}`}>{txn(value.text)}</p> : null;

export type ConsultationOrderedExam = {
  category: "LABORATORY" | "IMAGING";
  catalogueItemId: string;
  testName: string;
  urgency: "ROUTINE" | "URGENT";
  clinicalIndication: string;
};

export function ConsultationExamOrder({
    orderedExams,
    onChange,
  }: {
    orderedExams: ConsultationOrderedExam[];
    onChange: (items: ConsultationOrderedExam[]) => void;
  }) {
    const [catalogue, setCatalogue] = useState<LabCataloguePayload | null>(null);
    const [imaging, setImaging] = useState<ImagingCatalogueItem[]>([]);
    const [kind, setKind] = useState<Exam["kind"]>("LAB");
    const [itemId, setItemId] = useState("");
    const [priority, setPriority] = useState("NORMAL");
    const [indication, setIndication] = useState("");
    const [notice, setNotice] = useState<Notice>(null);

    useEffect(() => {
      void Promise.all([
        fetchLaboratoryCatalogue(),
        fetchImagingCatalogue(),
      ])
        .then(([labs, scans]) => {
          setCatalogue(labs);
          setImaging(scans);
        })
        .catch(() =>
          setNotice({
            error: true,
            text: "Le catalogue des examens est indisponible.",
          }),
        );
    }, []);

    const choices = useMemo(
      () =>
        kind === "LAB"
          ? (catalogue?.tests || [])
              .filter((x) => x.active)
              .map((x) => ({
                id: x.id,
                name: x.name,
                price: String(x.price),
              }))
          : imaging
              .filter((x) => x.active)
              .map((x) => ({
                id: x.id,
                name: x.name,
                price: String(x.price),
              })),
      [catalogue, imaging, kind],
    );

    useEffect(() => {
      if (!choices.some((x) => x.id === itemId)) {
        setItemId(choices[0]?.id || "");
      }
    }, [choices, itemId]);

    const add = () => {
      const choice = choices.find((x) => x.id === itemId);
      if (!choice) return;

      const category: ConsultationOrderedExam["category"] =
        kind === "LAB" ? "LABORATORY" : "IMAGING";

      const alreadyExists = orderedExams.some(
        (exam) =>
          exam.category === category &&
          exam.catalogueItemId === choice.id,
      );

      if (alreadyExists) {
        setNotice({
          error: true,
          text: "Cet examen est déjà présent dans la consultation.",
        });
        return;
      }

      const exam: ConsultationOrderedExam = {
        category,
        catalogueItemId: choice.id,
        testName: choice.name,
        urgency: priority === "URGENT" ? "URGENT" : "ROUTINE",
        clinicalIndication: indication.trim(),
      };

      onChange([...orderedExams, exam]);

      setIndication("");
      setNotice({
        text:
          "Examen ajouté à la consultation. La demande sera transmise lors de l’enregistrement de la consultation en cours.",
      });
    };

    const remove = (index: number) => {
      onChange(orderedExams.filter((_, itemIndex) => itemIndex !== index));
    };

    const change = (
      index: number,
      patch: Partial<ConsultationOrderedExam>,
    ) => {
      onChange(
        orderedExams.map((exam, itemIndex) =>
          itemIndex === index ? { ...exam, ...patch } : exam,
        ),
      );
    };

    return (
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label={tx("Type")}>
            <select
              className={input}
              value={kind}
              onChange={(e) => setKind(e.target.value as Exam["kind"])}
            >
              <option value="LAB">{tx("Laboratoire")}</option>
              <option value="IMAGING">{tx("Imagerie")}</option>
            </select>
          </Field>

          <Field label={tx("Examen")}>
            <select
              className={input}
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            >
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {txn(choice.name)} · {txn(choice.price)} {tx("CDF")}
                </option>
              ))}
            </select>
          </Field>

          <Field label={tx("Priorité")}>
            <select
              className={input}
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="NORMAL">{tx("Routine")}</option>
              <option value="URGENT">{tx("Urgent")}</option>
            </select>
          </Field>
        </div>

        <Field label={tx("Indication clinique")}>
          <textarea
            className={input}
            rows={2}
            value={indication}
            onChange={(e) => setIndication(e.target.value)}
            placeholder={tx("Contexte et justification")}
          />
        </Field>

        <button
          type="button"
          disabled={!itemId}
          className="rounded-lg border border-aulia-teal/30 px-4 py-2 text-sm font-bold text-aulia-teal disabled:opacity-50"
          onClick={add}
        >
          {tx("Ajouter à la consultation")}
        </button>

        {orderedExams.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="min-w-[700px] w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="p-3">{tx("Examen")}</th>
                  <th className="p-3">{tx("Priorité")}</th>
                  <th className="p-3">{tx("Indication")}</th>
                  <th className="p-3" />
                </tr>
              </thead>

              <tbody>
                {orderedExams.map((exam, index) => (
                  <tr
                    key={`${exam.category}-${exam.catalogueItemId}`}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="p-3 font-semibold text-slate-800 dark:text-white">
                      {txn(exam.testName)}
                      <span className="block text-xs font-normal text-slate-500">
                        {exam.category === "LABORATORY"
                          ? tx("Laboratoire")
                          : tx("Imagerie")}
                      </span>
                    </td>

                    <td className="p-3">
                      <select
                        className={input}
                        value={exam.urgency}
                        onChange={(e) =>
                          change(index, {
                            urgency: e.target.value as "ROUTINE" | "URGENT",
                          })
                        }
                      >
                        <option value="ROUTINE">{tx("Routine")}</option>
                        <option value="URGENT">{tx("Urgent")}</option>
                      </select>
                    </td>

                    <td className="p-3">
                      <input
                        className={input}
                        value={exam.clinicalIndication}
                        onChange={(e) =>
                          change(index, {
                            clinicalIndication: e.target.value,
                          })
                        }
                      />
                    </td>

                    <td className="p-3">
                      <button
                        type="button"
                        className="font-semibold text-red-600"
                        onClick={() => remove(index)}
                      >
                        {tx("Retirer")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Alert value={notice} />
      </div>
    );
  }

export function ConsultationPrescriptionOrder({ ensureConsultation, patientId }: { ensureConsultation: Ensure; patientId?: string | null }) {
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlert[] | null>(null);
  const [medications, setMedications] = useState<AvailableMedication[]>([]); const [search, setSearch] = useState(""); const [draft, setDraft] = useState<Rx>({ medicationId: "", dosage: "", quantity: "1", route: "ORAL", frequency: "DAILY", durationDays: "7", notes: "" }); const [lines, setLines] = useState<Rx[]>([]); const [instruction, setInstruction] = useState(""); const [notice, setNotice] = useState<Notice>(null); const [saving, setSaving] = useState(false);
  useEffect(() => { void fetchAvailableMedications().then(setMedications).catch(() => setNotice({ error: true, text: "Le catalogue pharmaceutique est indisponible." })); }, []);
  const filtered = useMemo(() => medications.filter((x) => `${x.name} ${x.code} ${x.category?.name || ""} ${x.category?.section?.name || ""}`.toLocaleLowerCase("fr").includes(search.toLocaleLowerCase("fr"))).slice(0, 20), [medications, search]);
  useEffect(() => { if (!filtered.some((x) => x.id === draft.medicationId)) setDraft((x) => ({ ...x, medicationId: filtered[0]?.id || "" })); }, [filtered, draft.medicationId]);
  const changeDraft = (patch: Partial<Rx>) => setDraft((x) => ({ ...x, ...patch })); const update = (index: number, patch: Partial<Rx>) => setLines((current) => current.map((x, i) => i === index ? { ...x, ...patch } : x)); const name = (id: string) => medications.find((x) => x.id === id)?.name || "Médicament";
  const add = () => { if (!draft.medicationId || !draft.dosage.trim() || lines.some((x) => x.medicationId === draft.medicationId)) return; setLines((x) => [...x, draft]); setDraft((x) => ({ ...x, dosage: "", quantity: "1", durationDays: "7", notes: "" })); };
  const payload = () => ({ instruction, lines: lines.map((x) => ({ medicationId: x.medicationId, dosage: x.dosage, quantity: Math.max(1, Number(x.quantity) || 1), route: x.route, frequency: x.frequency, durationDays: Math.max(1, Number(x.durationDays) || 1), notes: x.notes })) });
  // The server always re-checks; this pre-check only lets the prescriber see every alert, blocking or not, before signing.
  const send = async (safetyOverrideReason?: string) => { setSaving(true); setNotice(null); try { const id = await ensureConsultation(); if (!id) throw new Error("Impossible d’ouvrir la consultation."); await createPrescription(id, { ...payload(), ...(safetyOverrideReason ? { safetyOverrideReason } : {}) }); setLines([]); setInstruction(""); setSafetyAlerts(null); setNotice({ text: "L’ordonnance complète est enregistrée avec les médicaments et tarifs officiels." }); } catch (e) { const alerts = safetyAlertsOf(e); if (alerts) setSafetyAlerts(alerts); else setNotice({ error: true, text: e instanceof Error ? e.message : "L’ordonnance n’a pas été enregistrée." }); } finally { setSaving(false); } };
  const submit = async () => { if (!lines.length || saving) return; if (patientId) { try { const evaluation = await checkPrescription(patientId, lines.map((x) => x.medicationId)); if (evaluation.alerts.length) { setSafetyAlerts(evaluation.alerts); return; } } catch { setNotice({ error: true, text: "La vérification de sécurité (allergies, interactions) n’a pas pu être faite. Réessayez." }); return; } } await send(); };
  return <div className="space-y-4">{patientId && <PatientAllergiesCard patientId={patientId} />}{safetyAlerts && <PrescriptionSafetyDialog alerts={safetyAlerts} onCancel={() => setSafetyAlerts(null)} onConfirm={(reason) => void send(reason || "Alertes non bloquantes prises en compte.")} />}<div className="grid gap-3 md:grid-cols-2"><Field label={tx("Rechercher un médicament")}><input className={input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx("Nom, code, section ou catégorie…")} /></Field><Field label={tx("Médicament")}><select className={input} value={draft.medicationId} onChange={(e) => changeDraft({ medicationId: e.target.value })}>{filtered.map((x) => <option key={x.id} value={x.id}>{txn(x.name)} · {txn(x.category?.section?.name) || tx("Sans section")} / {txn(x.category?.name) || tx("Sans catégorie")}</option>)}</select></Field><Field label={tx("Dosage et unité")}><input className={input} value={draft.dosage} onChange={(e) => changeDraft({ dosage: e.target.value })} placeholder={tx("Ex. 500 mg")} /></Field><Field label={tx("Quantité totale")}><input className={input} type="number" min="1" value={draft.quantity} onChange={(e) => changeDraft({ quantity: e.target.value })}/></Field><Field label={tx("Voie")}><select className={input} value={draft.route} onChange={(e) => changeDraft({ route: e.target.value })}><option value="ORAL">{tx("Orale")}</option><option value="INTRAVENOUS">{tx("Intraveineuse")}</option><option value="INTRAMUSCULAR">{tx("Intramusculaire")}</option><option value="SUBCUTANEOUS">{tx("Sous-cutanée")}</option><option value="TOPICAL">{tx("Cutanée")}</option><option value="INHALATION">{tx("Inhalation")}</option></select></Field><Field label={tx("Fréquence")}><select className={input} value={draft.frequency} onChange={(e) => changeDraft({ frequency: e.target.value })}><option value="ONCE">{tx("Une seule prise")}</option><option value="DAILY">{tx("Une fois par jour")}</option><option value="BID">{tx("Deux fois par jour")}</option><option value="TID">{tx("Trois fois par jour")}</option><option value="QID">{tx("Quatre fois par jour")}</option><option value="PRN">{tx("Si besoin")}</option></select></Field><Field label={tx("Durée (jours)")}><input className={input} type="number" min="1" value={draft.durationDays} onChange={(e) => changeDraft({ durationDays: e.target.value })}/></Field><Field label={tx("Précautions")}><input className={input} value={draft.notes} onChange={(e) => changeDraft({ notes: e.target.value })} placeholder={tx("Après repas, contre-indication…")} /></Field></div><button type="button" className="rounded-lg border border-aulia-teal/30 px-4 py-2 text-sm font-bold text-aulia-teal disabled:opacity-50" disabled={!draft.medicationId || !draft.dosage.trim()} onClick={add}>{tx("Ajouter à l’ordonnance")}</button>{lines.length > 0 && <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"><table className="min-w-[900px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900"><tr><th className="p-3">{tx("Médicament")}</th><th className="p-3">{tx("Dosage")}</th><th className="p-3">{tx("Qté")}</th><th className="p-3">{tx("Voie / fréquence")}</th><th className="p-3">{tx("Durée")}</th><th className="p-3">{tx("Précautions")}</th><th className="p-3" /></tr></thead><tbody>{lines.map((x, i) => <tr key={x.medicationId} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-semibold text-slate-800 dark:text-white">{txn(name(x.medicationId))}</td><td className="p-3"><input className={input} value={x.dosage} onChange={(e) => update(i, { dosage: e.target.value })}/></td><td className="p-3"><input className={input} type="number" min="1" value={x.quantity} onChange={(e) => update(i, { quantity: e.target.value })}/></td><td className="p-3"><div className="grid gap-2"><select className={input} value={x.route} onChange={(e) => update(i, { route: e.target.value })}><option value="ORAL">{tx("Orale")}</option><option value="INTRAVENOUS">{tx("IV")}</option><option value="INTRAMUSCULAR">{tx("IM")}</option><option value="SUBCUTANEOUS">{tx("SC")}</option><option value="TOPICAL">{tx("Cutanée")}</option></select><select className={input} value={x.frequency} onChange={(e) => update(i, { frequency: e.target.value })}><option value="DAILY">{tx("1×/jour")}</option><option value="BID">{tx("2×/jour")}</option><option value="TID">{tx("3×/jour")}</option><option value="QID">{tx("4×/jour")}</option><option value="PRN">{tx("Si besoin")}</option></select></div></td><td className="p-3"><input className={input} type="number" min="1" value={x.durationDays} onChange={(e) => update(i, { durationDays: e.target.value })}/></td><td className="p-3"><input className={input} value={x.notes} onChange={(e) => update(i, { notes: e.target.value })}/></td><td className="p-3"><button type="button" className="font-semibold text-red-600" onClick={() => setLines((current) => current.filter((_, index) => index !== i))}>{tx("Retirer")}</button></td></tr>)}</tbody></table></div>}<Field label={tx("Instructions générales de l’ordonnance")}><textarea className={input} rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder={tx("Conseils généraux remis au patient")}/></Field><Alert value={notice}/><button type="button" disabled={!lines.length || saving} onClick={() => void submit()} className="rounded-lg bg-aulia-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? tx("Enregistrement…") : tr("Enregistrer l’ordonnance ({0} médicament(s))", lines.length)}</button></div>;
}

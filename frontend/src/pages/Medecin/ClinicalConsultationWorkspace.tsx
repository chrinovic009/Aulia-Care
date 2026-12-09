import { Step, Entry, Grid, Add, Rows, Pager, VitalCards, ExamText, Notice, Text, Select, Suggest, MultiChoice } from "./consultationControls";
import { useEffect, useMemo, useState } from "react";
import { fetchMedicalSpecialties, specialtyInfo, type SpecialtyGroup } from "../../api/reference";
import { recordAllergy } from "../../api/clinicalSafety";
import { PatientAllergiesCard } from "../../components/clinical/PatientAllergiesCard";
import { SPECIALTY_TEMPLATES, SpecialtyExam, type SpecialtyExamValue } from "./SpecialtyExam";
import type { DoctorPatient } from "../../api/doctor";
import { Icd10Picker } from "../../components/clinical/Icd10Picker";
import { appLocale, tx, txn } from "../../i18n";

type Item = Record<string, string>;
type Treatment = { medication: string; duration: string; impact: string };
export type StructuredConsultation = {
  illness: {
    duration: string;
    onsetMode: string;
    onsetAt: string;
    location: string;
    previousTreatmentKnown: boolean;
    previousTreatments: Treatment[];
  };
  antecedents: {
    medical: Item[];
    surgical: Item[];
    family: Item[];
    allergies: Item[];
    habits: Item[];
    womenHealth: Item[];
    pediatric: Item[];
    social: Item[];
  };
  anamnesis: {
    symptom: string;
    trigger: string;
    relievingFactors: string;
    irradiation: string;
    types: string;
    temporalProfile: string;
    generalSymptoms: string;
    digestiveSymptoms: string;
    cardioRespiratorySymptoms: string;
    neurologicalSymptoms: string;
    redFlags: string;
  };
  physical: Record<string, string>;
  /** Sections specific to the doctor's group of specialties. */
  specialtyExam?: SpecialtyExamValue;
  orientation: Record<string, string>;
  care: {
    nonPharma: string;
    therapeuticGoal: string;
    followUpOwner: string;
    nextAppointment: string;
    appointmentReason: string;
    controlTests: string;
    selfMonitoring: string;
    thresholds: string;
    safetyInstructions: string;
    patientInformed: boolean;
    homeContext: string;
  };
};
export const createInitialStructuredConsultation =
  (): StructuredConsultation => ({
    illness: {
      duration: "",
      onsetMode: "",
      onsetAt: "",
      location: "",
      previousTreatmentKnown: false,
      previousTreatments: [],
    },
    antecedents: {
      medical: [],
      surgical: [],
      family: [],
      allergies: [],
      habits: [],
      womenHealth: [],
      pediatric: [],
      social: [],
    },
    anamnesis: {
      symptom: "",
      trigger: "",
      relievingFactors: "",
      irradiation: "",
      types: "",
      temporalProfile: "",
      generalSymptoms: "",
      digestiveSymptoms: "",
      cardioRespiratorySymptoms: "",
      neurologicalSymptoms: "",
      redFlags: "ABSENT",
    },
    physical: {
      position: "ASSIS",
      oxygenSupport: "AIR_AMBIANT",
      temperatureSite: "AXILLAIRE",
      abdominalCircumference: "",
      armCircumference: "",
      specialist: "",
      specialistNote: "",
      notes: "",
      generalState: "",
      palpations: "",
      ent: "",
      cardiovascular: "",
      respiratory: "",
      abdominal: "",
      neurological: "",
      musculoskeletal: "",
      urogenital: "",
      functionalSafety: "",
    },
    orientation: {
      diagnosisType: "HYPOTHESE_TRAVAIL",
      icdCode: "",
      snomedCode: "",
      diagnosisLabel: "",
      certainty: "A_CONFIRMER",
      stage: "",
      disposition: "",
      destination: "",
      urgency: "U4",
      safetyNet: "",
      specialistOpinion: "",
      rcp: "NON",
      liaisonType: "COMPTE_RENDU",
      liaisonStatus: "BROUILLON",
      followUp: "",
      delay: "",
    },
    care: {
      nonPharma: "",
      therapeuticGoal: "",
      followUpOwner: "MEDECIN_GENERALISTE",
      nextAppointment: "",
      appointmentReason: "",
      controlTests: "",
      selfMonitoring: "",
      thresholds: "",
      safetyInstructions: "",
      patientInformed: false,
      homeContext: "",
    },
  });

const codes: Array<[string, string]> = [
  ["diabète", "E11.9"],
  ["hypertension", "I10"],
  ["asthme", "J45.9"],
  ["épilepsie", "G40.9"],
  ["insuffisance rénale", "N18.9"],
  ["douleur abdominale", "R10.9"],
];
const codeFor = (value: string) =>
  codes.find(([term]) => value.toLocaleLowerCase("fr").includes(term))?.[1] ||
  "";
const parseNumber = (value?: string) =>
  Number(value?.replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0] || 0);
const ageOf = (date?: string | null) => {
  if (!date) return "Non renseigné";
  const birth = new Date(date);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today < new Date(today.getFullYear(), birth.getMonth(), birth.getDate()))
    age--;
  return `${age} ans`;
};
const admissionOf = (patient: DoctorPatient) =>
  patient.arrivalAt ||
  patient.hospitalizations?.[0]?.admittedAt ||
  patient.latestConsultation?.createdAt;
const steps = [
  "Motif",
  "Histoire",
  "Antécédents",
  "Anamnèse",
  "Examen physique",
  "Examens complémentaires",
  "Ordonnance",
  "Orientation",
  "Prise en charge",
];
const antecedentPages = [
  "Médicaux",
  "Chirurgicaux & obstétrique",
  "Allergies",
  "Traitements & vaccins",
  "Mode de vie",
  "Familiaux",
  "Socio-professionnel",
  "Pédiatrie",
];
const physicalPages = [
  "Constantes",
  "État général",
  "Palpations",
  "Tête & sens",
  "Cardiovasculaire",
  "Respiratoire",
  "Digestif",
  "Neurologique",
  "Ostéo-articulaire",
  "Urogénital",
  "Autonomie & sécurité",
];
type Props = {
  patient: DoctorPatient;
  mode: string;
  complaint: string;
  onComplaintChange: (value: string) => void;
  value: StructuredConsultation;
  onChange: (value: StructuredConsultation) => void;
  hasAvailableResults: boolean;
  referralSlot?: React.ReactNode;
  examinationsSlot?: React.ReactNode;
  prescriptionSlot?: React.ReactNode;
  /** Specialty of the signed-in doctor, as registered by the administration. */
  doctorSpecialty?: string | null;
};

export function ClinicalConsultationWorkspace({
  patient,
  mode,
  complaint,
  onComplaintChange,
  value,
  onChange,
  hasAvailableResults,
  referralSlot,
  examinationsSlot,
  prescriptionSlot,
  doctorSpecialty,
}: Props) {
  const [specialtyGroups, setSpecialtyGroups] = useState<SpecialtyGroup[]>([]);
  useEffect(() => { void fetchMedicalSpecialties().then(setSpecialtyGroups).catch(() => setSpecialtyGroups([])); }, []);
  const specialty = specialtyInfo(specialtyGroups, doctorSpecialty);
  const specialtyTemplate = specialty ? SPECIALTY_TEMPLATES[specialty.template] : undefined;
  const examPages = specialtyTemplate ? [...physicalPages, specialtyTemplate.title] : physicalPages;
  const [allergyNotice, setAllergyNotice] = useState<string | null>(null);
  const [allergyRefresh, setAllergyRefresh] = useState(0);
  const [step, setStep] = useState(0),
    [historyPage, setHistoryPage] = useState(0),
    [examPage, setExamPage] = useState(0);
  const [draft, setDraft] = useState<Item>({}),
    [treatment, setTreatment] = useState<Treatment>({
      medication: "",
      duration: "",
      impact: "",
    });

  useEffect(() => {
    if (mode === "EMERGENCY") setStep(4);
  }, [mode]);
  const patch = <K extends keyof StructuredConsultation>(
    section: K,
    data: Partial<StructuredConsultation[K]>,
  ) => onChange({ ...value, [section]: { ...value[section], ...data } });
  const vitalMap = useMemo(
    () =>
      new Map(
        (patient?.vitalSigns || []).map((v) => [
          v.type,
          `${v.value}${v.unit ? ` ${v.unit}` : ""}`,
        ]),
      ),
    [patient?.vitalSigns],
  );
  if (!patient) return null;
  const rawHeight = parseNumber(vitalMap.get("HEIGHT"));
  const height = rawHeight > 3 ? rawHeight / 100 : rawHeight;
  const weight = parseNumber(vitalMap.get("WEIGHT"));
  const bmi =
    weight && height ? `${(weight / height ** 2).toFixed(1)} kg/m²` : "—";
  const add = (
    key: keyof StructuredConsultation["antecedents"],
    required?: string,
  ) => {
    if (required && !draft[required]?.trim()) return;
    patch("antecedents", { [key]: [...value.antecedents[key], draft] });
    setDraft({});
  };
  const remove = (
    key: keyof StructuredConsultation["antecedents"],
    index: number,
  ) =>
    patch("antecedents", {
      [key]: value.antecedents[key].filter((_, i) => i !== index),
    });
  /**
   * An allergy noted in the history is also documented on the patient record,
   * where the prescription check reads it; otherwise it would never block.
   */
  const addAllergy = async () => {
    const substance = draft.substance?.trim();
    if (!substance) return;
    const severity = /sév|anaphyl|quincke/i.test(`${draft.severity ?? ""} ${draft.reaction ?? ""}`) ? "SEVERE" : /légère/i.test(draft.severity ?? "") ? "MILD" : "MODERATE";
    add("allergies", "substance");
    if (substance.length < 3) { setAllergyNotice("Notée dans l’anamnèse (nom trop court pour la vérification des prescriptions)."); return; }
    try {
      await recordAllergy(patient.id, { substance, severity, reaction: draft.reaction?.trim() || undefined, notes: [draft.kind, draft.notes].filter(Boolean).join(" · ") || undefined });
      setAllergyNotice("Allergie documentée dans le dossier : elle sera vérifiée à chaque prescription.");
      setAllergyRefresh((value) => value + 1);
    } catch {
      setAllergyNotice("Notée dans l’anamnèse. Si elle était déjà documentée, elle reste dans la liste ci-dessus.");
      setAllergyRefresh((value) => value + 1);
    }
  };
  const addTreatment = () => {
    if (!treatment.medication.trim()) return;
    patch("illness", {
      previousTreatments: [...value.illness.previousTreatments, treatment],
    });
    setTreatment({ medication: "", duration: "", impact: "" });
  };
  const setDraftField = (key: string, value: string) =>
    setDraft((current) => ({
      ...current,
      [key]: key === "label" ? value : value,
      ...(key === "label" && !current.code ? { code: codeFor(value) } : {}),
    }));
  const field = (
    label: string,
    key: string,
    suggestions?: string[],
    type?: string,
  ) => (
    <Suggest
      label={txn(label)}
      value={draft[key] || ""}
      onChange={(next) => setDraftField(key, next)}
      suggestions={suggestions || []}
      type={type}
    />
  );
  const physical = (key: string) => value.physical[key] || "";
  const setPhysical = (key: string, next: string) =>
    patch("physical", { [key]: next });

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-aulia-teal/20 bg-white shadow-sm dark:bg-slate-950">
      <header className="border-b border-aulia-teal/15 bg-gradient-to-r from-aulia-mist to-white px-4 py-4 dark:from-aulia-teal/15 dark:to-slate-950 sm:px-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-aulia-teal">
              {tx("Consultation médicale · brouillon sécurisé")}
            </p>
            <h3 className="mt-1 text-lg font-bold text-aulia-navy dark:text-white">
              {txn([patient.firstName, patient.middleName, patient.lastName]
                .filter(Boolean)
                .join(" "))}
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {txn(ageOf(patient.dateOfBirth))} ·{" "}
              {txn(patient.gender) || tx("Sexe non renseigné")} {tx("· Dernière admission :")}{" "}
              {admissionOf(patient)
                ? txn(new Intl.DateTimeFormat(appLocale(), {
                    dateStyle: "medium",
                  }).format(new Date(admissionOf(patient)!)))
                : tx("Aucune")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
          {(specialty?.label || doctorSpecialty) && (
            <span className="w-fit rounded-full bg-aulia-navy/10 px-3 py-1 text-xs font-bold text-aulia-navy dark:bg-white/10 dark:text-white" title={txn(specialty?.domain)}>
              {txn(specialty?.label) || txn(doctorSpecialty)}
            </span>
          )}
          <span className="w-fit rounded-full bg-aulia-teal/15 px-3 py-1 text-xs font-bold text-aulia-teal">
            {mode === "EMERGENCY"
              ? tx("Parcours urgence")
              : mode === "HOME_VISIT"
                ? tx("Visite à domicile")
                : tx("Consultation présentielle")}
          </span>
          </div>
        </div>
      </header>
      <div className="border-b border-slate-200 px-3 py-3 dark:border-slate-800">
        <div className="flex min-w-0 flex-wrap gap-2 pb-1">
          {steps.map((name, index) => (
            <button
              type="button"
              key={name}
              onClick={() => setStep(index)}
              className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${step === index ? "bg-aulia-teal text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-300"}`}
            >
              {txn(index + 1)}. {txn(name)}
              {index === 5 && !hasAvailableResults ? tx(" · en attente") : ""}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-[min(61dvh,720px)] overflow-y-auto overscroll-contain p-4 sm:p-5">
        {step === 0 && (
          <Step
            title={tx("Motif, triage et plainte principale")}
            hint={tx("Formulez clairement la plainte clinique.")}
          >
            <Text
              label={tx("Plainte principale")}
              value={complaint}
              onChange={onComplaintChange}
              placeholder={tx("Ex. douleur épigastrique irradiant vers le dos")}
            />
            <div className="grid gap-3 md:grid-cols-2">
              <Select
                label={tx("Priorité de triage")}
                value={(patient.priority || "GREEN").toUpperCase()}
                onChange={() => undefined}
                disabled
                options={[
                  ["GREEN", "Vert · stable"],
                  ["YELLOW", "Jaune · prioritaire"],
                  ["RED", "Rouge · critique"],
                ]}
              />
              <Text
                label={tx("Orientation initiale")}
                value={patient.workflowStatus || ""}
                onChange={() => undefined}
                disabled
              />
            </div>
          </Step>
        )}
        {step === 1 && (
          <Step
            title={tx("Histoire de la maladie")}
            hint={tx("Le début et l’évolution sont ici ; l’intensité, les facteurs et l’impact fonctionnel sont volontairement absents.")}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <Suggest
                label={tx("Durée / apparition")}
                value={value.illness.duration}
                onChange={(duration) => patch("illness", { duration })}
                suggestions={[
                  "Depuis quelques heures",
                  "Depuis 24 heures",
                  "Depuis 3 jours",
                  "Depuis une semaine",
                ]}
              />
              <Select
                label={tx("Mode de début")}
                value={value.illness.onsetMode}
                onChange={(onsetMode) => patch("illness", { onsetMode })}
                options={[
                  ["", "À préciser"],
                  ["SOUDAIN", "Soudain / brutal"],
                  ["PROGRESSIF", "Progressif"],
                  ["PAROXYSMIQUE", "Paroxysmique"],
                  ["INSIDIEUX", "Insidieux"],
                ]}
              />
              <Text
                label={tx("Date / heure de début")}
                type="datetime-local"
                value={value.illness.onsetAt}
                onChange={(onsetAt) => patch("illness", { onsetAt })}
              />
              <Suggest
                label={tx("Localisation de la douleur")}
                value={value.illness.location}
                onChange={(location) => patch("illness", { location })}
                suggestions={[
                  "Épigastre",
                  "Fosse iliaque droite",
                  "Thorax",
                  "Lombes",
                  "Céphalée",
                ]}
              />
            </div>
            <Select
              label={tx("Traitements antérieurs")}
              value={value.illness.previousTreatmentKnown ? "OUI" : "NON"}
              onChange={(answer) =>
                patch("illness", { previousTreatmentKnown: answer === "OUI" })
              }
              options={[
                ["NON", "Non"],
                ["OUI", "Oui"],
              ]}
            />
            {value.illness.previousTreatmentKnown && (
              <Entry title={tx("Traitements déjà essayés")}>
                <div className="grid gap-2 md:grid-cols-3">
                  <Text
                    label={tx("Médicament")}
                    value={treatment.medication}
                    onChange={(medication) =>
                      setTreatment({ ...treatment, medication })
                    }
                  />
                  <Text
                    label={tx("Durée")}
                    value={treatment.duration}
                    onChange={(duration) =>
                      setTreatment({ ...treatment, duration })
                    }
                  />
                  <Suggest
                    label={tx("Impact")}
                    value={treatment.impact}
                    onChange={(impact) =>
                      setTreatment({ ...treatment, impact })
                    }
                    suggestions={[
                      "Inefficace",
                      "Partiellement efficace",
                      "Efficace",
                      "Effet indésirable",
                    ]}
                  />
                </div>
                <Add onClick={addTreatment}>{tx("Ajouter le traitement")}</Add>
                <Rows
                  items={value.illness.previousTreatments}
                  label={(item) =>
                    `${item.medication} · ${item.duration || "durée non précisée"} · ${item.impact || "impact non précisé"}`
                  }
                  onRemove={(index) =>
                    patch("illness", {
                      previousTreatments:
                        value.illness.previousTreatments.filter(
                          (_, i) => i !== index,
                        ),
                    })
                  }
                />
              </Entry>
            )}
          </Step>
        )}
        {step === 2 && (
          <Step
            title={tx("Antécédents structurés")}
            hint={tx("Les blocs sont indépendants et se parcourent de gauche à droite.")}
          >
            <Pager
              labels={antecedentPages}
              page={historyPage}
              setPage={setHistoryPage}
            />
            {historyPage === 0 && (
              <Entry title={tx("Antécédents médicaux")}>
                <Grid>
                  {txn(field("Pathologie", "label", [
                    "Diabète",
                    "Hypertension artérielle",
                    "Asthme",
                    "Épilepsie",
                    "Insuffisance rénale",
                  ]))}
                  {txn(field("Code pathologie · à vérifier", "code"))}
                  {txn(field("Statut", "status", [
                    "Actif",
                    "En rémission",
                    "Guéri",
                    "Séquelles",
                  ]))}
                  {txn(field("Date début / diagnostic", "onset", [], "date"))}
                  {txn(field("Date fin / rémission", "end", [], "date"))}
                  {txn(field("Sévérité / stade", "severity", [
                    "Léger",
                    "Modéré",
                    "Sévère",
                    "Stade I",
                    "Stade II",
                    "Stade III",
                    "Stade IV",
                  ]))}
                  {txn(field("Spécialité / médecin référent", "specialty"))}
                  {txn(field("Traitement associé", "treatment"))}
                  {txn(field("Notes cliniques", "notes"))}
                </Grid>
                <Add onClick={() => add("medical", "label")}>
                  {tx("Ajouter l’antécédent médical")}
                </Add>
                <Rows
                  items={value.antecedents.medical}
                  label={(x) =>
                    `${x.label || "Pathologie"} ${x.code ? `(${x.code})` : ""} · ${x.status || "statut non précisé"}`
                  }
                  onRemove={(i) => remove("medical", i)}
                />
              </Entry>
            )}
            {historyPage === 1 && (
              <>
                <Entry title={tx("Antécédents chirurgicaux")}>
                  <Grid>
                    {txn(field("Acte / intervention", "label"))}
                    {txn(field("Code intervention", "code"))}
                    {txn(field("Date intervention", "date", [], "date"))}
                    {txn(field("Établissement / chirurgien", "facility"))}
                    {txn(field("Voie d’abord / technique", "technique", [
                      "Cœlioscopie",
                      "Laparotomie",
                      "Endovasculaire",
                      "Chirurgie ouverte",
                    ]))}
                    {txn(field("Implant / dispositif", "implant", [
                      "Prothèse",
                      "Valve",
                      "Stent",
                      "Pacemaker",
                      "Ostéosynthèse",
                      "Aucun",
                    ]))}
                    {txn(field(
                      "Complications opératoires / anesthésiques",
                      "complication",
                      [
                        "Aucune",
                        "Hémorragie",
                        "Infection",
                        "Intubation difficile",
                        "TVP post-opératoire",
                      ],
                    ))}
                    {txn(field("Précisions", "notes"))}
                  </Grid>
                  <Add onClick={() => add("surgical", "label")}>
                    {tx("Ajouter l’antécédent chirurgical")}
                  </Add>
                  <Rows
                    items={value.antecedents.surgical}
                    label={(x) =>
                      `${x.label || "Intervention"} · ${x.date || "date non précisée"}`
                    }
                    onRemove={(i) => remove("surgical", i)}
                  />
                </Entry>
                <Entry title={tx("Santé gynéco-obstétrique (si applicable)")}>
                  <Grid>
                    {txn(field("Âge des ménarches", "menarcheAge"))}
                    {txn(field(
                      "Dernières règles (DDR)",
                      "lastMenstrualPeriod",
                      [],
                      "date",
                    ))}
                    {txn(field("Ménopause / THM", "menopause"))}
                    {txn(field("Gravidité (G)", "gravida"))}
                    {txn(field("Parité (P)", "parity"))}
                    {txn(field("Avortements / GEU", "abortions"))}
                    {txn(field("Enfants vivants", "livingChildren"))}
                    {txn(field("Contraception", "contraception"))}
                    {txn(field(
                      "Complications obstétricales",
                      "obstetricComplications",
                    ))}
                  </Grid>
                  <Add onClick={() => add("womenHealth")}>
                    {tx("Ajouter les données gynéco-obstétriques")}
                  </Add>
                  <Rows
                    items={value.antecedents.womenHealth}
                    label={(x) =>
                      `DDR ${x.lastMenstrualPeriod || "non renseignée"} · G${x.gravida || "—"} P${x.parity || "—"}`
                    }
                    onRemove={(i) => remove("womenHealth", i)}
                  />
                </Entry>
              </>
            )}
            {historyPage === 2 && (
              <>
              <div className="mt-4"><PatientAllergiesCard key={allergyRefresh} patientId={patient.id} /></div>
              <Entry title={tx("Allergies, intolérances et atopie")}>
                <Grid>
                  {txn(field("Substance / allergène", "substance", [
                    "Pénicillines",
                    "AINS",
                    "Produit de contraste iodé",
                    "Latex",
                    "Arachide",
                  ]))}
                  {txn(field("Type", "kind", [
                    "Médicamenteuse",
                    "Alimentaire",
                    "Environnementale",
                    "Atopie",
                  ]))}
                  {txn(field("Réaction", "reaction", [
                    "Choc anaphylactique",
                    "Œdème de Quincke",
                    "Éruption cutanée",
                    "Bronchospasme",
                    "Intolérance digestive",
                  ]))}
                  {txn(field("Sévérité", "severity", [
                    "Légère",
                    "Modérée",
                    "Sévère",
                  ]))}
                  {txn(field("Précisions", "notes"))}
                </Grid>
                <Add onClick={() => void addAllergy()}>
                  {tx("Ajouter l’allergie / intolérance")}
                </Add>
                {allergyNotice && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{txn(allergyNotice)}</p>}
                <Rows
                  items={value.antecedents.allergies}
                  label={(x) =>
                    `${x.substance || "Allergène"} · ${x.reaction || "réaction non précisée"}`
                  }
                  onRemove={(i) => remove("allergies", i)}
                />
              </Entry>
              </>
            )}
            {historyPage === 3 && (
              <Entry title={tx("Traitements habituels et vaccinations")}>
                <Grid>
                  {txn(field(
                    "Traitements habituels / automédication",
                    "longTermTreatment",
                  ))}
                  {txn(field("DCI, dosage, forme, voie", "treatmentDetails"))}
                  {txn(field("Posologie / horaires", "schedule"))}
                  {txn(field("Indication / observance", "adherence", [
                    "Bonne",
                    "Moyenne",
                    "Faible",
                  ]))}
                  {txn(field("Vaccinations / dernier rappel", "vaccinations"))}
                </Grid>
                <Add onClick={() => add("habits")}>
                  {tx("Ajouter les traitements / vaccinations")}
                </Add>
                <Rows
                  items={value.antecedents.habits}
                  label={(x) =>
                    x.longTermTreatment ||
                    x.vaccinations ||
                    "Traitement / vaccination"
                  }
                  onRemove={(i) => remove("habits", i)}
                />
              </Entry>
            )}
            {historyPage === 4 && (
              <Entry title={tx("Mode de vie, toxiques et environnement")}>
                <Grid>
                  {txn(field("Tabac", "tobacco", [
                    "Non-fumeur",
                    "Actif",
                    "Sevré",
                    "Chicha",
                    "Cigarette électronique",
                  ]))}
                  {txn(field("Tabac · paquets-années / dates", "tobaccoDetails"))}
                  {txn(field("Alcool", "alcohol", [
                    "Abstinent",
                    "Occasionnel",
                    "Régulier",
                    "Ex-consommateur",
                  ]))}
                  {txn(field("Alcool · UAS / AUDIT-C", "alcoholDetails"))}
                  {txn(field("Drogues / autres substances", "substances"))}
                  {txn(field("Activité physique / sédentarité", "activity"))}
                  {txn(field("Alimentation / caféine", "diet"))}
                </Grid>
                <Add onClick={() => add("habits")}>{tx("Ajouter les habitudes")}</Add>
                <Rows
                  items={value.antecedents.habits}
                  label={(x) =>
                    `Tabac : ${x.tobacco || "non renseigné"} · Alcool : ${x.alcohol || "non renseigné"}`
                  }
                  onRemove={(i) => remove("habits", i)}
                />
              </Entry>
            )}
            {historyPage === 5 && (
              <Entry title={tx("Antécédents familiaux")}>
                <Grid>
                  {txn(field("Lien de parenté", "relationship", [
                    "Père",
                    "Mère",
                    "Frère",
                    "Sœur",
                    "Enfant",
                    "Grand-parent",
                    "Oncle / tante",
                  ]))}
                  {txn(field("Statut du parent", "relativeStatus", [
                    "Vivant",
                    "Décédé",
                  ]))}
                  {txn(field("Pathologie", "pathology", [
                    "Diabète",
                    "Hypertension",
                    "Cancer",
                    "AVC",
                    "Cardiopathie",
                  ]))}
                  {txn(field("Code pathologie", "pathologyCode"))}
                  {txn(field("Âge de survenue", "onsetAge"))}
                  {txn(field("Cause du décès", "deathCause"))}
                  {txn(field("Traitement connu", "treatment"))}
                </Grid>
                <Add onClick={() => add("family", "pathology")}>
                  {tx("Ajouter l’antécédent familial")}
                </Add>
                <Rows
                  items={value.antecedents.family}
                  label={(x) =>
                    `${x.relationship || "Parent"} · ${x.pathology || "pathologie"}`
                  }
                  onRemove={(i) => remove("family", i)}
                />
              </Entry>
            )}
            {historyPage === 6 && (
              <Entry title={tx("Profil socio-professionnel et contexte de vie")}>
                <Grid>
                  {txn(field("Profession actuelle / antérieure", "profession"))}
                  {txn(field("Expositions professionnelles", "exposures"))}
                  {txn(field("Travail de nuit / posté / stress", "workSchedule"))}
                  {txn(field("Situation familiale / aidants", "household"))}
                  {txn(field("Habitat / accès", "housing"))}
                  {txn(field("Autonomie (ADL/IADL/GIR)", "autonomy"))}
                  {txn(field("Couverture / mutuelle / ALD", "coverage"))}
                </Grid>
                <Add onClick={() => add("social")}>
                  {tx("Ajouter le contexte de vie")}
                </Add>
                <Rows
                  items={value.antecedents.social}
                  label={(x) =>
                    `${x.profession || "Profession non renseignée"} · ${x.household || "contexte non renseigné"}`
                  }
                  onRemove={(i) => remove("social", i)}
                />
              </Entry>
            )}
            {historyPage === 7 && (
              <Entry title={tx("Antécédents pédiatriques (si applicable)")}>
                <Grid>
                  {txn(field("Poids de naissance (kg)", "birthWeightKg"))}
                  {txn(field(
                    "Terme gestationnel (semaines)",
                    "gestationalAgeWeeks",
                  ))}
                  {txn(field("Mode d’accouchement", "deliveryMode", [
                    "Voie basse",
                    "Césarienne",
                    "Instrumental",
                  ]))}
                  {txn(field("Complications néonatales", "neonatalComplications"))}
                  {txn(field("Alimentation", "feeding"))}
                  {txn(field("Vaccinations", "vaccinations"))}
                  {txn(field("Développement psychomoteur", "development"))}
                </Grid>
                <Add onClick={() => add("pediatric")}>
                  {tx("Ajouter l’antécédent pédiatrique")}
                </Add>
                <Rows
                  items={value.antecedents.pediatric}
                  label={(x) =>
                    `Naissance ${x.birthWeightKg || "—"} kg · ${x.gestationalAgeWeeks || "—"} SA`
                  }
                  onRemove={(i) => remove("pediatric", i)}
                />
              </Entry>
            )}
          </Step>
        )}
        {step === 3 && (
          <Step
            title={tx("Complément d’anamnèse")}
            hint={tx("Caractérisation de la plainte et revue des systèmes.")}
          >
            <Grid>
              <Suggest
                label={tx("Symptôme")}
                value={value.anamnesis.symptom}
                onChange={(symptom) => patch("anamnesis", { symptom })}
                suggestions={[
                  "Douleur abdominale",
                  "Céphalée",
                  "Fièvre",
                  "Toux",
                  "Dyspnée",
                ]}
              />
              <Suggest
                label={tx("Facteur déclenchant")}
                value={value.anamnesis.trigger}
                onChange={(trigger) => patch("anamnesis", { trigger })}
                suggestions={[
                  "Traumatisme",
                  "Repas gras",
                  "Effort",
                  "Prise médicamenteuse",
                  "Stress",
                ]}
              />
              <Suggest
                label={tx("Facteurs soulageants")}
                value={value.anamnesis.relievingFactors}
                onChange={(relievingFactors) =>
                  patch("anamnesis", { relievingFactors })
                }
                suggestions={[
                  "Repos",
                  "Position fœtale",
                  "Antalgique",
                  "Chaud",
                  "Froid",
                ]}
              />
              <Suggest
                label={tx("Irradiation / trajet")}
                value={value.anamnesis.irradiation}
                onChange={(irradiation) => patch("anamnesis", { irradiation })}
                suggestions={["Aucune", "Épaule droite", "Dos en ceinture"]}
              />
              <MultiChoice
                label={tx("Types de sensation")}
                value={value.anamnesis.types}
                onChange={(types) => patch("anamnesis", { types })}
                options={[
                  "Brûlure",
                  "Crampe / colique",
                  "Torsion",
                  "Pression / étau",
                  "Piqûre / poignard",
                  "Pulsatile",
                ]}
              />
              <Select
                label={tx("Profil temporel")}
                value={value.anamnesis.temporalProfile}
                onChange={(temporalProfile) =>
                  patch("anamnesis", { temporalProfile })
                }
                options={[
                  ["", "À préciser"],
                  ["CONTINU", "Continu"],
                  ["INTERMITTENT", "Intermittent / crises"],
                  ["PROGRESSIF", "Progressif"],
                  ["REGRESSIF", "Régressif"],
                ]}
              />
              <Suggest
                label={tx("Signes généraux")}
                value={value.anamnesis.generalSymptoms}
                onChange={(generalSymptoms) =>
                  patch("anamnesis", { generalSymptoms })
                }
                suggestions={[
                  "Fièvre / frissons",
                  "Asthénie",
                  "Sueurs nocturnes",
                  "Perte de poids",
                ]}
              />
              <Suggest
                label={tx("Digestif")}
                value={value.anamnesis.digestiveSymptoms}
                onChange={(digestiveSymptoms) =>
                  patch("anamnesis", { digestiveSymptoms })
                }
                suggestions={[
                  "Nausées / vomissements",
                  "Diarrhée",
                  "Constipation",
                  "Méléna / rectorragie",
                ]}
              />
              <Suggest
                label={tx("Cardio-respiratoire")}
                value={value.anamnesis.cardioRespiratorySymptoms}
                onChange={(cardioRespiratorySymptoms) =>
                  patch("anamnesis", { cardioRespiratorySymptoms })
                }
                suggestions={[
                  "Dyspnée",
                  "Palpitations",
                  "Toux",
                  "Douleur thoracique",
                ]}
              />
              <Suggest
                label={tx("Neurologique")}
                value={value.anamnesis.neurologicalSymptoms}
                onChange={(neurologicalSymptoms) =>
                  patch("anamnesis", { neurologicalSymptoms })
                }
                suggestions={[
                  "Céphalée",
                  "Vertiges",
                  "Paresthésies",
                  "Troubles visuels",
                ]}
              />
              <Select
                label={tx("Signes d’alarme")}
                value={value.anamnesis.redFlags}
                onChange={(redFlags) => patch("anamnesis", { redFlags })}
                options={[
                  ["ABSENT", "Absents"],
                  ["PRESENT", "Présents · prioritaire"],
                ]}
              />
            </Grid>
          </Step>
        )}
        {step === 4 && (
          <Step
            title={tx("Examen physique")}
            hint={tx("Chaque famille clinique est paginée. Les constantes sont en lecture seule et l’IMC se calcule automatiquement.")}
          >
            <Pager
              labels={examPages}
              page={examPage}
              setPage={setExamPage}
            />
            {examPage === 0 && (
              <>
                <VitalCards vitals={vitalMap} bmi={bmi} />
                <Grid extra="mt-4">
                  <Select
                    label={tx("Position de mesure")}
                    value={physical("position")}
                    onChange={(v) => setPhysical("position", v)}
                    options={[
                      ["ASSIS", "Assis"],
                      ["COUCHE", "Couché"],
                      ["DEBOUT", "Debout"],
                    ]}
                  />
                  <Select
                    label={tx("Apport O₂")}
                    value={physical("oxygenSupport")}
                    onChange={(v) => setPhysical("oxygenSupport", v)}
                    options={[
                      ["AIR_AMBIANT", "Air ambiant"],
                      ["LUNETTES", "Lunettes O₂"],
                      ["MASQUE", "Masque"],
                    ]}
                  />
                  <Select
                    label={tx("Site température")}
                    value={physical("temperatureSite")}
                    onChange={(v) => setPhysical("temperatureSite", v)}
                    options={[
                      ["TYMPANIQUE", "Tympanique"],
                      ["AXILLAIRE", "Axillaire"],
                      ["RECTALE", "Rectale"],
                    ]}
                  />
                  <Text
                    label={tx("Périmètre abdominal (cm)")}
                    value={physical("abdominalCircumference")}
                    onChange={(v) => setPhysical("abdominalCircumference", v)}
                  />
                  <Text
                    label={tx("Périmètre brachial / crânien (cm)")}
                    value={physical("armCircumference")}
                    onChange={(v) => setPhysical("armCircumference", v)}
                  />
                </Grid>
              </>
            )}
            {examPage > 0 && examPage < 10 && (
              <ExamText
                title={txn(physicalPages[examPage])}
                value={physical(
                  [
                    "",
                    "generalState",
                    "palpations",
                    "ent",
                    "cardiovascular",
                    "respiratory",
                    "abdominal",
                    "neurological",
                    "musculoskeletal",
                    "urogenital",
                  ][examPage],
                )}
                onChange={(v) =>
                  setPhysical(
                    [
                      "",
                      "generalState",
                      "palpations",
                      "ent",
                      "cardiovascular",
                      "respiratory",
                      "abdominal",
                      "neurological",
                      "musculoskeletal",
                      "urogenital",
                    ][examPage],
                    v,
                  )
                }
                suggestions={examSuggestions[examPage]}
              />
            )}{" "}
            {examPage === 10 && (
              <>
                <ExamText
                  title={tx("Évaluation fonctionnelle, autonomie et sécurité")}
                  value={physical("functionalSafety")}
                  onChange={(v) => setPhysical("functionalSafety", v)}
                  suggestions={examSuggestions[10]}
                />
                <Grid extra="mt-4">
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-slate-700 dark:text-slate-200">{tx("Spécialité du médecin")}</span>
                    <span className="block rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                      {txn(specialty?.label) || txn(doctorSpecialty) || tx("Non renseignée — à compléter par l’administration")}
                    </span>
                  </label>
                  <Text
                    label={tx("Note du spécialiste")}
                    value={physical("specialistNote")}
                    onChange={(v) => setPhysical("specialistNote", v)}
                    multiline
                  />
                </Grid>
                <Text
                  label={tx("Note d’examen")}
                  value={physical("notes")}
                  onChange={(v) => setPhysical("notes", v)}
                  multiline
                />
              </>
            )}
            {examPage === 11 && specialty && specialtyTemplate && (
              <SpecialtyExam
                template={specialty.template}
                specialty={specialty.label}
                value={value.specialtyExam ?? { values: {} }}
                onChange={(specialtyExam) => onChange({ ...value, specialtyExam })}
                renderField={(label, input) => (
                  <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700 dark:text-slate-200">{txn(label)}</span>{txn(input)}</label>
                )}
              />
            )}
          </Step>
        )}
        {step === 5 && (
          <Step
            title={tx("Examens complémentaires")}
            hint={tx("Les demandes sont rattachées à cette consultation et facturées selon le catalogue officiel.")}
          >
            {txn(examinationsSlot) || <Notice>{tx("Choisissez d’abord un patient puis enregistrez le brouillon pour créer une demande d’examen traçable.")}</Notice>}
          </Step>
        )}
        {step === 6 && (
          <Step
            title={tx("Ordonnance")}
            hint={tx("La prescription utilise exclusivement le catalogue officiel ; aucun tarif n’est fourni par le navigateur.")}
          >
            {txn(prescriptionSlot) || <Notice>{tx("Choisissez d’abord un patient puis enregistrez le brouillon pour prescrire de façon traçable.")}</Notice>}
          </Step>
        )}
        {step === 7 && (
            <Step
              title={tx("Orientation & synthèse")}
              hint={tx("Décision clinique après résultats.")}
            >
              {txn(referralSlot)}
              <Grid>
                {Object.entries(value.orientation).map(([key, current]) => key === "icdCode" ? (
                  <Icd10Picker
                    key={key}
                    label={txn(orientationLabels[key])}
                    code={current}
                    display={value.orientation.diagnosisLabel}
                    onChange={(picked) => patch("orientation", picked.code
                      ? { icdCode: picked.code, diagnosisLabel: value.orientation.diagnosisLabel || picked.display }
                      : { icdCode: "" })}
                  />
                ) : (
                  <Text
                    key={key}
                    label={txn(orientationLabels[key]) || txn(key)}
                    value={current}
                    onChange={(next) => patch("orientation", { [key]: next })}
                  />
                ))}
              </Grid>
            </Step>
          )}
        {step === 8 && (
          <Step
            title={tx("Prise en charge & suivi")}
            hint={tx("La prescription médicamenteuse est sécurisée dans l’onglet Ordonnances.")}
          >
            <Grid>
              <Suggest
                label={tx("Soins non médicamenteux")}
                value={value.care.nonPharma}
                onChange={(nonPharma) => patch("care", { nonPharma })}
                suggestions={[
                  "Kinésithérapie",
                  "Soins infirmiers",
                  "Suivi nutritionnel",
                  "Dispositif médical",
                ]}
              />
              <Text
                label={tx("Objectif thérapeutique")}
                value={value.care.therapeuticGoal}
                onChange={(therapeuticGoal) =>
                  patch("care", { therapeuticGoal })
                }
              />
              <Text
                label={tx("Prochain rendez-vous / délai")}
                value={value.care.nextAppointment}
                onChange={(nextAppointment) =>
                  patch("care", { nextAppointment })
                }
              />
              <Text
                label={tx("Motif du prochain rendez-vous")}
                value={value.care.appointmentReason}
                onChange={(appointmentReason) =>
                  patch("care", { appointmentReason })
                }
              />
              <Text
                label={tx("Bilan avant prochain rendez-vous")}
                value={value.care.controlTests}
                onChange={(controlTests) => patch("care", { controlTests })}
              />
              <Text
                label={tx("Auto-mesures patient")}
                value={value.care.selfMonitoring}
                onChange={(selfMonitoring) => patch("care", { selfMonitoring })}
              />
              <Text
                label={tx("Seuils d’alerte")}
                value={value.care.thresholds}
                onChange={(thresholds) => patch("care", { thresholds })}
              />
              <Text
                label={tx("Consignes de sécurité")}
                value={value.care.safetyInstructions}
                onChange={(safetyInstructions) =>
                  patch("care", { safetyInstructions })
                }
                multiline
              />
            </Grid>
          </Step>
        )}
      </div>
      <footer className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
        <button
          type="button"
          disabled={!step}
          onClick={() => setStep((n) => Math.max(0, n - 1))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
        >
          {tx("Précédent")}
        </button>
        <span className="text-xs text-slate-500">
          {tx("Étape")} {txn(step + 1)} / {steps.length}
        </span>
        <button
          type="button"
          disabled={step === steps.length - 1}
          onClick={() => setStep((n) => Math.min(steps.length - 1, n + 1))}
          className="rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {tx("Suivant")}
        </button>
      </footer>
    </section>
  );
}
const examSuggestions: Record<number, string[]> = {
  1: [
    "Bon état général",
    "État altéré",
    "Faciès algique",
    "Posture antalgique",
    "Orthopnée",
  ],
  2: [
    "Pâleur",
    "Cyanose",
    "Ictère",
    "Déshydratation",
    "Purpura",
    "Adénopathie",
  ],
  3: [
    "Conjonctives pâles",
    "Sclères ictériques",
    "Isocorie",
    "Rhinorrhée",
    "Muqueuse sèche",
  ],
  4: [
    "B1/B2 réguliers",
    "Arythmie",
    "Souffle systolique",
    "Œdèmes",
    "Pouls symétriques",
  ],
  5: [
    "Thorax symétrique",
    "Tirage",
    "MV conservé",
    "Râles crépitants",
    "Sibilants",
  ],
  6: [
    "Abdomen souple",
    "Distension",
    "Défense",
    "Contracture",
    "Murphy positif",
    "BHA présents",
  ],
  7: [
    "Glasgow 15/15",
    "Orienté",
    "Déficit moteur",
    "Pupilles réactives",
    "Babinski",
  ],
  8: [
    "Pas de déformation",
    "Épanchement",
    "Chaleur locale",
    "Amplitude conservée",
    "Lasègue",
  ],
  9: [
    "Fosses lombaires indolores",
    "Giordano",
    "Examen non indiqué",
    "Examen avec consentement",
  ],
  10: [
    "Risque de chute faible",
    "Risque de chute élevé",
    "Autonome",
    "Aide partielle",
    "Dépendant",
  ],
};
const orientationLabels: Record<string, string> = {
  diagnosisType: "Type de diagnostic",
  icdCode: "Diagnostic principal (CIM-10)",
  snomedCode: "Code SNOMED CT",
  diagnosisLabel: "Libellé diagnostic",
  certainty: "Degré de certitude",
  stage: "Sévérité / stade",
  disposition: "Orientation immédiate",
  destination: "Service destinataire",
  urgency: "Degré d’urgence",
  safetyNet: "Critères de redirection",
  specialistOpinion: "Avis spécialisé / RCP",
  rcp: "RCP",
  liaisonType: "Document de liaison",
  liaisonStatus: "Statut du document",
  followUp: "Suivi recommandé",
  delay: "Délai",
};

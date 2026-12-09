import type { ReactNode } from "react";
import { tx, txn } from "../../i18n";

/**
 * Consultation sections specific to the doctor's group of specialties. Every
 * value is entered by the doctor; nothing is computed or interpreted here.
 */
export type SpecialtyExamValue = { specialty?: string; template?: string; values: Record<string, string>; teeth?: Record<string, string> };
type FieldDef = { key: string; label: string; options?: string[]; long?: boolean };
type Section = { title: string; fields: FieldDef[] };

const yesNo = ["Oui", "Non", "Non évalué"];
const decision = (prefix: string): Section => ({ title: "Décision", fields: [
  { key: `${prefix}Decision`, label: "Conduite à tenir", options: ["Traitement médical", "Intervention proposée", "Examens complémentaires", "Avis spécialisé", "Hospitalisation", "Surveillance"] },
  { key: `${prefix}Plan`, label: "Plan et rendez-vous de suivi", long: true },
] });
export const SPECIALTY_TEMPLATES: Record<string, { title: string; sections: Section[] }> = {
  CARDIO: { title: "Cardiologie et vaisseaux", sections: [
    { title: "Symptômes et risque", fields: [
      { key: "chestPain", label: "Douleur thoracique (type, effort, durée)" }, { key: "dyspneaNyha", label: "Dyspnée (classe NYHA)", options: ["I", "II", "III", "IV", "Absente"] },
      { key: "palpitations", label: "Palpitations / syncope" }, { key: "riskFactors", label: "Facteurs de risque (HTA, diabète, tabac, dyslipidémie, hérédité)", long: true },
    ] },
    { title: "Examen", fields: [
      { key: "bpRight", label: "TA bras droit (mmHg)" }, { key: "bpLeft", label: "TA bras gauche (mmHg)" }, { key: "heartSounds", label: "Auscultation cardiaque (souffle, rythme)" },
      { key: "edema", label: "Œdèmes des membres inférieurs", options: ["Absents", "Malléolaires", "Jusqu’aux genoux", "Anasarque"] }, { key: "jugular", label: "Turgescence jugulaire / reflux", options: yesNo },
      { key: "peripheralPulses", label: "Pouls périphériques" }, { key: "ecg", label: "ECG (rythme, axe, anomalies)", long: true }, { key: "echo", label: "Échocardiographie (FEVG, valves)", long: true },
    ] },
    decision("cardio"),
  ] },
  PNEUMO: { title: "Pneumologie et tuberculose", sections: [
    { title: "Symptômes", fields: [
      { key: "cough", label: "Toux (durée, productive)" }, { key: "hemoptysis", label: "Hémoptysie", options: yesNo }, { key: "nightSweats", label: "Sueurs nocturnes / amaigrissement", options: yesNo },
      { key: "mmrc", label: "Dyspnée (échelle mMRC)", options: ["0", "1", "2", "3", "4"] }, { key: "smoking", label: "Tabac (paquets-années) / exposition biomasse" },
      { key: "tbContact", label: "Contact avec un cas de tuberculose", options: yesNo },
    ] },
    { title: "Examen et explorations", fields: [
      { key: "spo2", label: "SpO₂ au repos (%)" }, { key: "lungAuscultation", label: "Auscultation pulmonaire", long: true }, { key: "peakFlow", label: "Débit expiratoire de pointe / spirométrie" },
      { key: "sputum", label: "Expectorations : GeneXpert / microscopie (BK)" }, { key: "chestXray", label: "Radiographie thoracique", long: true },
      { key: "tbCategory", label: "Tuberculose (programme national)", options: ["Non retenue", "Présomptive : examens demandés", "Pulmonaire bactériologiquement confirmée", "Pulmonaire cliniquement diagnostiquée", "Extra-pulmonaire", "Résistante (RR/MDR)"] },
      { key: "tbTreatment", label: "Traitement antituberculeux (phase, date de début, n° de registre)" },
    ] },
    decision("pneumo"),
  ] },
  INFECTIO: { title: "Infectiologie et VIH", sections: [
    { title: "VIH (programme national)", fields: [
      { key: "hivStatus", label: "Statut VIH", options: ["Négatif (test du jour)", "Positif connu", "Nouveau diagnostic", "Inconnu / refus"] },
      { key: "artRegimen", label: "Schéma ARV (ex. TLD) et date de début" }, { key: "adherence", label: "Observance (oublis sur 30 jours)" },
      { key: "viralLoad", label: "Dernière charge virale (copies/mL, date)" }, { key: "cd4", label: "CD4 (cellules/µL, date)" },
      { key: "whoStage", label: "Stade clinique OMS", options: ["1", "2", "3", "4"] }, { key: "prophylaxis", label: "Prophylaxies (cotrimoxazole, isoniazide)" },
    ] },
    { title: "Infection en cours", fields: [
      { key: "fever", label: "Fièvre (durée, courbe)" }, { key: "malariaTest", label: "Test paludisme (TDR / goutte épaisse)", options: ["Positif", "Négatif", "Non fait"] },
      { key: "focus", label: "Foyer infectieux suspecté" }, { key: "antibiotics", label: "Antibiothérapie (molécule, durée, adaptée à l’antibiogramme)", long: true },
    ] },
    decision("infectio"),
  ] },
  ENDOCRINO: { title: "Diabète et endocrinologie", sections: [
    { title: "Suivi", fields: [
      { key: "diabetesType", label: "Type de diabète", options: ["Type 1", "Type 2", "Gestationnel", "Autre", "Pas de diabète"] },
      { key: "hba1c", label: "HbA1c (%), date" }, { key: "fastingGlucose", label: "Glycémie à jeun (g/L)" }, { key: "selfMonitoring", label: "Autosurveillance (carnet)" },
      { key: "hypoglycemia", label: "Hypoglycémies (fréquence)" }, { key: "treatment", label: "Traitement (ADO, insuline, doses)", long: true },
    ] },
    { title: "Complications", fields: [
      { key: "feet", label: "Examen des pieds (monofilament, plaies)", options: ["Normal", "Neuropathie", "Plaie", "Amputation"] },
      { key: "fundus", label: "Fond d’œil (date)" }, { key: "albuminuria", label: "Microalbuminurie / créatinine" }, { key: "thyroid", label: "Thyroïde (palpation, TSH)" },
    ] },
    decision("endocrino"),
  ] },
  NEPHRO: { title: "Néphrologie", sections: [
    { title: "Fonction rénale", fields: [
      { key: "creatinine", label: "Créatinine (µmol/L), date" }, { key: "egfr", label: "DFG estimé (mL/min/1,73 m²)" },
      { key: "ckdStage", label: "Stade de maladie rénale chronique", options: ["G1", "G2", "G3a", "G3b", "G4", "G5", "Insuffisance rénale aiguë"] },
      { key: "proteinuria", label: "Protéinurie / albuminurie" }, { key: "diuresis", label: "Diurèse (mL/24 h)" }, { key: "potassium", label: "Kaliémie (mmol/L)" },
    ] },
    { title: "Prise en charge", fields: [
      { key: "edemaNephro", label: "Œdèmes / état d’hydratation" }, { key: "anemia", label: "Anémie (Hb, EPO, fer)" }, { key: "dialysisPlan", label: "Préparation à la dialyse (fistule, information)", options: ["Non nécessaire", "À discuter", "Fistule à créer", "Dialyse débutée"] },
      { key: "nephrotoxics", label: "Médicaments néphrotoxiques à adapter", long: true },
    ] },
    decision("nephro"),
  ] },
  DERMATO: { title: "Dermatologie", sections: [
    { title: "Lésions", fields: [
      { key: "lesionType", label: "Lésion élémentaire", options: ["Macule", "Papule", "Nodule", "Vésicule / bulle", "Pustule", "Ulcération", "Plaque", "Squames", "Autre"] },
      { key: "distribution", label: "Topographie et extension (% surface)" }, { key: "evolution", label: "Ancienneté et évolution" }, { key: "pruritus", label: "Prurit", options: yesNo },
      { key: "mucosa", label: "Atteinte muqueuse", options: yesNo }, { key: "photoTaken", label: "Photographie au dossier", options: yesNo },
      { key: "dermatoDescription", label: "Description dermatologique", long: true }, { key: "biopsy", label: "Biopsie / prélèvement mycologique" },
    ] },
    decision("dermato"),
  ] },
  ORTHO: { title: "Appareil locomoteur (orthopédie, traumatologie, rhumatologie)", sections: [
    { title: "Examen", fields: [
      { key: "mechanism", label: "Mécanisme du traumatisme / début des douleurs" }, { key: "jointSite", label: "Articulation / segment" },
      { key: "laterality", label: "Côté", options: ["Droit", "Gauche", "Bilatéral"] }, { key: "painScale", label: "Douleur (EVA 0-10)" },
      { key: "rangeOfMotion", label: "Mobilité (amplitudes)" }, { key: "deformity", label: "Déformation / œdème / impotence" },
      { key: "neurovascular", label: "Examen vasculo-nerveux distal", options: ["Normal", "Anormal"] }, { key: "imaging", label: "Imagerie (radiographie, échographie)", long: true },
    ] },
    { title: "Décision", fields: [
      { key: "orthoDecision", label: "Conduite à tenir", options: ["Traitement fonctionnel", "Immobilisation (plâtre, attelle)", "Réduction", "Intervention proposée", "Kinésithérapie", "Infiltration"] },
      { key: "immobilization", label: "Immobilisation (type, durée)" }, { key: "orthoPlan", label: "Plan, appui autorisé, suivi radiologique", long: true },
    ] },
  ] },
  GASTRO: { title: "Gastro-entérologie et hépatologie", sections: [
    { title: "Symptômes et examen", fields: [
      { key: "abdominalPain", label: "Douleur abdominale (siège, type)" }, { key: "transit", label: "Transit (diarrhée, constipation, sang)" },
      { key: "giBleeding", label: "Hémorragie digestive", options: ["Non", "Hématémèse", "Méléna", "Rectorragie"] }, { key: "jaundice", label: "Ictère", options: yesNo },
      { key: "ascites", label: "Ascite", options: yesNo }, { key: "liverTests", label: "Bilan hépatique / sérologies hépatites B et C" },
      { key: "endoscopy", label: "Endoscopie (fibroscopie, coloscopie)", long: true }, { key: "abdominalUltrasound", label: "Échographie abdominale", long: true },
    ] },
    decision("gastro"),
  ] },
  URO: { title: "Urologie", sections: [
    { title: "Symptômes et examen", fields: [
      { key: "luts", label: "Troubles mictionnels (dysurie, pollakiurie, rétention)" }, { key: "hematuria", label: "Hématurie", options: yesNo },
      { key: "ipss", label: "Score IPSS (0-35)" }, { key: "renalColic", label: "Colique néphrétique", options: yesNo }, { key: "dre", label: "Toucher rectal (prostate)" },
      { key: "psa", label: "PSA (ng/mL), date" }, { key: "urineCulture", label: "ECBU" }, { key: "uroImaging", label: "Échographie / imagerie", long: true },
    ] },
    decision("uro"),
  ] },
  PSY: { title: "Psychiatrie et addictions", sections: [
    { title: "Évaluation", fields: [
      { key: "presentation", label: "Présentation et contact" }, { key: "mood", label: "Humeur / affects" }, { key: "thought", label: "Pensée (cours, contenu, délire)" },
      { key: "perception", label: "Perceptions (hallucinations)" }, { key: "insight", label: "Conscience des troubles", options: ["Bonne", "Partielle", "Absente"] },
      { key: "suicideRisk", label: "Risque suicidaire évalué", options: ["Faible", "Modéré", "Élevé : mesure de protection immédiate", "Non évalué"] },
      { key: "substances", label: "Consommations (alcool, cannabis, autres)" }, { key: "phq9", label: "Score PHQ-9 / échelle utilisée" },
      { key: "psyNotes", label: "Observation psychiatrique", long: true },
    ] },
    decision("psy"),
  ] },
  OPHTALMO: { title: "Ophtalmologie", sections: [
    { title: "Examen", fields: [
      { key: "vaRight", label: "Acuité visuelle OD (de loin, corrigée)" }, { key: "vaLeft", label: "Acuité visuelle OG (de loin, corrigée)" },
      { key: "refraction", label: "Réfraction" }, { key: "iopRight", label: "Tension oculaire OD (mmHg)" }, { key: "iopLeft", label: "Tension oculaire OG (mmHg)" },
      { key: "anteriorSegment", label: "Segment antérieur (lampe à fente)", long: true }, { key: "fundusExam", label: "Fond d’œil", long: true },
      { key: "redEye", label: "Œil rouge / douleur / baisse brutale de vision", options: yesNo },
    ] },
    decision("ophtalmo"),
  ] },
  SURGICAL: { title: "Évaluation chirurgicale", sections: [
    { title: "Indication", fields: [
      { key: "surgicalIndication", label: "Indication opératoire discutée", long: true },
      { key: "site", label: "Site / organe" }, { key: "laterality", label: "Latéralité", options: ["Droite", "Gauche", "Bilatérale", "Médiane", "Sans objet"] },
      { key: "urgency", label: "Caractère", options: ["Programmé", "Urgent différé", "Urgence immédiate"] },
    ] },
    { title: "Décision", fields: [
      { key: "surgicalDecision", label: "Décision", options: ["Intervention proposée", "Surveillance", "Avis complémentaire", "Pas d’indication chirurgicale"] },
      { key: "consentDiscussed", label: "Bénéfices / risques expliqués au patient", options: yesNo },
      { key: "anesthesiaConsult", label: "Consultation d’anesthésie à prévoir", options: yesNo },
      { key: "surgicalNotes", label: "Remarques du chirurgien", long: true },
    ] },
  ] },
  WOMEN: { title: "Gynécologie & obstétrique", sections: [
    { title: "Contexte", fields: [
      { key: "lmp", label: "Date des dernières règles (DDR)" }, { key: "gestationalAge", label: "Terme (SA + jours), tel qu’établi" },
      { key: "gravida", label: "Gestité (G)" }, { key: "parity", label: "Parité (P)" }, { key: "livingChildren", label: "Enfants vivants" },
      { key: "contraception", label: "Contraception" }, { key: "lastSmear", label: "Dernier frottis / dépistage" },
    ] },
    { title: "Examen", fields: [
      { key: "fundalHeight", label: "Hauteur utérine (cm)" }, { key: "fetalHeart", label: "Bruits du cœur fœtal" },
      { key: "fetalMovements", label: "Mouvements actifs perçus", options: yesNo }, { key: "cervix", label: "Col (toucher vaginal)" },
      { key: "bleeding", label: "Saignements / pertes" }, { key: "breasts", label: "Examen des seins" },
      { key: "obstetricNotes", label: "Remarques", long: true },
    ] },
  ] },
  PEDIATRIC: { title: "Pédiatrie", sections: [
    { title: "Croissance", fields: [
      { key: "weightKg", label: "Poids (kg)" }, { key: "heightCm", label: "Taille (cm)" }, { key: "headCircumference", label: "Périmètre crânien (cm)" },
      { key: "growthCurve", label: "Position sur la courbe (relevée par vous)" }, { key: "feeding", label: "Alimentation" },
    ] },
    { title: "Développement & prévention", fields: [
      { key: "development", label: "Développement psychomoteur" }, { key: "vaccination", label: "Statut vaccinal (carnet)", options: ["À jour", "En retard", "Carnet absent"] },
      { key: "caregiver", label: "Accompagnant / informateur" }, { key: "pediatricNotes", label: "Remarques", long: true },
    ] },
  ] },
  NEURO: { title: "Examen neurologique & psychique", sections: [
    { title: "Neurologie", fields: [
      { key: "glasgow", label: "Glasgow (3-15)" }, { key: "orientation", label: "Orientation temps / espace" },
      { key: "cranialNerves", label: "Paires crâniennes" }, { key: "motor", label: "Motricité / déficit" }, { key: "sensory", label: "Sensibilité" },
      { key: "reflexes", label: "Réflexes" }, { key: "gait", label: "Marche / équilibre" }, { key: "language", label: "Langage" },
    ] },
    { title: "État psychique", fields: [
      { key: "mood", label: "Humeur / affect" }, { key: "thought", label: "Pensée / perceptions" }, { key: "insight", label: "Conscience des troubles" },
      { key: "riskAssessed", label: "Risque pour soi ou autrui évalué", options: ["Évalué : pas de risque immédiat", "Évalué : risque, mesures prises", "Non évalué"] },
      { key: "neuroNotes", label: "Remarques", long: true },
    ] },
  ] },
  SENSORY: { title: "Yeux, oreilles, nez, gorge", sections: [
    { title: "Vision", fields: [
      { key: "vaRight", label: "Acuité visuelle OD" }, { key: "vaLeft", label: "Acuité visuelle OG" },
      { key: "iopRight", label: "Tension oculaire OD" }, { key: "iopLeft", label: "Tension oculaire OG" }, { key: "fundus", label: "Fond d’œil" },
    ] },
    { title: "ORL", fields: [
      { key: "otoscopyRight", label: "Otoscopie droite" }, { key: "otoscopyLeft", label: "Otoscopie gauche" }, { key: "hearing", label: "Audition" },
      { key: "nose", label: "Nez / sinus" }, { key: "throat", label: "Gorge / larynx / voix" }, { key: "sensoryNotes", label: "Remarques", long: true },
    ] },
  ] },
  DENTAL: { title: "Examen bucco-dentaire", sections: [
    { title: "Bouche", fields: [
      { key: "hygiene", label: "Hygiène bucco-dentaire", options: ["Bonne", "Moyenne", "Mauvaise"] }, { key: "gums", label: "Gencives / parodonte" },
      { key: "mucosa", label: "Muqueuses" }, { key: "occlusion", label: "Occlusion / ATM" }, { key: "dentalPlan", label: "Plan de traitement", long: true },
    ] },
  ] },
  PREVENTION: { title: "Prévention & aptitude", sections: [
    { title: "Contexte", fields: [
      { key: "visitType", label: "Type de visite", options: ["Embauche", "Périodique", "Reprise", "Dépistage", "Voyage", "Scolaire", "Autre"] },
      { key: "exposure", label: "Poste / expositions" }, { key: "vaccinations", label: "Vaccinations", options: ["À jour", "À compléter", "Inconnu"] },
    ] },
    { title: "Conclusion", fields: [
      { key: "fitness", label: "Avis d’aptitude", options: ["Apte", "Apte avec restrictions", "Inapte temporaire", "Inapte", "Sans objet"] },
      { key: "restrictions", label: "Restrictions / aménagements" }, { key: "preventionAdvice", label: "Conseils de prévention", long: true },
    ] },
  ] },
  CRITICAL: { title: "Évaluation d’urgence & anesthésie", sections: [
    { title: "Urgence", fields: [
      { key: "abcde", label: "ABCDE", long: true }, { key: "severity", label: "Score de gravité utilisé (nom et valeur)" },
    ] },
    { title: "Anesthésie", fields: [
      { key: "asa", label: "Classe ASA (évaluée par vous)", options: ["I", "II", "III", "IV", "V", "VI", "Non évaluée"] },
      { key: "mallampati", label: "Mallampati", options: ["I", "II", "III", "IV", "Non évalué"] },
      { key: "fasting", label: "Heure du dernier repas / boisson" }, { key: "anesthesiaHistory", label: "Antécédents anesthésiques" },
      { key: "criticalNotes", label: "Remarques", long: true },
    ] },
  ] },
};

const FDI_ROWS = [[18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28], [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]];
const TOOTH_STATES = ["", "Saine", "Carie", "Obturée", "Absente", "À extraire", "Couronne", "Implant", "Fracturée"];

export function SpecialtyExam({ template, specialty, value, onChange, renderField }: {
  template: string; specialty: string; value: SpecialtyExamValue; onChange: (value: SpecialtyExamValue) => void;
  renderField: (label: string, input: ReactNode) => ReactNode;
}) {
  const def = SPECIALTY_TEMPLATES[template];
  if (!def) return null;
  const set = (key: string, text: string) => onChange({ ...value, specialty, template, values: { ...value.values, [key]: text } });
  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-aulia-teal dark:border-slate-700 dark:bg-slate-900 dark:text-white";
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">{tx("Rubriques propres à :")} <strong>{txn(specialty)}</strong>{tx(". Elles complètent l’examen général et sont enregistrées dans la consultation.")}</p>
      {def.sections.map((section) => (
        <div key={section.title}>
          <h4 className="mb-2 text-sm font-bold text-aulia-navy dark:text-white">{txn(section.title)}</h4>
          <div className="grid gap-3 md:grid-cols-2">
            {section.fields.map((field) => (
              <div key={field.key} className={field.long ? "md:col-span-2" : ""}>
                {renderField(field.label, field.options ? (
                  <select className={input} value={value.values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)}>
                    <option value="">—</option>{field.options.map((option) => <option key={option} value={option}>{txn(option)}</option>)}
                  </select>
                ) : field.long ? (
                  <textarea className={input} rows={2} value={value.values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)} />
                ) : (
                  <input className={input} value={value.values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)} />
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
      {template === "DENTAL" && (
        <div>
          <h4 className="mb-2 text-sm font-bold text-aulia-navy dark:text-white">{tx("Schéma dentaire (numérotation FDI)")}</h4>
          <div className="overflow-x-auto">
            {FDI_ROWS.map((row, index) => (
              <div key={index} className="mb-1 flex gap-1">
                {row.map((tooth) => {
                  const state = value.teeth?.[tooth] ?? "";
                  return (
                    <label key={tooth} className={`flex w-16 shrink-0 flex-col items-center rounded border p-1 text-xs ${state && state !== "Saine" ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30" : "border-slate-200 dark:border-slate-700"}`}>
                      <span className="font-bold">{txn(tooth)}</span>
                      <select className="w-full bg-transparent text-xs" value={state} onChange={(e) => onChange({ ...value, specialty, template, teeth: { ...(value.teeth ?? {}), [tooth]: e.target.value } })}>
                        {TOOTH_STATES.map((option) => <option key={option} value={option}>{txn(option) || "—"}</option>)}
                      </select>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

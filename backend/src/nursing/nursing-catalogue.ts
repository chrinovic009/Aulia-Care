/**
 * Nursing services of an establishment and the gestures (care acts) proper to
 * each one. A nurse keeps the single NURSE role and receives a service
 * assignment; the service decides which gestures and competencies are shown
 * and which acts the nurse may record. This catalogue is the one source of
 * truth: the server validates every act against it and the web application
 * builds its forms from it (GET /nursing/catalogue).
 */

export type NursingFamilyCode = 'HOSPITALIZATION' | 'CRITICAL_CARE' | 'TECHNICAL' | 'OUTPATIENT_CARE' | 'MANAGEMENT';

export type NursingServiceCode =
  | 'INTERNAL_MEDICINE' | 'SURGICAL_WARD' | 'PEDIATRICS' | 'NEONATOLOGY' | 'GYNECOLOGY' | 'MATERNITY'
  | 'EMERGENCY' | 'INTENSIVE_CARE' | 'OPERATING_ROOM' | 'RECOVERY_ROOM'
  | 'DIALYSIS' | 'ONCOLOGY' | 'PSYCHIATRY'
  | 'OUTPATIENT' | 'PUBLIC_HEALTH' | 'INFECTION_CONTROL'
  | 'HEAD_NURSE' | 'NURSING_DIRECTOR';

export type Option = { value: string; label: string; alert?: boolean };
type Base = { key: string; label: string; required?: boolean; help?: string };
export type NumberField = Base & { type: 'number'; unit?: string; min: number; max: number; step?: number; alertBelow?: number; alertAbove?: number };
export type SelectField = Base & { type: 'select'; options: Option[] };
export type ChecklistField = Base & { type: 'checklist'; items: Option[]; requireAll?: boolean };
export type TextField = Base & { type: 'text' | 'textarea'; maxLength: number };
export type BooleanField = Base & { type: 'boolean'; alertWhen?: boolean };
export type DateField = Base & { type: 'date' | 'time' };
export type ActField = NumberField | SelectField | ChecklistField | TextField | BooleanField | DateField;

/** A value computed from the form (score, balance, difference, percentage). */
export type ActCompute = {
  key: string;
  label: string;
  unit?: string;
  plus?: string[];
  minus?: string[];
  /** Percentage = numerator / denominator * 100. */
  percent?: { numerator: string; denominator: string };
  alertBelow?: number;
  alertAbove?: number;
  alertLabel?: string;
};

/** What the act is about: a patient, the unit itself, or a member of staff. */
export type ActSubject = 'patient' | 'unit' | 'staff';

export type ActDefinition = {
  code: string;
  label: string;
  icon: string;
  description: string;
  subject: ActSubject;
  fields: ActField[];
  compute?: ActCompute;
  /** Recorded through a dedicated pathway (e.g. the antenatal visit opened by the reception), never directly. */
  flow?: 'antenatal';
};

export type NursingServiceDefinition = {
  code: NursingServiceCode;
  family: NursingFamilyCode;
  label: string;
  icon: string;
  description: string;
  competencies: string[];
  acts: ActDefinition[];
};

export const NURSING_FAMILIES: Record<NursingFamilyCode, { label: string; description: string; tone: string }> = {
  HOSPITALIZATION: { label: 'Services d’hospitalisation', description: 'Patients hospitalisés : soins, surveillance et traitements au quotidien.', tone: 'teal' },
  CRITICAL_CARE: { label: 'Soins critiques', description: 'Urgences, réanimation et bloc : décisions rapides et surveillance rapprochée.', tone: 'rose' },
  TECHNICAL: { label: 'Services techniques', description: 'Soins spécialisés : dialyse, cancérologie, santé mentale.', tone: 'violet' },
  OUTPATIENT_CARE: { label: 'Hors hospitalisation', description: 'Consultations, vaccination, santé publique et hygiène.', tone: 'sky' },
  MANAGEMENT: { label: 'Postes d’encadrement', description: 'Organisation des équipes, compétences et qualité des soins.', tone: 'amber' },
};

/* ----- Reusable fields ---------------------------------------------------- */
const opt = (value: string, label: string, alert?: boolean): Option => (alert ? { value, label, alert } : { value, label });
const notes = (label = 'Observations'): TextField => ({ key: 'notes', label, type: 'textarea', maxLength: 2000 });
const temperature: NumberField = { key: 'temperature', label: 'Température', type: 'number', unit: '°C', min: 30, max: 45, step: 0.1, alertBelow: 35.5, alertAbove: 38.5 };
const systolic: NumberField = { key: 'systolic', label: 'Tension systolique', type: 'number', unit: 'mmHg', min: 40, max: 260, alertBelow: 90, alertAbove: 180 };
const diastolic: NumberField = { key: 'diastolic', label: 'Tension diastolique', type: 'number', unit: 'mmHg', min: 20, max: 160, alertAbove: 110 };
const heartRate: NumberField = { key: 'heartRate', label: 'Pouls', type: 'number', unit: 'bpm', min: 20, max: 250, alertBelow: 50, alertAbove: 120 };
const respiratoryRate: NumberField = { key: 'respiratoryRate', label: 'Fréquence respiratoire', type: 'number', unit: '/min', min: 4, max: 80, alertBelow: 10, alertAbove: 24 };
const spo2: NumberField = { key: 'spo2', label: 'Saturation (SpO₂)', type: 'number', unit: '%', min: 40, max: 100, alertBelow: 92 };
const pain: NumberField = { key: 'painScore', label: 'Douleur (EVA 0 à 10)', type: 'number', min: 0, max: 10, alertAbove: 6 };
const weightKg: NumberField = { key: 'weight', label: 'Poids', type: 'number', unit: 'kg', min: 0.3, max: 300, step: 0.1 };
const consciousness: SelectField = {
  key: 'consciousness', label: 'Conscience (ACVPU)', type: 'select',
  // NEWS2: any level other than "alert" (including new confusion) scores 3.
  options: [opt('A', 'Alerte'), opt('C', 'Confusion nouvelle', true), opt('V', 'Répond à la voix', true), opt('P', 'Répond à la douleur', true), opt('U', 'Ne répond pas', true)],
};
/** Supplemental oxygen at the time of the measurement (NEWS2: 2 points). */
const oxygen: BooleanField = { key: 'oxygen', label: 'Sous oxygène', type: 'boolean', help: 'Lunettes, masque ou ventilation au moment de la mesure.' };
const route: SelectField = {
  key: 'route', label: 'Voie', type: 'select', required: true,
  options: [opt('ORAL', 'Orale'), opt('IV', 'Intraveineuse'), opt('IM', 'Intramusculaire'), opt('SC', 'Sous-cutanée'), opt('RECTAL', 'Rectale'), opt('INHALED', 'Inhalée'), opt('TOPICAL', 'Cutanée')],
};
const fiveRights: ChecklistField = {
  key: 'checks', label: 'Règle des 5 B', type: 'checklist', requireAll: true,
  items: [opt('patient', 'Bon patient'), opt('drug', 'Bon médicament'), opt('dose', 'Bonne dose'), opt('route', 'Bonne voie'), opt('time', 'Bon moment')],
};
/** A scored item: `labels[i]` is worth `first + i` points. */
const score = (key: string, label: string, first: 0 | 1, labels: string[]): SelectField => ({
  key, label, type: 'select', required: true,
  options: labels.map((text, index) => opt(String(first + index), `${first + index} — ${text}`)),
});

const vitalsAct = (code = 'VITALS', label = 'Surveillance des constantes'): ActDefinition => ({
  code, label, icon: 'HeartPulse', subject: 'patient',
  description: 'Constantes vitales, douleur et état de conscience.',
  fields: [temperature, systolic, diastolic, heartRate, respiratoryRate, spo2, oxygen, pain, consciousness, notes()],
});
const medicationAct: ActDefinition = {
  code: 'MEDICATION', label: 'Administration des traitements', icon: 'Pill', subject: 'patient',
  description: 'Traitement prescrit donné au patient, contrôlé par la règle des 5 B.',
  fields: [
    { key: 'drug', label: 'Médicament', type: 'text', required: true, maxLength: 160 },
    { key: 'dose', label: 'Dose', type: 'text', required: true, maxLength: 80 },
    route, fiveRights,
    { key: 'reaction', label: 'Réaction indésirable observée', type: 'boolean', alertWhen: true },
    notes(),
  ],
};
/** General nursing care: one act for the everyday gestures, documented in a few taps. */
const nursingCareAct: ActDefinition = {
  code: 'NURSING_CARE', label: 'Soins infirmiers', icon: 'Bandage', subject: 'patient',
  description: 'Injections, perfusions, pansements, prélèvements et hygiène réalisés.',
  fields: [
    { key: 'gestures', label: 'Soins réalisés', type: 'checklist', items: [opt('injection', 'Injection'), opt('infusion', 'Pose ou surveillance de perfusion'), opt('dressing', 'Pansement'), opt('sample', 'Prélèvement'), opt('hygiene', 'Toilette et hygiène'), opt('catheter', 'Sonde ou cathéter'), opt('positioning', 'Prévention d’escarres (mobilisation)')] },
    { key: 'infusionSite', label: 'Point de perfusion', type: 'select', options: [opt('OK', 'Propre, perméable'), opt('RED', 'Rougeur ou douleur', true), opt('INFILTRATED', 'Infiltrée', true), opt('NONE', 'Pas de perfusion')] },
    pain, notes(),
  ],
};
/** Targeted transmission (data, action, result): the hand-off of what the next team must know. */
const transmissionAct: ActDefinition = {
  code: 'TRANSMISSION', label: 'Transmissions', icon: 'MessagesSquare', subject: 'patient',
  description: 'Transmission ciblée pour la relève : cible, données, actions, résultats.',
  fields: [
    { key: 'target', label: 'Cible (problème suivi)', type: 'text', required: true, maxLength: 160 },
    { key: 'data', label: 'Données observées', type: 'textarea', required: true, maxLength: 2000 },
    { key: 'actions', label: 'Actions réalisées', type: 'textarea', maxLength: 2000 },
    { key: 'result', label: 'Résultat et ce qui reste à faire', type: 'textarea', maxLength: 2000 },
    { key: 'urgent', label: 'À signaler en priorité à la relève', type: 'boolean', alertWhen: true },
  ],
};
const incidentAct: ActDefinition = {
  code: 'INCIDENT_REVIEW', label: 'Événements indésirables', icon: 'TriangleAlert', subject: 'unit',
  description: 'Analyse d’un événement indésirable et mesures prises.',
  fields: [
    { key: 'category', label: 'Catégorie', type: 'select', required: true, options: [opt('MEDICATION', 'Erreur médicamenteuse'), opt('FALL', 'Chute'), opt('PRESSURE_ULCER', 'Escarre'), opt('INFECTION', 'Infection'), opt('EQUIPMENT', 'Matériel'), opt('OTHER', 'Autre')] },
    { key: 'severity', label: 'Gravité', type: 'select', required: true, options: [opt('MINOR', 'Mineure'), opt('MODERATE', 'Modérée', true), opt('SEVERE', 'Grave', true)] },
    { key: 'description', label: 'Ce qui s’est passé', type: 'textarea', required: true, maxLength: 2000 },
    { key: 'actions', label: 'Mesures prises', type: 'textarea', required: true, maxLength: 2000 },
  ],
};
const competencyAct: ActDefinition = {
  code: 'COMPETENCY_EVALUATION', label: 'Évaluation des compétences', icon: 'Award', subject: 'staff',
  description: 'Évaluer un infirmier sur une compétence de son service.',
  fields: [
    { key: 'competency', label: 'Compétence évaluée', type: 'text', required: true, maxLength: 200 },
    { key: 'level', label: 'Niveau', type: 'select', required: true, options: [opt('NOT_ACQUIRED', 'Non acquise', true), opt('IN_PROGRESS', 'En cours d’acquisition'), opt('ACQUIRED', 'Acquise'), opt('EXPERT', 'Maîtrisée — peut former')] },
    notes('Commentaire et objectifs'),
  ],
};

/* ----- The 18 services --------------------------------------------------- */
export const NURSING_SERVICES: NursingServiceDefinition[] = [
  {
    code: 'INTERNAL_MEDICINE', family: 'HOSPITALIZATION', label: 'Médecine interne', icon: 'Stethoscope',
    description: 'Patients hospitalisés pour des maladies générales : paludisme grave, diabète, hypertension…',
    competencies: ['Surveillance clinique et détection de l’aggravation', 'Administration sécurisée des traitements', 'Glycémie et insulinothérapie', 'Prévention des escarres et des chutes', 'Éducation du patient et de sa famille'],
    acts: [
      vitalsAct(),
      {
        code: 'GLYCEMIA', label: 'Glycémie capillaire', icon: 'Droplet', subject: 'patient',
        description: 'Contrôle de la glycémie et insuline donnée.',
        fields: [
          { key: 'glycemia', label: 'Glycémie', type: 'number', unit: 'g/L', min: 0.1, max: 6, step: 0.01, required: true, alertBelow: 0.7, alertAbove: 2.5 },
          { key: 'moment', label: 'Moment', type: 'select', required: true, options: [opt('FASTING', 'À jeun'), opt('BEFORE_MEAL', 'Avant repas'), opt('AFTER_MEAL', 'Après repas'), opt('BEDTIME', 'Au coucher'), opt('CONTROL', 'Contrôle')] },
          { key: 'insulinUnits', label: 'Insuline donnée', type: 'number', unit: 'UI', min: 0, max: 100 },
          notes(),
        ],
      },
      medicationAct,
      nursingCareAct,
      transmissionAct,
    ],
  },
  {
    code: 'SURGICAL_WARD', family: 'HOSPITALIZATION', label: 'Chirurgie', icon: 'Scissors',
    description: 'Soins avant et après les opérations, pansements et surveillance des drains.',
    competencies: ['Préparation préopératoire', 'Surveillance postopératoire', 'Pansements simples et complexes', 'Gestion des drains et sondes', 'Évaluation et traitement de la douleur'],
    acts: [
      {
        code: 'PREOP_PREP', label: 'Préparation préopératoire', icon: 'ClipboardCheck', subject: 'patient',
        description: 'Le patient est prêt pour le bloc : tout est vérifié.',
        fields: [
          { key: 'checks', label: 'Vérifications', type: 'checklist', requireAll: true, items: [opt('fasting', 'À jeun selon la consigne'), opt('shower', 'Douche antiseptique'), opt('jewels', 'Bijoux et prothèses retirés'), opt('consent', 'Consentement signé'), opt('workup', 'Bilan préopératoire au dossier'), opt('iv', 'Voie veineuse posée')] },
          { key: 'operationTime', label: 'Heure prévue au bloc', type: 'time' },
          notes(),
        ],
      },
      {
        code: 'WOUND_CARE', label: 'Pansement et plaie', icon: 'Bandage', subject: 'patient',
        description: 'Réfection du pansement, aspect de la plaie et des drains.',
        fields: [
          { key: 'site', label: 'Localisation', type: 'text', required: true, maxLength: 120 },
          { key: 'aspect', label: 'Aspect de la plaie', type: 'select', required: true, options: [opt('CLEAN', 'Propre'), opt('INFLAMED', 'Inflammatoire'), opt('OOZING', 'Suintante'), opt('INFECTED', 'Infectée', true), opt('NECROTIC', 'Nécrotique', true)] },
          { key: 'drainOutput', label: 'Liquide de drainage', type: 'number', unit: 'ml', min: 0, max: 3000 },
          pain, notes(),
        ],
      },
      {
        code: 'POSTOP_WATCH', label: 'Surveillance postopératoire', icon: 'Activity', subject: 'patient',
        description: 'Constantes, saignement et diurèse après l’intervention.',
        fields: [
          systolic, heartRate, spo2, pain,
          { key: 'bleeding', label: 'Saignement', type: 'select', required: true, options: [opt('NONE', 'Aucun'), opt('MINIMAL', 'Minime'), opt('MODERATE', 'Modéré', true), opt('HEAVY', 'Important', true)] },
          { key: 'diuresis', label: 'Diurèse', type: 'number', unit: 'ml', min: 0, max: 5000 },
          { key: 'nausea', label: 'Nausées ou vomissements', type: 'boolean' },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'PEDIATRICS', family: 'HOSPITALIZATION', label: 'Pédiatrie', icon: 'Baby',
    description: 'Enfants hospitalisés : croissance, hydratation et doses adaptées au poids.',
    competencies: ['Constantes et signes de danger chez l’enfant', 'Calcul des doses selon le poids', 'Réhydratation (plans A, B, C)', 'Dépistage de la malnutrition', 'Accompagnement des parents'],
    acts: [
      {
        code: 'PEDIATRIC_VITALS', label: 'Constantes et croissance', icon: 'Ruler', subject: 'patient',
        description: 'Poids, taille, périmètre brachial et constantes de l’enfant.',
        fields: [
          { ...weightKg, required: true },
          { key: 'height', label: 'Taille', type: 'number', unit: 'cm', min: 30, max: 200 },
          { key: 'muac', label: 'Périmètre brachial (PB)', type: 'number', unit: 'mm', min: 60, max: 300, alertBelow: 125, help: 'Moins de 125 mm : malnutrition aiguë.' },
          temperature, { ...heartRate, alertAbove: 160, alertBelow: 70 }, { ...respiratoryRate, alertAbove: 50 }, spo2, notes(),
        ],
      },
      {
        code: 'DEHYDRATION', label: 'Déshydratation', icon: 'GlassWater', subject: 'patient',
        description: 'Évaluation de la déshydratation et plan de réhydratation.',
        fields: [
          { key: 'state', label: 'État', type: 'select', required: true, options: [opt('NONE', 'Pas de déshydratation'), opt('SOME', 'Signes évidents', true), opt('SEVERE', 'Déshydratation sévère', true)] },
          { key: 'plan', label: 'Plan de traitement', type: 'select', required: true, options: [opt('A', 'Plan A — à domicile'), opt('B', 'Plan B — SRO sous surveillance'), opt('C', 'Plan C — perfusion')] },
          { key: 'volume', label: 'Volume donné', type: 'number', unit: 'ml', min: 0, max: 5000 },
          notes(),
        ],
      },
      {
        code: 'PEDIATRIC_DOSE', label: 'Administration pédiatrique', icon: 'Syringe', subject: 'patient',
        description: 'Dose calculée selon le poids et vérifiée par un second soignant.',
        fields: [
          { key: 'drug', label: 'Médicament', type: 'text', required: true, maxLength: 160 },
          { ...weightKg, required: true },
          { key: 'dose', label: 'Dose donnée', type: 'text', required: true, maxLength: 80 },
          route,
          { key: 'doubleCheck', label: 'Calcul vérifié par un second soignant', type: 'boolean', required: true, alertWhen: false },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'NEONATOLOGY', family: 'HOSPITALIZATION', label: 'Néonatologie', icon: 'Sprout',
    description: 'Nouveau-nés et prématurés : couveuse, alimentation, cordon et méthode kangourou.',
    competencies: ['Score d’Apgar et réanimation néonatale', 'Surveillance en couveuse', 'Alimentation du nouveau-né', 'Soins du cordon et prévention des infections', 'Méthode mère kangourou'],
    acts: [
      {
        code: 'APGAR', label: 'Score d’Apgar', icon: 'Gauge', subject: 'patient',
        description: 'Évaluation du nouveau-né à 1, 5 et 10 minutes.',
        fields: [
          { key: 'minute', label: 'Moment', type: 'select', required: true, options: [opt('1', '1 minute'), opt('5', '5 minutes'), opt('10', '10 minutes')] },
          score('heart', 'Fréquence cardiaque', 0, ['Absente', 'Moins de 100', '100 ou plus']),
          score('breathing', 'Respiration', 0, ['Absente', 'Faible, irrégulière', 'Vigoureuse, cri']),
          score('tone', 'Tonus', 0, ['Flasque', 'Flexion légère', 'Mouvements actifs']),
          score('reflex', 'Réactivité', 0, ['Nulle', 'Grimace', 'Cri, toux']),
          score('color', 'Coloration', 0, ['Bleue ou pâle', 'Extrémités bleues', 'Rose']),
          notes(),
        ],
        compute: { key: 'apgar', label: 'Score d’Apgar', unit: '/10', plus: ['heart', 'breathing', 'tone', 'reflex', 'color'], alertBelow: 7, alertLabel: 'Apgar inférieur à 7' },
      },
      {
        code: 'INCUBATOR', label: 'Surveillance en couveuse', icon: 'Thermometer', subject: 'patient',
        description: 'Température de la couveuse et du bébé, alimentation, poids.',
        fields: [
          { key: 'incubatorTemp', label: 'Température de la couveuse', type: 'number', unit: '°C', min: 25, max: 39, step: 0.1 },
          { ...temperature, label: 'Température du bébé', alertBelow: 36.5, alertAbove: 37.5 },
          { ...heartRate, alertBelow: 100, alertAbove: 180 }, spo2,
          { key: 'feeding', label: 'Alimentation', type: 'select', options: [opt('BREAST', 'Sein'), opt('BOTTLE', 'Biberon'), opt('TUBE', 'Sonde'), opt('IV', 'Perfusion')] },
          { key: 'weightGrams', label: 'Poids', type: 'number', unit: 'g', min: 300, max: 6000 },
          notes(),
        ],
      },
      {
        code: 'CORD_KANGAROO', label: 'Cordon et kangourou', icon: 'HandHeart', subject: 'patient',
        description: 'Soins du cordon, ictère et temps de peau à peau.',
        fields: [
          { key: 'cord', label: 'Cordon', type: 'select', required: true, options: [opt('CLEAN', 'Propre et sec'), opt('OOZING', 'Suintant', true), opt('INFECTED', 'Rouge ou malodorant', true)] },
          { key: 'jaundice', label: 'Ictère (jaunisse)', type: 'boolean', alertWhen: true },
          { key: 'kangarooMinutes', label: 'Peau à peau', type: 'number', unit: 'min', min: 0, max: 1440 },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'GYNECOLOGY', family: 'HOSPITALIZATION', label: 'Gynécologie', icon: 'Flower2',
    description: 'Patientes hospitalisées en gynécologie : surveillance, soins locaux, éducation.',
    competencies: ['Surveillance après chirurgie gynécologique', 'Soins locaux et hygiène intime', 'Repérage des hémorragies', 'Éducation et planification familiale', 'Accompagnement et confidentialité'],
    acts: [
      {
        code: 'GYN_WATCH', label: 'Surveillance gynécologique', icon: 'Activity', subject: 'patient',
        description: 'Saignement, douleur et constantes.',
        fields: [
          { key: 'bleeding', label: 'Saignement', type: 'select', required: true, options: [opt('NONE', 'Aucun'), opt('NORMAL', 'Normal'), opt('HEAVY', 'Abondant', true)] },
          pain, temperature, systolic, heartRate, notes(),
        ],
      },
      {
        code: 'LOCAL_CARE', label: 'Soins locaux', icon: 'Bandage', subject: 'patient',
        description: 'Soins de cicatrice ou du périnée.',
        fields: [
          { key: 'site', label: 'Zone', type: 'select', required: true, options: [opt('PERINEUM', 'Périnée'), opt('ABDOMINAL_SCAR', 'Cicatrice abdominale'), opt('OTHER', 'Autre')] },
          { key: 'aspect', label: 'Aspect', type: 'select', required: true, options: [opt('CLEAN', 'Propre'), opt('INFLAMED', 'Inflammatoire'), opt('INFECTED', 'Infecté', true)] },
          notes(),
        ],
      },
      {
        code: 'EDUCATION', label: 'Éducation de la patiente', icon: 'MessagesSquare', subject: 'patient',
        description: 'Messages transmis avant la sortie.',
        fields: [
          { key: 'topics', label: 'Sujets abordés', type: 'checklist', items: [opt('hygiene', 'Hygiène'), opt('warning', 'Signes d’alerte'), opt('contraception', 'Contraception'), opt('treatment', 'Traitement de sortie'), opt('followUp', 'Rendez-vous de suivi')] },
          { key: 'understood', label: 'Messages compris', type: 'boolean', alertWhen: false },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'MATERNITY', family: 'HOSPITALIZATION', label: 'Maternité', icon: 'HeartHandshake',
    description: 'Consultations prénatales (CPN recentrée), surveillance du travail et suites de couches.',
    competencies: ['Consultation prénatale recentrée et calendrier des visites', 'Recherche des signes de danger à chaque visite', 'Prévention : TPI, Td, fer et acide folique, MILDA', 'Surveillance du travail et du partogramme', 'Suites de couches et allaitement', 'Référence rapide vers le médecin ou la sage-femme'],
    acts: [
      {
        code: 'CPN_VISIT', label: 'Consultations prénatales', icon: 'HeartHandshake', subject: 'patient', flow: 'antenatal',
        description: 'Visite CPN ouverte par la réception : mesures, signes de danger recherchés un par un, soins préventifs.',
        fields: [
          { ...systolic, required: true, alertAbove: 139 },
          { ...diastolic, required: true, alertAbove: 89 },
          { ...weightKg, required: true },
          temperature,
          { key: 'fundalHeight', label: 'Hauteur utérine', type: 'number', unit: 'cm', min: 5, max: 45 },
          { key: 'fetalHeart', label: 'Bruits du cœur fœtal', type: 'number', unit: 'bpm', min: 60, max: 220, alertBelow: 110, alertAbove: 160 },
          { key: 'fetalMovements', label: 'Mouvements du bébé', type: 'select', options: [opt('NOT_YET', 'Pas encore perçus'), opt('PRESENT', 'Présents'), opt('REDUCED', 'Diminués', true), opt('ABSENT', 'Absents', true)] },
          { key: 'presentation', label: 'Présentation', type: 'select', options: [opt('UNKNOWN', 'Non déterminée'), opt('CEPHALIC', 'Céphalique'), opt('BREECH', 'Siège', true), opt('TRANSVERSE', 'Transverse', true)] },
          { key: 'urineProtein', label: 'Albumine urinaire', type: 'select', options: [opt('NEG', 'Négative'), opt('TRACE', 'Traces'), opt('PLUS1', '+', true), opt('PLUS2', '++ ou plus', true)] },
          { key: 'dangerBleeding', label: 'Saignement vaginal', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerHeadache', label: 'Maux de tête sévères ou vision trouble', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerConvulsions', label: 'Convulsions ou perte de connaissance', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerFever', label: 'Fièvre', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerAbdominalPain', label: 'Douleurs abdominales sévères', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerBreathing', label: 'Difficulté à respirer', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerFluidLoss', label: 'Perte de liquide (poche des eaux)', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerSwelling', label: 'Gonflement du visage ou des mains', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerMovements', label: 'Le bébé bouge moins ou plus du tout', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerEarlyContractions', label: 'Contractions avant 37 semaines', type: 'boolean', required: true, alertWhen: true },
          { key: 'dangerVomiting', label: 'Vomissements importants', type: 'boolean', required: true, alertWhen: true },
          { key: 'care', label: 'Soins et conseils donnés', type: 'checklist', items: [opt('ironFolate', 'Fer et acide folique'), opt('sp', 'TPI — sulfadoxine-pyriméthamine'), opt('td', 'Vaccin Td (VAT)'), opt('milda', 'Moustiquaire imprégnée (MILDA)'), opt('deworming', 'Déparasitage (mébendazole)'), opt('tests', 'Examens : VIH, syphilis, hémoglobine, groupe sanguin'), opt('dangerSigns', 'Signes de danger expliqués'), opt('birthPlan', 'Plan d’accouchement discuté'), opt('breastfeeding', 'Allaitement et planification familiale')] },
          notes(),
        ],
      },
      {
        code: 'LABOR_WATCH', label: 'Surveillance du travail', icon: 'Timer', subject: 'patient',
        description: 'Partogramme : dilatation, contractions, cœur du bébé, état de la mère.',
        fields: [
          { key: 'dilatation', label: 'Dilatation du col', type: 'number', unit: 'cm', min: 0, max: 10, required: true },
          { key: 'contractions', label: 'Contractions en 10 minutes', type: 'number', min: 0, max: 8 },
          { key: 'fetalHeart', label: 'Bruits du cœur fœtal', type: 'number', unit: 'bpm', min: 60, max: 220, required: true, alertBelow: 110, alertAbove: 160 },
          { key: 'membranes', label: 'Poche des eaux', type: 'select', options: [opt('INTACT', 'Intacte'), opt('CLEAR', 'Rompue, liquide clair'), opt('MECONIUM', 'Rompue, liquide teinté (méconium)', true), opt('BLOODY', 'Rompue, liquide sanglant', true)] },
          { ...systolic, alertAbove: 139 }, heartRate, temperature,
          notes(),
        ],
      },
      {
        code: 'POSTPARTUM', label: 'Suites de couches', icon: 'HandHeart', subject: 'patient',
        description: 'Surveillance de la mère après l’accouchement : saignement, globe utérin, tension.',
        fields: [
          { key: 'uterus', label: 'Globe utérin', type: 'select', required: true, options: [opt('FIRM', 'Bien formé'), opt('SOFT', 'Mou', true)] },
          { key: 'bleeding', label: 'Saignement', type: 'select', required: true, options: [opt('NORMAL', 'Normal'), opt('HEAVY', 'Abondant', true)] },
          { ...systolic, alertAbove: 139 }, heartRate, temperature,
          { key: 'breastfeeding', label: 'Allaitement débuté', type: 'boolean' },
          notes(),
        ],
      },
      {
        code: 'MATERNAL_WATCH', label: 'Surveillance maternelle', icon: 'HeartPulse', subject: 'patient',
        description: 'Constantes de la mère, dans son propre dossier : tension, pouls, respiration, température, douleur.',
        fields: [{ ...systolic, alertAbove: 139 }, { ...diastolic, alertAbove: 89 }, heartRate, respiratoryRate, temperature, pain,
          { key: 'headacheOrVision', label: 'Maux de tête ou troubles visuels', type: 'boolean', alertWhen: true }, notes()],
      },
      {
        code: 'FETAL_WATCH', label: 'Surveillance fœtale', icon: 'Activity', subject: 'patient',
        description: 'Cœur fœtal et mouvements, selon l’équipement et les compétences du service (rattaché au dossier de la mère).',
        fields: [
          { key: 'fetalHeart', label: 'Bruits du cœur fœtal', type: 'number', unit: 'bpm', min: 60, max: 220, required: true, alertBelow: 110, alertAbove: 160 },
          { key: 'method', label: 'Méthode', type: 'select', options: [opt('PINARD', 'Stéthoscope de Pinard'), opt('DOPPLER', 'Doppler'), opt('CTG', 'Monitoring (CTG)')] },
          { key: 'movements', label: 'Mouvements fœtaux', type: 'select', options: [opt('PRESENT', 'Présents'), opt('REDUCED', 'Diminués', true), opt('ABSENT', 'Absents', true)] },
          notes('Observations à transmettre à la sage-femme'),
        ],
      },
      {
        code: 'NEONATAL_CARE', label: 'Soins néonatals', icon: 'Baby', subject: 'patient',
        description: 'Surveillance du nouveau-né dans son propre dossier (jamais celui de la mère).',
        fields: [
          { key: 'temperature', label: 'Température', type: 'number', unit: '°C', min: 30, max: 42, step: 0.1, alertBelow: 36.5, alertAbove: 37.5 },
          { key: 'feeding', label: 'Alimentation', type: 'select', options: [opt('BREAST', 'Sein'), opt('MIXED', 'Mixte'), opt('FORMULA', 'Lait artificiel'), opt('POOR', 'Tète mal', true)] },
          { key: 'weight', label: 'Poids', type: 'number', unit: 'g', min: 300, max: 7000 },
          { key: 'cord', label: 'Cordon', type: 'select', options: [opt('CLEAN', 'Propre'), opt('RED', 'Rouge ou suintant', true)] },
          { key: 'jaundice', label: 'Ictère', type: 'boolean', alertWhen: true },
          { key: 'respiratoryDistress', label: 'Difficulté respiratoire', type: 'boolean', alertWhen: true },
          notes(),
        ],
      },
      medicationAct,
      transmissionAct,
    ],
  },
  {
    code: 'EMERGENCY', family: 'CRITICAL_CARE', label: 'Urgences', icon: 'Siren',
    description: 'Tri des patients à l’arrivée et premiers soins.',
    competencies: ['Tri selon la gravité', 'Gestes de premiers secours', 'Score de Glasgow', 'Pose de voie veineuse en urgence', 'Communication avec l’équipe et les familles'],
    acts: [
      {
        code: 'TRIAGE', label: 'Tri à l’arrivée', icon: 'ListOrdered', subject: 'patient',
        description: 'Niveau de priorité du patient selon sa gravité.',
        fields: [
          { key: 'level', label: 'Niveau de tri', type: 'select', required: true, options: [opt('1', '1 · Rouge — immédiat', true), opt('2', '2 · Orange — moins de 10 min', true), opt('3', '3 · Jaune — moins de 30 min'), opt('4', '4 · Vert — moins d’1 h'), opt('5', '5 · Bleu — non urgent')] },
          { key: 'complaint', label: 'Motif de venue', type: 'text', required: true, maxLength: 200 },
          systolic, heartRate, spo2, temperature, consciousness, notes(),
        ],
      },
      {
        code: 'FIRST_AID', label: 'Premiers soins', icon: 'BriefcaseMedical', subject: 'patient',
        description: 'Gestes réalisés et orientation du patient.',
        fields: [
          { key: 'actions', label: 'Gestes réalisés', type: 'checklist', items: [opt('iv', 'Voie veineuse'), opt('oxygen', 'Oxygène'), opt('immobilisation', 'Immobilisation'), opt('haemostasis', 'Compression / hémostase'), opt('dressing', 'Pansement'), opt('suction', 'Aspiration'), opt('monitoring', 'Monitorage')] },
          { key: 'outcome', label: 'Orientation', type: 'select', required: true, options: [opt('STABLE', 'Stabilisé'), opt('PHYSICIAN', 'Vu par le médecin'), opt('ICU', 'Transfert en réanimation', true), opt('SURGERY', 'Transfert au bloc', true), opt('DECEASED', 'Décès', true)] },
          notes(),
        ],
      },
      {
        code: 'GLASGOW', label: 'Score de Glasgow', icon: 'Brain', subject: 'patient',
        description: 'Niveau de conscience : yeux, parole, mouvements.',
        fields: [
          score('eyes', 'Ouverture des yeux', 1, ['Aucune', 'À la douleur', 'À la voix', 'Spontanée']),
          score('verbal', 'Réponse verbale', 1, ['Aucune', 'Incompréhensible', 'Inappropriée', 'Confuse', 'Orientée']),
          score('motor', 'Réponse motrice', 1, ['Aucune', 'Extension', 'Flexion anormale', 'Évitement', 'Orientée', 'Obéit']),
          notes(),
        ],
        compute: { key: 'glasgow', label: 'Score de Glasgow', unit: '/15', plus: ['eyes', 'verbal', 'motor'], alertBelow: 9, alertLabel: 'Glasgow de 8 ou moins' },
      },
      {
        code: 'ABCDE', label: 'Évaluation primaire ABCDE', icon: 'ShieldAlert', subject: 'patient',
        description: 'Voies aériennes, respiration, circulation, neurologie, exposition : en une seule saisie.',
        fields: [
          { key: 'airway', label: 'A · Voies aériennes', type: 'select', required: true, options: [opt('CLEAR', 'Libres'), opt('AT_RISK', 'Menacées', true), opt('OBSTRUCTED', 'Obstruées', true)] },
          respiratoryRate, spo2,
          { key: 'breathing', label: 'B · Respiration', type: 'select', options: [opt('NORMAL', 'Normale'), opt('DISTRESS', 'Signes de détresse', true)] },
          heartRate, systolic,
          { key: 'capillaryRefill', label: 'C · Temps de recoloration', type: 'select', options: [opt('NORMAL', 'Moins de 3 s'), opt('SLOW', '3 s ou plus', true)] },
          { key: 'bleeding', label: 'C · Hémorragie', type: 'boolean', alertWhen: true },
          consciousness,
          { key: 'glycemia', label: 'D · Glycémie', type: 'number', unit: 'g/L', min: 0.1, max: 6, step: 0.01, alertBelow: 0.7, alertAbove: 2.5 },
          { key: 'pupils', label: 'D · Pupilles', type: 'select', options: [opt('NORMAL', 'Symétriques, réactives'), opt('ASYMMETRIC', 'Asymétriques', true), opt('FIXED', 'Aréactives', true)] },
          temperature,
          { key: 'exposure', label: 'E · Lésions, éruption, signes à l’examen', type: 'textarea', maxLength: 1000 },
        ],
      },
      vitalsAct('CLOSE_WATCH', 'Surveillance continue'),
      {
        code: 'EXAMS_SAMPLES', label: 'Examens et prélèvements', icon: 'TestTube', subject: 'patient',
        description: 'ECG, glycémie et prélèvements faits aux urgences.',
        fields: [
          { key: 'done', label: 'Réalisés', type: 'checklist', items: [opt('ecg', 'ECG'), opt('glycemia', 'Glycémie capillaire'), opt('blood', 'Prise de sang'), opt('urine', 'Bandelette urinaire'), opt('pregnancy', 'Test de grossesse'), opt('malaria', 'TDR paludisme')] },
          { key: 'glycemia', label: 'Glycémie', type: 'number', unit: 'g/L', min: 0.1, max: 6, step: 0.01, alertBelow: 0.7, alertAbove: 2.5 },
          { key: 'ecgNote', label: 'ECG : remarque pour le médecin', type: 'text', maxLength: 300 },
          notes(),
        ],
      },
      medicationAct,
      {
        code: 'TRANSFER', label: 'Transfert', icon: 'ArrowRightLeft', subject: 'patient',
        description: 'Orientation du patient et ce qui est transmis à l’équipe qui le reçoit.',
        fields: [
          { key: 'destination', label: 'Destination', type: 'select', required: true, options: [opt('WARD', 'Hospitalisation'), opt('SURGERY', 'Bloc opératoire', true), opt('ICU', 'Soins intensifs', true), opt('OTHER_FACILITY', 'Autre établissement', true), opt('HOME', 'Retour à domicile')] },
          { key: 'handover', label: 'Transmis à l’équipe qui reçoit', type: 'textarea', required: true, maxLength: 2000 },
          { key: 'receivedBy', label: 'Reçu par', type: 'text', maxLength: 120 },
        ],
      },
      transmissionAct,
    ],
  },
  {
    code: 'INTENSIVE_CARE', family: 'CRITICAL_CARE', label: 'Réanimation', icon: 'MonitorDot',
    description: 'Patients graves sous monitorage continu, ventilation et bilans stricts.',
    competencies: ['Monitorage hémodynamique', 'Surveillance du patient ventilé', 'Bilan entrées / sorties', 'Gestion des voies centrales et des pousse-seringues', 'Prévention des complications de l’alitement'],
    acts: [
      {
        code: 'MONITORING', label: 'Monitorage', icon: 'MonitorDot', subject: 'patient',
        description: 'Relevé horaire des paramètres du moniteur.',
        fields: [
          systolic, diastolic, heartRate, spo2, respiratoryRate, temperature,
          { key: 'rhythm', label: 'Rythme', type: 'select', options: [opt('SINUS', 'Sinusal'), opt('TACHY', 'Tachycardie', true), opt('BRADY', 'Bradycardie', true), opt('ARRHYTHMIA', 'Arythmie', true)] },
          consciousness, notes(),
        ],
      },
      {
        code: 'VENTILATION', label: 'Ventilation', icon: 'Wind', subject: 'patient',
        description: 'Mode de ventilation, oxygène et aspirations.',
        fields: [
          { key: 'mode', label: 'Mode', type: 'select', required: true, options: [opt('ROOM_AIR', 'Air ambiant'), opt('NASAL', 'Lunettes à oxygène'), opt('MASK', 'Masque'), opt('NIV', 'Ventilation non invasive'), opt('INVASIVE', 'Ventilation invasive', true)] },
          { key: 'fio2', label: 'FiO₂', type: 'number', unit: '%', min: 21, max: 100 },
          { key: 'oxygenFlow', label: 'Débit d’oxygène', type: 'number', unit: 'L/min', min: 0, max: 60 },
          spo2, respiratoryRate,
          { key: 'suction', label: 'Aspiration réalisée', type: 'boolean' },
          notes(),
        ],
      },
      {
        code: 'FLUID_BALANCE', label: 'Entrées / sorties', icon: 'Scale', subject: 'patient',
        description: 'Bilan hydrique sur la période.',
        fields: [
          { key: 'period', label: 'Période', type: 'select', required: true, options: [opt('6', '6 heures'), opt('12', '12 heures'), opt('24', '24 heures')] },
          { key: 'intakeOral', label: 'Entrées par la bouche', type: 'number', unit: 'ml', min: 0, max: 10000 },
          { key: 'intakeIv', label: 'Perfusions', type: 'number', unit: 'ml', min: 0, max: 15000 },
          { key: 'diuresis', label: 'Diurèse', type: 'number', unit: 'ml', min: 0, max: 10000 },
          { key: 'otherOutput', label: 'Autres pertes (drains, vomissements)', type: 'number', unit: 'ml', min: 0, max: 10000 },
          notes(),
        ],
        compute: { key: 'balance', label: 'Bilan', unit: 'ml', plus: ['intakeOral', 'intakeIv'], minus: ['diuresis', 'otherOutput'], alertBelow: -1500, alertAbove: 2000, alertLabel: 'Bilan très déséquilibré' },
      },
    ],
  },
  {
    code: 'OPERATING_ROOM', family: 'CRITICAL_CARE', label: 'Bloc opératoire', icon: 'Hospital',
    description: 'Infirmier de bloc et instrumentiste : sécurité du patient opéré.',
    competencies: ['Check-list sécurité du patient', 'Asepsie et habillage chirurgical', 'Instrumentation', 'Comptage des compresses et instruments', 'Traçabilité de la stérilisation'],
    acts: [
      {
        code: 'SAFETY_CHECKLIST', label: 'Check-list sécurité', icon: 'ShieldCheck', subject: 'patient',
        description: 'Check-list de sécurité chirurgicale (OMS), à chaque temps opératoire.',
        fields: [
          { key: 'phase', label: 'Temps', type: 'select', required: true, options: [opt('SIGN_IN', 'Avant l’anesthésie'), opt('TIME_OUT', 'Avant l’incision'), opt('SIGN_OUT', 'Avant la sortie de salle')] },
          { key: 'checks', label: 'Points vérifiés', type: 'checklist', requireAll: true, items: [opt('identity', 'Identité du patient confirmée'), opt('site', 'Site opératoire marqué'), opt('consent', 'Consentement présent'), opt('anaesthesia', 'Matériel d’anesthésie vérifié'), opt('allergies', 'Allergies connues'), opt('bleeding', 'Risque de saignement évalué'), opt('antibiotics', 'Antibioprophylaxie faite'), opt('team', 'Équipe présentée')] },
          notes(),
        ],
      },
      {
        code: 'SWAB_COUNT', label: 'Comptage', icon: 'Calculator', subject: 'patient',
        description: 'Compresses, instruments et aiguilles au début et à la fin.',
        fields: [
          { key: 'intervention', label: 'Intervention', type: 'text', required: true, maxLength: 160 },
          { key: 'swabsStart', label: 'Compresses au début', type: 'number', min: 0, max: 500, required: true },
          { key: 'swabsEnd', label: 'Compresses à la fin', type: 'number', min: 0, max: 500, required: true },
          { key: 'instrumentsStart', label: 'Instruments au début', type: 'number', min: 0, max: 500, required: true },
          { key: 'instrumentsEnd', label: 'Instruments à la fin', type: 'number', min: 0, max: 500, required: true },
          { key: 'needlesStart', label: 'Aiguilles au début', type: 'number', min: 0, max: 200 },
          { key: 'needlesEnd', label: 'Aiguilles à la fin', type: 'number', min: 0, max: 200 },
          notes(),
        ],
        compute: { key: 'difference', label: 'Écart de comptage', plus: ['swabsStart', 'instrumentsStart', 'needlesStart'], minus: ['swabsEnd', 'instrumentsEnd', 'needlesEnd'], alertBelow: 0, alertAbove: 0, alertLabel: 'Le comptage ne correspond pas' },
      },
      {
        code: 'INSTRUMENTATION', label: 'Instrumentation', icon: 'Wrench', subject: 'patient',
        description: 'Préparation des boîtes et contrôle de la stérilité.',
        fields: [
          { key: 'boxes', label: 'Boîtes utilisées', type: 'text', required: true, maxLength: 200 },
          { key: 'checks', label: 'Stérilité', type: 'checklist', requireAll: true, items: [opt('indicator', 'Indicateurs de stérilisation conformes'), opt('packaging', 'Emballages intacts'), opt('expiry', 'Date de péremption valide')] },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'RECOVERY_ROOM', family: 'CRITICAL_CARE', label: 'Salle de réveil', icon: 'BedDouble',
    description: 'Surveillance après l’opération jusqu’au retour dans le service.',
    competencies: ['Surveillance du réveil anesthésique', 'Score d’Aldrete', 'Prise en charge de la douleur postopératoire', 'Repérage des complications respiratoires', 'Transmission au service'],
    acts: [
      {
        code: 'RECOVERY_WATCH', label: 'Surveillance au réveil', icon: 'Activity', subject: 'patient',
        description: 'Constantes, douleur et nausées au réveil.',
        fields: [systolic, heartRate, spo2, oxygen, respiratoryRate, consciousness, pain, temperature, { key: 'nausea', label: 'Nausées ou vomissements', type: 'boolean' }, notes()],
      },
      {
        code: 'ALDRETE', label: 'Score d’Aldrete', icon: 'Gauge', subject: 'patient',
        description: 'Le patient peut-il quitter la salle de réveil ? (9 ou plus)',
        fields: [
          score('activity', 'Motricité', 0, ['Aucun membre', '2 membres', '4 membres']),
          score('respiration', 'Respiration', 0, ['Apnée', 'Dyspnée', 'Respire et tousse']),
          score('circulation', 'Tension (écart à la normale)', 0, ['Plus de 50 %', '20 à 50 %', 'Moins de 20 %']),
          score('awareness', 'Conscience', 0, ['Ne répond pas', 'Réveillable', 'Bien réveillé']),
          score('saturation', 'Saturation', 0, ['Moins de 90 % sous O₂', 'Plus de 90 % sous O₂', 'Plus de 92 % à l’air']),
          notes(),
        ],
        compute: { key: 'aldrete', label: 'Score d’Aldrete', unit: '/10', plus: ['activity', 'respiration', 'circulation', 'awareness', 'saturation'], alertBelow: 9, alertLabel: 'Pas encore sortant (moins de 9)' },
      },
    ],
  },
  {
    code: 'DIALYSIS', family: 'TECHNICAL', label: 'Dialyse', icon: 'Waves',
    description: 'Branchement, surveillance des séances et soin de l’abord vasculaire.',
    competencies: ['Branchement et débranchement aseptiques', 'Surveillance pendant la séance', 'Soin de la fistule et du cathéter', 'Gestion du poids sec et de l’ultrafiltration', 'Réaction aux incidents de séance'],
    acts: [
      {
        code: 'DIALYSIS_CONNECTION', label: 'Branchement', icon: 'Cable', subject: 'patient',
        description: 'Branchement ou débranchement du circuit.',
        fields: [
          { key: 'phase', label: 'Temps', type: 'select', required: true, options: [opt('CONNECT', 'Branchement'), opt('DISCONNECT', 'Débranchement')] },
          { key: 'checks', label: 'Vérifications', type: 'checklist', requireAll: true, items: [opt('identity', 'Identité vérifiée'), opt('machine', 'Générateur contrôlé'), opt('asepsis', 'Asepsie respectée'), opt('heparin', 'Anticoagulation selon prescription'), opt('settings', 'Paramètres programmés')] },
          notes(),
        ],
      },
      {
        code: 'DIALYSIS_SESSION', label: 'Séance de dialyse', icon: 'Timer', subject: 'patient',
        description: 'Poids avant et après, ultrafiltration, tension et incidents.',
        fields: [
          { key: 'weightBefore', label: 'Poids avant', type: 'number', unit: 'kg', min: 20, max: 250, step: 0.1, required: true },
          { key: 'weightAfter', label: 'Poids après', type: 'number', unit: 'kg', min: 20, max: 250, step: 0.1, required: true },
          { key: 'ultrafiltration', label: 'Ultrafiltration', type: 'number', unit: 'ml', min: 0, max: 6000 },
          { key: 'duration', label: 'Durée', type: 'number', unit: 'min', min: 0, max: 480 },
          { ...systolic, key: 'systolicBefore', label: 'Tension avant' },
          { ...systolic, key: 'systolicAfter', label: 'Tension après' },
          { key: 'incident', label: 'Incident', type: 'select', required: true, options: [opt('NONE', 'Aucun'), opt('HYPOTENSION', 'Hypotension', true), opt('CRAMPS', 'Crampes'), opt('CLOTTING', 'Coagulation du circuit', true), opt('BLEEDING', 'Saignement', true)] },
          notes(),
        ],
        compute: { key: 'weightLoss', label: 'Poids perdu', unit: 'kg', plus: ['weightBefore'], minus: ['weightAfter'], alertAbove: 4, alertLabel: 'Perte de poids supérieure à 4 kg' },
      },
      {
        code: 'VASCULAR_ACCESS', label: 'Abord vasculaire', icon: 'Spline', subject: 'patient',
        description: 'Contrôle de la fistule ou du cathéter.',
        fields: [
          { key: 'accessType', label: 'Type d’abord', type: 'select', required: true, options: [opt('FAV', 'Fistule artério-veineuse'), opt('CVC', 'Cathéter central'), opt('GRAFT', 'Prothèse')] },
          { key: 'thrill', label: 'Frémissement (thrill) présent', type: 'boolean', alertWhen: false },
          { key: 'signs', label: 'Aspect', type: 'select', required: true, options: [opt('NORMAL', 'Normal'), opt('RED', 'Rougeur', true), opt('DISCHARGE', 'Écoulement', true), opt('PAIN', 'Douleur')] },
          { key: 'dressing', label: 'Pansement refait', type: 'boolean' },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'ONCOLOGY', family: 'TECHNICAL', label: 'Oncologie', icon: 'Ribbon',
    description: 'Chimiothérapie, effets indésirables et douleur.',
    competencies: ['Administration sécurisée de la chimiothérapie', 'Prévention et conduite à tenir en cas d’extravasation', 'Surveillance des effets indésirables', 'Prise en charge de la douleur', 'Soutien du patient et de la famille'],
    acts: [
      {
        code: 'CHEMOTHERAPY', label: 'Chimiothérapie', icon: 'FlaskConical', subject: 'patient',
        description: 'Cure administrée selon le protocole, avec double vérification.',
        fields: [
          { key: 'protocol', label: 'Protocole', type: 'text', required: true, maxLength: 160 },
          { key: 'cycle', label: 'Cure n°', type: 'number', min: 1, max: 60, required: true },
          { key: 'checks', label: 'Sécurité', type: 'checklist', requireAll: true, items: [opt('prescription', 'Prescription validée'), opt('doubleCheck', 'Double vérification faite'), opt('line', 'Voie veineuse contrôlée'), opt('protection', 'Protection du soignant'), opt('premedication', 'Prémédication donnée')] },
          { key: 'extravasation', label: 'Extravasation', type: 'boolean', alertWhen: true },
          notes(),
        ],
      },
      {
        code: 'SIDE_EFFECTS', label: 'Effets indésirables', icon: 'Thermometer', subject: 'patient',
        description: 'Nausées, mucite, fièvre, fatigue.',
        fields: [
          { key: 'nausea', label: 'Nausées', type: 'select', options: [opt('0', 'Aucune'), opt('1', 'Légères'), opt('2', 'Modérées'), opt('3', 'Sévères', true)] },
          { key: 'mucositis', label: 'Mucite', type: 'select', options: [opt('0', 'Aucune'), opt('1', 'Légère'), opt('2', 'Modérée'), opt('3', 'Sévère', true)] },
          { key: 'fever', label: 'Fièvre (risque de neutropénie)', type: 'boolean', alertWhen: true },
          temperature, notes(),
        ],
      },
      {
        code: 'PAIN', label: 'Douleur', icon: 'HeartPulse', subject: 'patient',
        description: 'Évaluation de la douleur et soulagement obtenu.',
        fields: [
          { ...pain, required: true },
          { key: 'location', label: 'Localisation', type: 'text', maxLength: 120 },
          { key: 'relief', label: 'Soulagement', type: 'select', options: [opt('GOOD', 'Bon'), opt('PARTIAL', 'Partiel'), opt('NONE', 'Aucun', true)] },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'PSYCHIATRY', family: 'TECHNICAL', label: 'Psychiatrie', icon: 'Brain',
    description: 'Observation de l’état mental, sécurité et prise du traitement.',
    competencies: ['Entretien et relation d’aide', 'Évaluation du risque suicidaire', 'Désescalade de l’agitation', 'Surveillance du traitement psychotrope', 'Respect des droits du patient'],
    acts: [
      {
        code: 'MENTAL_STATE', label: 'État mental', icon: 'Brain', subject: 'patient',
        description: 'Comportement, risque et sommeil.',
        fields: [
          { key: 'behaviour', label: 'Comportement', type: 'select', required: true, options: [opt('CALM', 'Calme'), opt('ANXIOUS', 'Anxieux'), opt('AGITATED', 'Agité', true), opt('AGGRESSIVE', 'Agressif', true), opt('WITHDRAWN', 'Replié, prostré')] },
          { key: 'suicideRisk', label: 'Risque suicidaire', type: 'select', required: true, options: [opt('NONE', 'Absent'), opt('LOW', 'Faible'), opt('MODERATE', 'Modéré', true), opt('HIGH', 'Élevé', true)] },
          { key: 'sleep', label: 'Sommeil', type: 'select', options: [opt('GOOD', 'Bon'), opt('POOR', 'Perturbé'), opt('NONE', 'Insomnie')] },
          { key: 'notes', label: 'Observations', type: 'textarea', required: true, maxLength: 2000 },
        ],
      },
      {
        code: 'SAFETY_MEASURE', label: 'Mesure de sécurité', icon: 'ShieldAlert', subject: 'patient',
        description: 'Surveillance rapprochée ou mesure prescrite par le médecin.',
        fields: [
          { key: 'measure', label: 'Mesure', type: 'select', required: true, options: [opt('CLOSE_WATCH', 'Surveillance rapprochée'), opt('CALM_ROOM', 'Chambre d’apaisement', true), opt('RESTRAINT', 'Contention prescrite', true)] },
          { key: 'prescribedBy', label: 'Prescrite par', type: 'text', required: true, maxLength: 120 },
          { key: 'checks', label: 'Surveillance', type: 'checklist', items: [opt('hydration', 'Hydratation'), opt('skin', 'État cutané'), opt('circulation', 'Circulation'), opt('dignity', 'Dignité et intimité respectées')] },
          notes(),
        ],
      },
      {
        code: 'ADHERENCE', label: 'Prise du traitement', icon: 'Pill', subject: 'patient',
        description: 'Le traitement est-il réellement pris ?',
        fields: [
          { key: 'drug', label: 'Médicament', type: 'text', required: true, maxLength: 160 },
          { key: 'taken', label: 'Prise', type: 'select', required: true, options: [opt('TAKEN', 'Pris'), opt('REFUSED', 'Refusé', true), opt('HIDDEN', 'Recraché ou caché', true)] },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'OUTPATIENT', family: 'OUTPATIENT_CARE', label: 'Consultations externes', icon: 'DoorOpen',
    description: 'Constantes avant consultation, injections et soins sans hospitalisation.',
    competencies: ['Accueil et prise des constantes', 'Injections et perfusions courtes', 'Pansements et ablation de fils', 'Éducation thérapeutique', 'Orientation du patient'],
    acts: [
      vitalsAct('OUTPATIENT_VITALS', 'Constantes'),
      {
        code: 'CARE_PROCEDURE', label: 'Soin ou injection', icon: 'Syringe', subject: 'patient',
        description: 'Soin réalisé pendant la consultation.',
        fields: [
          { key: 'procedure', label: 'Soin', type: 'select', required: true, options: [opt('IM', 'Injection intramusculaire'), opt('IV', 'Injection intraveineuse'), opt('SC', 'Injection sous-cutanée'), opt('INFUSION', 'Perfusion'), opt('DRESSING', 'Pansement'), opt('SUTURE_REMOVAL', 'Ablation de fils')] },
          { key: 'product', label: 'Produit', type: 'text', maxLength: 160 },
          { key: 'reaction', label: 'Réaction indésirable', type: 'boolean', alertWhen: true },
          notes(),
        ],
      },
      {
        code: 'THERAPEUTIC_EDUCATION', label: 'Éducation thérapeutique', icon: 'MessagesSquare', subject: 'patient',
        description: 'Ce que le patient a appris pour se soigner.',
        fields: [
          { key: 'topics', label: 'Sujets', type: 'checklist', items: [opt('treatment', 'Traitement'), opt('diet', 'Alimentation'), opt('selfCare', 'Auto-surveillance'), opt('warning', 'Signes d’alerte'), opt('followUp', 'Suivi')] },
          { key: 'understood', label: 'Messages compris', type: 'boolean', alertWhen: false },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'PUBLIC_HEALTH', family: 'OUTPATIENT_CARE', label: 'Vaccination et santé publique', icon: 'ShieldPlus',
    description: 'PEV, planification familiale et consultations préscolaires (CPS).',
    competencies: ['Calendrier vaccinal (PEV)', 'Chaîne du froid', 'Surveillance des MAPI', 'Planification familiale', 'Suivi de la croissance de l’enfant'],
    acts: [
      {
        code: 'VACCINATION', label: 'Vaccination', icon: 'Syringe', subject: 'patient',
        description: 'Vaccin donné selon le calendrier du PEV.',
        fields: [
          { key: 'vaccine', label: 'Vaccin', type: 'select', required: true, options: [opt('BCG', 'BCG'), opt('VPO0', 'VPO 0'), opt('PENTA1', 'Penta 1'), opt('PENTA2', 'Penta 2'), opt('PENTA3', 'Penta 3'), opt('VPO1', 'VPO 1'), opt('VPO2', 'VPO 2'), opt('VPO3', 'VPO 3'), opt('PCV1', 'Pneumo 1'), opt('PCV2', 'Pneumo 2'), opt('PCV3', 'Pneumo 3'), opt('ROTA1', 'Rota 1'), opt('ROTA2', 'Rota 2'), opt('VPI', 'VPI'), opt('RR1', 'Rougeole-rubéole 1'), opt('RR2', 'Rougeole-rubéole 2'), opt('VAA', 'Fièvre jaune'), opt('TD', 'Td (femme enceinte)'), opt('COVID', 'Covid-19'), opt('OTHER', 'Autre')] },
          { key: 'batch', label: 'Numéro de lot', type: 'text', required: true, maxLength: 60 },
          { key: 'site', label: 'Site d’injection', type: 'select', options: [opt('LEFT_ARM', 'Bras gauche'), opt('RIGHT_ARM', 'Bras droit'), opt('LEFT_THIGH', 'Cuisse gauche'), opt('RIGHT_THIGH', 'Cuisse droite'), opt('ORAL', 'Voie orale')] },
          { key: 'nextVisit', label: 'Prochain rendez-vous', type: 'date' },
          { key: 'adverseEvent', label: 'Manifestation post-vaccinale (MAPI)', type: 'boolean', alertWhen: true },
          notes(),
        ],
      },
      {
        code: 'FAMILY_PLANNING', label: 'Planification familiale', icon: 'HeartHandshake', subject: 'patient',
        description: 'Méthode choisie et prochain rendez-vous (les CPN se font à la maternité).',
        fields: [
          { key: 'method', label: 'Méthode', type: 'select', required: true, options: [opt('PILL', 'Pilule'), opt('INJECTABLE', 'Injectable'), opt('IMPLANT', 'Implant'), opt('IUD', 'Stérilet (DIU)'), opt('CONDOM', 'Préservatif'), opt('NATURAL', 'Méthode naturelle'), opt('NONE', 'Conseil sans méthode')] },
          { key: 'nextVisit', label: 'Prochain rendez-vous', type: 'date' },
          notes(),
        ],
      },
      {
        code: 'GROWTH', label: 'Consultation préscolaire', icon: 'Ruler', subject: 'patient',
        description: 'CPS : croissance, vitamine A et déparasitage.',
        fields: [
          { ...weightKg, required: true },
          { key: 'height', label: 'Taille', type: 'number', unit: 'cm', min: 30, max: 160 },
          { key: 'muac', label: 'Périmètre brachial (PB)', type: 'number', unit: 'mm', min: 60, max: 300, alertBelow: 125 },
          { key: 'vitaminA', label: 'Vitamine A donnée', type: 'boolean' },
          { key: 'deworming', label: 'Déparasitage', type: 'boolean' },
          notes(),
        ],
      },
    ],
  },
  {
    code: 'INFECTION_CONTROL', family: 'OUTPATIENT_CARE', label: 'Hygiène hospitalière', icon: 'SprayCan',
    description: 'Prévention des infections dans tout l’établissement.',
    competencies: ['Hygiène des mains et précautions standard', 'Audit des pratiques', 'Contrôle de la stérilisation', 'Gestion des déchets de soins', 'Déclaration des infections associées aux soins'],
    acts: [
      {
        code: 'HAND_HYGIENE_AUDIT', label: 'Audit hygiène des mains', icon: 'Hand', subject: 'unit',
        description: 'Observation des opportunités d’hygiène des mains dans un service.',
        fields: [
          { key: 'unit', label: 'Service observé', type: 'text', required: true, maxLength: 120 },
          { key: 'observed', label: 'Opportunités observées', type: 'number', min: 1, max: 500, required: true },
          { key: 'compliant', label: 'Gestes conformes', type: 'number', min: 0, max: 500, required: true },
          notes(),
        ],
        compute: { key: 'compliance', label: 'Taux de conformité', unit: '%', percent: { numerator: 'compliant', denominator: 'observed' }, alertBelow: 80, alertLabel: 'Conformité inférieure à 80 %' },
      },
      {
        code: 'STERILIZATION', label: 'Contrôle de stérilisation', icon: 'Flame', subject: 'unit',
        description: 'Traçabilité d’un cycle de stérilisation.',
        fields: [
          { key: 'equipment', label: 'Autoclave', type: 'text', required: true, maxLength: 120 },
          { key: 'cycle', label: 'Cycle n°', type: 'number', min: 1, max: 100000, required: true },
          { key: 'temperature', label: 'Température atteinte', type: 'number', unit: '°C', min: 100, max: 150 },
          { key: 'indicator', label: 'Indicateur', type: 'select', required: true, options: [opt('OK', 'Conforme'), opt('KO', 'Non conforme', true)] },
          notes(),
        ],
      },
      {
        code: 'HAI_REPORT', label: 'Infection associée aux soins', icon: 'Bug', subject: 'patient',
        description: 'Déclaration d’une infection contractée à l’hôpital.',
        fields: [
          { key: 'type', label: 'Type', type: 'select', required: true, options: [opt('SURGICAL_SITE', 'Site opératoire', true), opt('URINARY', 'Urinaire', true), opt('PULMONARY', 'Pulmonaire', true), opt('CATHETER', 'Cathéter', true), opt('OTHER', 'Autre', true)] },
          { key: 'measures', label: 'Mesures prises', type: 'checklist', items: [opt('isolation', 'Isolement'), opt('sample', 'Prélèvement'), opt('physician', 'Médecin informé'), opt('unit', 'Service informé')] },
          { key: 'notes', label: 'Description', type: 'textarea', required: true, maxLength: 2000 },
        ],
      },
    ],
  },
  {
    code: 'HEAD_NURSE', family: 'MANAGEMENT', label: 'Infirmier chef de service', icon: 'UserCog',
    description: 'Responsable d’un service : équipe, organisation des gardes et qualité.',
    competencies: ['Organisation des gardes et des plannings', 'Encadrement et évaluation de l’équipe', 'Gestion des événements indésirables', 'Gestion du matériel et des stocks du service', 'Lien avec les médecins et l’administration'],
    acts: [
      {
        code: 'SHIFT_ORGANIZATION', label: 'Organisation de la garde', icon: 'CalendarClock', subject: 'unit',
        description: 'Effectif prévu et présent pour la garde.',
        fields: [
          { key: 'shift', label: 'Garde', type: 'select', required: true, options: [opt('MORNING', 'Matin'), opt('AFTERNOON', 'Après-midi'), opt('NIGHT', 'Nuit')] },
          { key: 'expected', label: 'Infirmiers prévus', type: 'number', min: 0, max: 100, required: true },
          { key: 'present', label: 'Infirmiers présents', type: 'number', min: 0, max: 100, required: true },
          notes('Répartition et consignes'),
        ],
        compute: { key: 'gap', label: 'Écart d’effectif', plus: ['present'], minus: ['expected'], alertBelow: 0, alertLabel: 'Effectif incomplet' },
      },
      competencyAct,
      incidentAct,
    ],
  },
  {
    code: 'NURSING_DIRECTOR', family: 'MANAGEMENT', label: 'Direction des soins', icon: 'Crown',
    description: 'Responsable de l’ensemble des soins infirmiers de l’établissement.',
    competencies: ['Pilotage de la qualité des soins', 'Gestion des compétences infirmières', 'Politique d’hygiène et de sécurité', 'Répartition des effectifs entre services', 'Représentation des soins auprès de la direction'],
    acts: [
      {
        code: 'QUALITY_AUDIT', label: 'Audit qualité', icon: 'BadgeCheck', subject: 'unit',
        description: 'Évaluation de la qualité des soins d’un service.',
        fields: [
          { key: 'service', label: 'Service audité', type: 'text', required: true, maxLength: 120 },
          { key: 'score', label: 'Score obtenu', type: 'number', unit: '%', min: 0, max: 100, required: true, alertBelow: 70 },
          { key: 'strengths', label: 'Points forts', type: 'textarea', maxLength: 2000 },
          { key: 'improvements', label: 'Points à améliorer', type: 'textarea', maxLength: 2000 },
        ],
      },
      competencyAct,
      incidentAct,
    ],
  },
];

export const NURSING_SERVICE_CODES = NURSING_SERVICES.map((service) => service.code);
const SERVICE_INDEX = new Map(NURSING_SERVICES.map((service) => [service.code, service]));

export const isNursingService = (value: unknown): value is NursingServiceCode => typeof value === 'string' && SERVICE_INDEX.has(value as NursingServiceCode);
export const nursingService = (code: NursingServiceCode) => SERVICE_INDEX.get(code) as NursingServiceDefinition;
export const findAct = (service: NursingServiceCode, actCode: string) => nursingService(service).acts.find((act) => act.code === actCode) ?? null;

export type ActValue = string | number | boolean | string[];
export type ActValidation = { values: Record<string, ActValue>; computed: number | null; alerts: string[] };

export class ActValidationError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join(' '));
    this.name = 'ActValidationError';
  }
}

const round = (value: number) => Math.round(value * 100) / 100;
const withUnit = (value: number, unit?: string) => `${value}${unit ? ` ${unit}` : ''}`;

/**
 * Checks a submitted form against the act definition: unknown keys are
 * dropped, every value is typed and bounded, required fields are present and
 * checklists marked "all" are complete. Returns the clean values, the
 * computed score and the reasons why the act raises an alert.
 */
export function validateAct(act: ActDefinition, input: unknown): ActValidation {
  const source = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const values: ActValidation['values'] = {};
  const alerts: string[] = [];
  const errors: string[] = [];

  for (const field of act.fields) {
    const raw = source[field.key];
    const empty = raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0);
    if (empty) {
      if (field.required || (field.type === 'checklist' && field.requireAll)) errors.push(`« ${field.label} » est obligatoire.`);
      continue;
    }
    switch (field.type) {
      case 'number': {
        const value = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
        if (!Number.isFinite(value) || value < field.min || value > field.max) {
          errors.push(`« ${field.label} » doit être entre ${field.min} et ${withUnit(field.max, field.unit)}.`);
          break;
        }
        values[field.key] = round(value);
        if (field.alertBelow !== undefined && value < field.alertBelow) alerts.push(`${field.label} basse (${withUnit(round(value), field.unit)})`);
        if (field.alertAbove !== undefined && value > field.alertAbove) alerts.push(`${field.label} élevée (${withUnit(round(value), field.unit)})`);
        break;
      }
      case 'select': {
        const option = field.options.find((item) => item.value === String(raw));
        if (!option) { errors.push(`Choix invalide pour « ${field.label} ».`); break; }
        values[field.key] = option.value;
        if (option.alert) alerts.push(`${field.label} : ${option.label}`);
        break;
      }
      case 'checklist': {
        const list = Array.isArray(raw) ? raw.map(String) : [];
        const checked = field.items.map((item) => item.value).filter((value) => list.includes(value));
        if (field.requireAll && checked.length !== field.items.length) {
          const missing = field.items.filter((item) => !checked.includes(item.value)).map((item) => item.label);
          errors.push(`Check-list « ${field.label} » incomplète : ${missing.join(', ')}.`);
          break;
        }
        values[field.key] = checked;
        for (const item of field.items) if (item.alert && checked.includes(item.value)) alerts.push(`${field.label} : ${item.label}`);
        break;
      }
      case 'boolean': {
        if (raw !== true && raw !== false && raw !== 'true' && raw !== 'false') { errors.push(`Réponse invalide pour « ${field.label} ».`); break; }
        const value = raw === true || raw === 'true';
        values[field.key] = value;
        if (field.alertWhen !== undefined && value === field.alertWhen) alerts.push(field.alertWhen ? field.label : `${field.label} : non`);
        break;
      }
      case 'date': {
        const value = String(raw);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) { errors.push(`Date invalide pour « ${field.label} ».`); break; }
        values[field.key] = value;
        break;
      }
      case 'time': {
        const value = String(raw);
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) { errors.push(`Heure invalide pour « ${field.label} ».`); break; }
        values[field.key] = value;
        break;
      }
      default: {
        const value = String(raw).trim();
        if (value.length > field.maxLength) { errors.push(`« ${field.label} » dépasse ${field.maxLength} caractères.`); break; }
        if (value) values[field.key] = value;
        else if (field.required) errors.push(`« ${field.label} » est obligatoire.`);
      }
    }
  }

  if (errors.length) throw new ActValidationError(errors);

  let computed: number | null = null;
  const compute = act.compute;
  if (compute) {
    const num = (key: string) => (typeof values[key] === 'number' ? (values[key] as number) : Number(values[key] ?? 0) || 0);
    if (compute.percent) {
      const numerator = num(compute.percent.numerator);
      const denominator = num(compute.percent.denominator);
      if (numerator > denominator) throw new ActValidationError(['Le nombre de gestes conformes ne peut pas dépasser le nombre observé.']);
      computed = denominator > 0 ? round((numerator / denominator) * 100) : null;
    } else {
      const sum = (keys?: string[]) => (keys ?? []).reduce((total, key) => total + num(key), 0);
      computed = round(sum(compute.plus) - sum(compute.minus));
    }
    const low = compute.alertBelow !== undefined && computed !== null && computed < compute.alertBelow;
    const high = compute.alertAbove !== undefined && computed !== null && computed > compute.alertAbove;
    if (low || high) alerts.unshift(`${compute.alertLabel ?? compute.label} (${withUnit(computed as number, compute.unit)})`);
  }

  return { values, computed, alerts };
}

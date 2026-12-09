import { useEffect, useMemo, useRef, useState } from "react";
import { isQueued } from "../../offline/offlineQueue";
import { useAuth } from "../../context/AuthContext";
import { useNavigate } from "react-router-dom";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import {
  fetchNurseOrientationHistory,
  fetchPatientsAwaitingVitals,
  formatPatientName,
  isUrgentPatient,
  NursePatient,
  NurseOrientationHistoryItem,
  recordPatientVitalSigns,
  reportPatientDeath,
  RecordVitalSignsPayload,
} from "../../api/nurse";
import { apiFetch } from "../../config/api";
import { fetchServices } from "../../api/reception";
import { ClientPagination, useClientPagination } from "../../components/common/ClientPagination";
import { appLocale, tr, tx, txn } from "../../i18n";

type VitalsForm = RecordVitalSignsPayload;

const emptyVitalsForm: VitalsForm = {
  temperature: "",
  bloodPressure: "",
  spo2: "",
  heartRate: "",
  respiratoryRate: "",
  weight: "",
  height: "",
  chestCircumference: "",
  armCircumference: "",
  notes: "",
  physicianId: "",
};

const formatDateTime = (value?: string | null) => {
  if (!value) return "Non renseigne";
  return new Intl.DateTimeFormat(appLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
};

const formatDate = (value?: string | null) => {
  if (!value) return "Non renseignee";
  return new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium" }).format(new Date(value));
};

export default function PatientAssignes() {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [patients, setPatients] = useState<NursePatient[]>([]);
  const [historyItems, setHistoryItems] = useState<NurseOrientationHistoryItem[]>([]);
  const [historyPeriod, setHistoryPeriod] = useState<'today' | 'yesterday' | 'week' | 'all'>('today');
  const [searchQuery, setSearchQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState("Tous");
  const [isLoading, setIsLoading] = useState(true);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPatient, setSelectedPatient] = useState<NursePatient | null>(null);
  const [detailsPatient, setDetailsPatient] = useState<NursePatient | null>(null);
  const [vitalsForm, setVitalsForm] = useState<VitalsForm>(emptyVitalsForm);
  const [deathReportPatient, setDeathReportPatient] = useState<NursePatient | null>(null);
  const [deathReportNotes, setDeathReportNotes] = useState("");
  const [deathReportSaving, setDeathReportSaving] = useState(false);
  const [physicians, setPhysicians] = useState<Array<{
    id?: string;
    primaryRole?: string;
    displayName?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    available?: boolean;
    availability?: string;
  }>>([]);
  const [servicesCatalog, setServicesCatalog] = useState<Array<{
    id?: string;
    responsables?: Array<{ user?: { id?: string } }>;
  }>>([]);
  const isSavingRef = useRef(false);

  const loadPatients = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchPatientsAwaitingVitals();
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger la file infirmier.");
    } finally {
      setIsLoading(false);
    }
  };

  const loadHistory = async (period: 'today' | 'yesterday' | 'week' | 'all' = 'today') => {
    setIsHistoryLoading(true);
    setError(null);
    try {
      const data = await fetchNurseOrientationHistory(period);
      setHistoryItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger l'historique de l'orientation.");
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const submitDeathReport = async () => {
    if (!deathReportPatient) return;
    try {
      setDeathReportSaving(true);
      await reportPatientDeath(deathReportPatient.id, { occurredAt: new Date().toISOString(), notes: deathReportNotes.trim() || undefined });
      setDeathReportPatient(null);
      setDeathReportNotes("");
      setError(null);
      await loadPatients();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Le signalement de décès n’a pas été enregistré.");
    } finally {
      setDeathReportSaving(false);
    }
  };

  useEffect(() => {
    loadPatients();
    loadHistory(historyPeriod);
    Promise.all([
      apiFetch<Array<{ id?: string; primaryRole?: string; displayName?: string; username?: string; firstName?: string; lastName?: string; available?: boolean; availability?: string }>>("/staffing/physicians").catch(() => []),
      fetchServices().catch(() => []),
    ]).then(([users, services]) => {
      setPhysicians(users || []);
      setServicesCatalog(services || []);
    });
  }, [historyPeriod]);

  useEffect(() => {
    loadHistory(historyPeriod);
  }, [historyPeriod]);

  const services = useMemo(
    () => ["Tous", ...Array.from(new Set(patients.map((patient) => patient.service || "Non affecte")))],
    [patients],
  );

  const counts = useMemo(() => {
    const urgent = patients.filter(isUrgentPatient).length;
    const waiting = patients.filter((patient) => patient.workflowStatus === "EN_ATTENTE_INFIRMERIE").length;
    return {
      total: patients.length,
      urgent,
      waiting,
      normal: patients.length - urgent,
    };
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return patients
      .filter((patient) => {
        const name = formatPatientName(patient).toLowerCase();
        const service = (patient.service || "Non affecte").toLowerCase();
        const phone = (patient.phone || "").toLowerCase();
        const matchesSearch = !query || name.includes(query) || service.includes(query) || phone.includes(query);
        const matchesService = serviceFilter === "Tous" || (patient.service || "Non affecte") === serviceFilter;
        return matchesSearch && matchesService;
      })
      .sort((a, b) => {
        const urgentDiff = Number(isUrgentPatient(b)) - Number(isUrgentPatient(a));
        if (urgentDiff !== 0) return urgentDiff;
        return new Date(a.arrivalAt || a.createdAt).getTime() - new Date(b.arrivalAt || b.createdAt).getTime();
      });
  }, [patients, searchQuery, serviceFilter]);
  const patientPagination = useClientPagination(filteredPatients, 10);
  const historyPagination = useClientPagination(historyItems, 10);

  const openVitalsModal = (patient: NursePatient) => {
    // Trigger audio announcement when opening vitals modal
    try {
      announcePatient(patient, currentUser).catch(() => undefined);
    } catch {
      // ignore
    }

    setSelectedPatient(patient);
    setVitalsForm({
      temperature: patient.vitals.temperature || "",
      bloodPressure: patient.vitals.bloodPressure || "",
      spo2: patient.vitals.spo2 || "",
      heartRate: patient.vitals.heartRate || "",
      respiratoryRate: patient.vitals.respiratoryRate || "",
      weight: patient.vitals.weight || "",
      height: patient.vitals.height || "",
      chestCircumference: patient.vitals.chestCircumference || "",
      armCircumference: patient.vitals.armCircumference || "",
      notes: "",
      physicianId: "",
    });
  };

  // Announce patient and play a short tone through speakers
  const findFrenchVoice = (voices: SpeechSynthesisVoice[]) => {
    const normalized = (voice: SpeechSynthesisVoice) => `${voice.lang || ''} ${voice.name || ''}`.toLowerCase();
    const femalePatterns = [
      'female',
      'femme',
      'française',
      'francais',
      'français',
      'amelie',
      'marie',
      'julie',
      'celine',
      'sylvie',
      'valerie',
      'lea',
      'lucie',
      'dominique',
    ];

    const frenchVoices = voices.filter(
      (voice) =>
        voice.lang?.toLowerCase().startsWith('fr') ||
        voice.name?.toLowerCase().includes('french') ||
        voice.name?.toLowerCase().includes('français') ||
        voice.name?.toLowerCase().includes('francais'),
    );

    return (
      frenchVoices.find((voice) => femalePatterns.some((pattern) => normalized(voice).includes(pattern))) ||
      frenchVoices[0] ||
      voices.find((voice) => voice.lang?.toLowerCase().startsWith('fr')) ||
      voices[0]
    );
  };

  const announcePatient = async (patient: NursePatient, currentUser: ReturnType<typeof useAuth>['currentUser']) => {
    try {
      const nurseName = currentUser ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() : "";

      const nurseTitle = currentUser?.gender === 'F' ? "l'infirmière" : "l'infirmier";
      const text = `Patient ${patient.firstName || ''} ${patient.lastName || ''}, ${nurseTitle} ${nurseName || ''} vous attend à l'infirmerie. Veuillez vous y rendre maintenant s'il vous plait`;

      if ('speechSynthesis' in window) {
        const speakWithVoice = (voices: SpeechSynthesisVoice[]) => {
          const frenchVoice = findFrenchVoice(voices);
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = appLocale();
          if (frenchVoice) {
            utter.voice = frenchVoice;
          }
          utter.rate = 0.95;
          utter.pitch = 1.05;
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utter);
        };

        const voices = window.speechSynthesis.getVoices() || [];
        if (voices.length > 0) {
          speakWithVoice(voices);
        } else {
          window.speechSynthesis.onvoiceschanged = () => {
            speakWithVoice(window.speechSynthesis.getVoices() || []);
          };
        }
      }
    } catch {
      // ignore
    }
  };

  const updateVitalsField = (field: keyof VitalsForm, value: string) => {
    setVitalsForm((current) => ({ ...current, [field]: value }));
  };

  const saveVitals = async () => {
    if (!selectedPatient) return;
    if (isSavingRef.current) return;
    if (!vitalsForm.physicianId) {
      setError("Veuillez choisir le medecin a qui envoyer le patient.");
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setError(null);
    try {
      const saved = await recordPatientVitalSigns(selectedPatient.id, vitalsForm, `Signes vitaux · ${selectedPatient.firstName ?? ""} ${selectedPatient.lastName ?? ""}`.trim());
      setSelectedPatient(null);
      setVitalsForm(emptyVitalsForm);
      if (isQueued(saved)) {
        setError("Hors ligne : les signes vitaux sont gardés sur cet appareil avec leur heure de mesure et seront envoyés dès le retour du réseau.");
        return;
      }
      await Promise.all([loadPatients(), loadHistory(historyPeriod)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer les signes vitaux.");
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const contactDoctor = (patient: NursePatient) => {
    const patientInfo = `Patient: ${formatPatientName(patient)}\nService: ${patient.service || "Non affecte"}\nStatut: ${patient.workflowStatus}\nPriorite: ${patient.priority || "Normale"}`;
    navigate("/nurse/messages", { state: { patientInfo, patientId: patient.id } });
  };

  const servicePhysicianIds = useMemo(() => {
    if (!selectedPatient?.serviceId) return new Set<string>();
    const service = servicesCatalog.find((item) => item.id === selectedPatient.serviceId);
    return new Set((service?.responsables || []).map((responsable: { user?: { id?: string } }) => responsable.user?.id).filter(Boolean));
  }, [selectedPatient?.serviceId, servicesCatalog]);

  const sortedPhysicians = useMemo(() => {
    return [...physicians].sort((a, b) => {
      if (Boolean(a.available) !== Boolean(b.available)) return a.available ? -1 : 1;
      const aInService = servicePhysicianIds.has(a.id) ? 0 : 1;
      const bInService = servicePhysicianIds.has(b.id) ? 0 : 1;
      if (aInService !== bInService) return aInService - bInService;
      return (a.displayName || a.username || "").localeCompare(b.displayName || b.username || "");
    });
  }, [physicians, servicePhysicianIds]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta
        title={tx("Patients infirmier | Aulia Care")}
        description={tx("File infirmier alimentee uniquement par les patients PostgreSQL en attente de signes vitaux.")}
      />
      <PageBreadcrumb pageTitle={tx("Patients a prelever")} />

      <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
              {tx("Source: base PostgreSQL")}
            </p>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">
              {tx("File infirmier pour signes vitaux")}
            </h1>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              {tx("Affiche uniquement les patients en `EN_ATTENTE_INFIRMERIE` ou marques urgents en base.")}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
              <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Total")}</p>
              <p className="mt-2 text-3xl font-semibold text-slate-900 dark:text-white">{txn(counts.total)}</p>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-700 dark:bg-red-900/10">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">{tx("Urgents")}</p>
              <p className="mt-2 text-3xl font-semibold text-red-700 dark:text-red-300">{txn(counts.urgent)}</p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/10">
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">{tx("En attente")}</p>
              <p className="mt-2 text-3xl font-semibold text-amber-700 dark:text-amber-300">{txn(counts.waiting)}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-700 dark:bg-emerald-900/10">
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{tx("Non urgents")}</p>
              <p className="mt-2 text-3xl font-semibold text-emerald-700 dark:text-emerald-300">{txn(counts.normal)}</p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-[1fr_240px_auto]">
          <label className="block">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{tx("Recherche")}</span>
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={tx("Nom, telephone, service")}
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{tx("Service")}</span>
            <select
              value={serviceFilter}
              onChange={(event) => setServiceFilter(event.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {services.map((service) => (
                <option key={service} value={service}>
                  {txn(service)}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={loadPatients}
            disabled={isLoading}
            className="self-end rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-700"
          >
            {isLoading ? tx("Chargement") : tx("Actualiser")}
          </button>
        </div>
      </section>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700 dark:border-red-800 dark:bg-red-900/10 dark:text-red-300">
          {txn(error)}
        </div>
      )}

      <section className="mt-6 space-y-4">
        {isLoading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            {tx("Chargement des patients depuis la base...")}
          </div>
        ) : filteredPatients.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            {tx("Aucun patient ne correspond actuellement a la file infirmier.")}
          </div>
        ) : (
          patientPagination.pageItems.map((patient) => {
            const urgent = isUrgentPatient(patient);
            const name = formatPatientName(patient);
            const initials = [patient.firstName?.[0], patient.lastName?.[0]].filter(Boolean).join("").toUpperCase();

            return (
              <article
                key={patient.id}
                className={`rounded-lg border p-5 shadow-sm ${
                  urgent
                    ? "border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-900/10"
                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-lg font-bold text-slate-900 dark:bg-slate-800 dark:text-white">
                      {txn(initials)}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{txn(name)}</h2>
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            urgent ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {urgent ? tx("Urgent") : txn(patient.workflowStatus)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        {txn(patient.gender) || tx("Sexe inconnu")} - {txn(patient.service) || tx("Service non affecte")} - {txn(patient.phone) || tx("Telephone non renseigne")}
                      </p>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        {tx("Arrivee:")} {txn(formatDateTime(patient.arrivalAt || patient.createdAt))}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => openVitalsModal(patient)}
                      className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white dark:bg-slate-700"
                    >
                      {tx("Prelever signes vitaux")}
                    </button>
                    <button
                      onClick={() => setDetailsPatient(patient)}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      {tx("Dossier")}
                    </button>
                    <button
                      onClick={() => contactDoctor(patient)}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-700 dark:border-sky-800 dark:bg-sky-900/10 dark:text-sky-300"
                    >
                      {tx("Contacter medecin")}
                    </button>
                    <button
                      onClick={() => { setDeathReportPatient(patient); setDeathReportNotes(""); }}
                      className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
                    >
                      {tx("Signaler un décès")}
                    </button>
                  </div>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  <VitalCard label={tx("Temperature")} value={patient.vitals.temperature} />
                  <VitalCard label={tx("Tension")} value={patient.vitals.bloodPressure} />
                  <VitalCard label={tx("SpO2")} value={patient.vitals.spo2} />
                  <VitalCard label={tx("Frequence cardiaque")} value={patient.vitals.heartRate} />
                  <VitalCard label={tx("Frequence respiratoire")} value={patient.vitals.respiratoryRate} />
                  <VitalCard label={tx("Poids")} value={patient.vitals.weight} />
                  <VitalCard label={tx("Taille")} value={patient.vitals.height} />
                  <VitalCard label={tx("Perimetre thoracique")} value={patient.vitals.chestCircumference} />
                  <VitalCard label={tx("Perimetre brachial")} value={patient.vitals.armCircumference} />
                </div>
              </article>
            );
          })
        )}
        <ClientPagination
          page={patientPagination.page}
          totalItems={filteredPatients.length}
          totalPages={patientPagination.totalPages}
          onPageChange={patientPagination.setPage}
          label={tx("patients")}
        />
      </section>

      <section className="mt-8 rounded-lg border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
              {historyPeriod === 'today'
                ? tx("Historique du jour")
                : historyPeriod === 'yesterday'
                ? tx("Historique d'hier")
                : historyPeriod === 'week'
                ? tx("Historique des 7 derniers jours")
                : tx("Historique complet")}
            </p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">{tx("Bon de rendu - orientation infirmière")}</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {historyPeriod === 'today'
                ? tx("Affiche les orientations prises aujourd’hui. Les patients orientés quittent la file infirmier.")
                : historyPeriod === 'yesterday'
                ? tx("Affiche les orientations infirmières enregistrées hier.")
                : historyPeriod === 'week'
                ? tx("Affiche les orientations infirmières enregistrées au cours des 7 derniers jours.")
                : tx("Affiche toutes les orientations infirmières enregistrées.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {(['today', 'yesterday', 'week', 'all'] as const).map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setHistoryPeriod(period)}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${historyPeriod === period ? 'bg-slate-900 text-white dark:bg-slate-700' : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white'}`}
              >
                {period === 'today' ? tx("Aujourd'hui") : period === 'yesterday' ? tx('Hier') : period === 'week' ? tx('7 derniers jours') : tx('Tous')}
              </button>
            ))}
          </div>
        </div>

        {isHistoryLoading ? (
          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            {tx("Chargement de l'historique d'orientation...")}
          </div>
        ) : historyItems.length === 0 ? (
          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            {tx("Aucune orientation infirmière n'a été enregistrée pour cette période.")}
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {historyPagination.pageItems.map((item) => (
              <article key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{txn(item.patientName) || tx('Patient inconnu')}</p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Service :")} {txn(item.service) || tx('Non affecté')}</p>
                  </div>
                  <div className="text-right text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {txn(formatDateTime(item.eventDate))}
                  </div>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-white p-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    <p className="font-semibold text-slate-900 dark:text-white">{tx("Infirmier")}</p>
                    <p>{txn(item.nurseName) || tx('Non renseigné')}</p>
                  </div>
                  <div className="rounded-lg bg-white p-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    <p className="font-semibold text-slate-900 dark:text-white">{tx("Médecin orienté")}</p>
                    <p>{txn(item.physicianName) || tx('Non renseigné')}</p>
                  </div>
                </div>
                {item.notes && (
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{tx("Notes :")} {txn(item.notes)}</p>
                )}
              </article>
            ))}
            <ClientPagination
              page={historyPagination.page}
              totalItems={historyItems.length}
              totalPages={historyPagination.totalPages}
              onPageChange={historyPagination.setPage}
              label={tx("orientations")}
            />
          </div>
        )}
      </section>

      {detailsPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4 py-6">
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{tx("Dossier patient")}</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">{txn(formatPatientName(detailsPatient))}</h3>
              </div>
              <button
                onClick={() => setDetailsPatient(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {tx("Fermer")}
              </button>
            </div>
            <div className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <p>{tx("Date de naissance:")} <span className="font-semibold">{txn(formatDate(detailsPatient.dateOfBirth))}</span></p>
              <p>{tx("Sexe:")} <span className="font-semibold">{txn(detailsPatient.gender) || tx("Non specifie")}</span></p>
              <p>{tx("Telephone:")} <span className="font-semibold">{txn(detailsPatient.phone) || tx("Non renseigne")}</span></p>
              <p>{tx("Email:")} <span className="font-semibold">{txn(detailsPatient.email) || tx("Non renseigne")}</span></p>
              <p>{tx("Service:")} <span className="font-semibold">{txn(detailsPatient.service) || tx("Non affecte")}</span></p>
              <p>{tx("Priorite:")} <span className="font-semibold">{txn(detailsPatient.priority) || tx("Normale")}</span></p>
              <p>{tx("Derniere prise:")} <span className="font-semibold">{txn(formatDateTime(detailsPatient.lastVitalRecordedAt))}</span></p>
            </div>
          </div>
        </div>
      )}

      {selectedPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4 py-6">
          <div className="w-full max-w-xl rounded-lg bg-white p-6 shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{tx("Prise des constantes")}</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">{txn(formatPatientName(selectedPatient))}</h3>
              </div>
              <button
                onClick={() => setSelectedPatient(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {tx("Fermer")}
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <VitalInput label={tx("Temperature (C)")} value={vitalsForm.temperature} onChange={(value) => updateVitalsField("temperature", value)} />
              <VitalInput label={tx("Tension arterielle")} value={vitalsForm.bloodPressure} onChange={(value) => updateVitalsField("bloodPressure", value)} />
              <VitalInput label={tx("SpO2 (%)")} value={vitalsForm.spo2} onChange={(value) => updateVitalsField("spo2", value)} />
              <VitalInput label={tx("Frequence cardiaque (bpm)")} value={vitalsForm.heartRate} onChange={(value) => updateVitalsField("heartRate", value)} />
              <VitalInput label={tx("Frequence respiratoire (/min)")} value={vitalsForm.respiratoryRate} onChange={(value) => updateVitalsField("respiratoryRate", value)} />
              <VitalInput label={tx("Poids (kg)")} value={vitalsForm.weight} onChange={(value) => updateVitalsField("weight", value)} />
              <VitalInput label={tx("Taille (cm)")} value={vitalsForm.height} onChange={(value) => updateVitalsField("height", value)} />
              <VitalInput label={tx("Perimetre thoracique (cm)")} value={vitalsForm.chestCircumference} onChange={(value) => updateVitalsField("chestCircumference", value)} />
              <VitalInput label={tx("Perimetre brachial (cm)")} value={vitalsForm.armCircumference} onChange={(value) => updateVitalsField("armCircumference", value)} />
              <label className="block sm:col-span-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{tx("Medecin destinataire")}</span>
                <select
                  value={vitalsForm.physicianId || ""}
                  onChange={(event) => updateVitalsField("physicianId", event.target.value)}
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">{tx("Choisir un medecin")}</option>
                  {sortedPhysicians.length === 0 && (
                    <option value="" disabled>{tx("Aucun médecin actif disponible dans votre établissement")}</option>
                  )}
                  {sortedPhysicians.map((doctor) => (
                    <option key={doctor.id} value={doctor.id} disabled={!doctor.available}>
                      {txn(doctor.displayName) || txn(`${doctor.firstName || ""} ${doctor.lastName || ""}`.trim()) || txn(doctor.username)}
                      {servicePhysicianIds.has(doctor.id) ? tx(" - service du patient") : ""}
                      {doctor.available ? "" : tr(" — indisponible : {0}", doctor.availability || "hors poste")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{tx("Notes")}</span>
                <textarea
                  value={vitalsForm.notes}
                  onChange={(event) => updateVitalsField("notes", event.target.value)}
                  rows={3}
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                onClick={saveVitals}
                disabled={isSaving}
                className="flex-1 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-700"
              >
                {isSaving ? tx("Enregistrement") : tx("Enregistrer en base")}
              </button>
              <button
                onClick={() => setSelectedPatient(null)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {tx("Annuler")}
              </button>
            </div>
          </div>
        </div>
      )}
      {deathReportPatient && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 px-4 py-6">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-red-700">{tx("Alerte clinique infirmière")}</p>
            <h3 className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">{tx("Signaler un décès au médecin")}</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{txn(formatPatientName(deathReportPatient))}{tx(". Ce signalement ne constitue pas un certificat : seul un médecin peut le certifier.")}</p>
            <label className="mt-5 block text-sm font-semibold">{tx("Observations de constat")}<textarea rows={5} value={deathReportNotes} onChange={(event) => setDeathReportNotes(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 p-3 dark:border-slate-700 dark:bg-slate-950" placeholder={tx("Date/heure constatée, circonstances, observations…")} /></label>
            <div className="mt-6 flex justify-end gap-3"><button disabled={deathReportSaving} onClick={() => setDeathReportPatient(null)} className="rounded-xl border px-4 py-2 font-semibold">{tx("Annuler")}</button><button disabled={deathReportSaving} onClick={() => void submitDeathReport()} className="rounded-xl bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-60">{deathReportSaving ? tx("Signalement…") : tx("Transmettre au médecin")}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

function VitalCard({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
      <p className="text-xs text-slate-500 dark:text-slate-400">{txn(label)}</p>
      <p className="mt-2 text-base font-semibold text-slate-900 dark:text-white">{txn(value) || tx("A prelever")}</p>
    </div>
  );
}

function VitalInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-900 dark:text-white">{txn(label)}</span>
      <input
        value={value || ""}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
      />
    </label>
  );
}

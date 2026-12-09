import { useEffect, useMemo, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { fetchMyPatientProfile, PatientProfile } from "../../api/patient";
import { medicalHistoryKindLabel } from "../../utils/medicalHistoryLabels";
import { calculateBmi } from "../../utils/vitals";
import { appLocale, tr, tx, txn } from "../../i18n";

type PatientClinicalPageProps = {
  mode: "dossier" | "traitements" | "suivi" | "historique";
};

const pageTitles = {
  dossier: "Dossier medical",
  traitements: "Mes traitements",
  suivi: "Suivi quotidien",
  historique: "Historique medical",
};

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  return new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
};

const patientName = (profile: PatientProfile) =>
  [profile.firstName, profile.middleName, profile.lastName].filter(Boolean).join(" ");

const workflowStatusLabel = (status?: string | null) => {
  if (!status) return "-";
  return {
    EN_ATTENTE_DE_PAIEMENT: "En attente de paiement",
    EN_ATTENTE_VALIDATION_CAISSE: "En attente de validation caisse",
    EN_ATTENTE_INFIRMERIE: "En attente d'infirmerie",
    EN_ATTENTE_MEDECIN: "En attente de médecin",
    EN_CONSULTATION: "En consultation",
    EN_LABORATOIRE: "En laboratoire",
    EN_RADIOLOGIE: "En radiologie",
    EN_PHARMACIE: "En pharmacie",
    HOSPITALISE: "Hospitalisé",
    TERMINE: "Terminé",
    ANNULE: "Annulé",
  }[status] || status.split("_").map((word) => word.charAt(0) + word.slice(1).toLowerCase()).join(" ");
};

const consultationLabel = (consultation: NonNullable<PatientProfile["consultations"]>[number]) => {
  if (consultation.diagnosis?.trim()) return consultation.diagnosis;
  const raw = consultation.clinicalSummary?.trim();
  if (!raw) return "Consultation médicale";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const module = parsed.consultationModule as Record<string, unknown> | undefined;
    const structured = module?.structured as Record<string, unknown> | undefined;
    const illness = structured?.illness as Record<string, unknown> | undefined;
    const orientation = structured?.orientation as Record<string, unknown> | undefined;
    return String(parsed.chiefComplaint || illness?.chiefComplaint || orientation?.diagnosisLabel || parsed.assessment || "Consultation médicale");
  } catch {
    return raw.length > 160 ? `${raw.slice(0, 157)}…` : raw;
  }
};

export default function PatientClinicalPage({ mode }: PatientClinicalPageProps) {
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = async () => {
    setIsLoading(true);
    setError(null);
    try {
      setProfile(await fetchMyPatientProfile());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger votre fiche patient.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
    const handler = () => loadProfile();
    window.addEventListener("aulia:patient.updated", handler);
    window.addEventListener("aulia:consultation.created", handler);
    window.addEventListener("aulia:notification.created", handler);
    return () => {
      window.removeEventListener("aulia:patient.updated", handler);
      window.removeEventListener("aulia:consultation.created", handler);
      window.removeEventListener("aulia:notification.created", handler);
    };
  }, []);

  const latestVitals = useMemo(() => {
    const vitals: Record<string, string> = {};
    profile?.vitalSigns?.forEach((vital) => {
      if (!vitals[vital.type]) vitals[vital.type] = `${vital.value}${vital.unit ? ` ${vital.unit}` : ""}`;
    });
    return vitals;
  }, [profile?.vitalSigns]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta title={tr("{0} | Aulia Care", pageTitles[mode])} description={tx("Espace patient alimenté par PostgreSQL.")} />
      <PageBreadcrumb pageTitle={txn(pageTitles[mode])} />

      {isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          {tx("Chargement de votre fiche...")}
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">{txn(error)}</div>
      ) : profile ? (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase text-slate-500">{tx("Fiche patient")}</p>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{txn(patientName(profile))}</h1>
            <p className="mt-2 text-sm text-slate-500">
              {txn(profile.gender) || "-"} - {txn(profile.phone) || tx("Telephone non renseigne")} - {txn(profile.service?.name) || tx("Service non renseigne")}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <Metric label={tx("Statut")} value={workflowStatusLabel(profile.workflowStatus)} />
              <Metric label={tx("Priorite")} value={profile.priority || "Normale"} />
              <Metric label={tx("Groupe sanguin")} value={profile.bloodType || "-"} />
              <Metric label={tx("Reception")} value={profile.receptionist?.displayName || "-"} />
            </div>
          </section>

          {mode === "dossier" && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title={tx("Informations personnelles")}>
                <Info label={tx("Email")} value={profile.email || "-"} />
                <Info label={tx("Adresse")} value={profile.address || "-"} />
                <Info label={tx("Nationalite")} value={profile.nationality || "-"} />
                <div>
                  <p className="text-xs text-slate-500">{tx("Contact urgence")}</p>
                  {(profile.familyContacts || []).length === 0 ? (
                    <p className="mt-1 text-sm text-slate-500">{tx("Aucun contact d'urgence renseigné.")}</p>
                  ) : (
                    <div className="mt-2 space-y-3">
                      {profile.familyContacts?.map((contact) => (
                        <div key={contact.id || contact.phone || contact.name} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-800 dark:bg-slate-950">
                          <p className="font-semibold text-slate-900 dark:text-white">{txn(contact.name)}</p>
                          <p className="mt-1 text-slate-500">{txn(contact.relation) || txn(contact.relationship) || tx("Relation non renseignée")}</p>
                          <div className="mt-2 flex items-center justify-between gap-3">
                            <span className="text-slate-600 dark:text-slate-400">{txn(contact.phone) || tx("Téléphone non renseigné")}</span>
                            {contact.phone ? (
                              <span className="flex items-center gap-2">
                                <a href={`tel:${String(contact.phone).replace(/\s+/g, "")}`} aria-label={tr("Appeler {0}", contact.name)} className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200">📞</a>
                                <button
                                  onClick={() => {
                                    const useWhatsApp = window.confirm(tx("Ouvrir WhatsApp pour discuter ? OK = WhatsApp, Annuler = SMS"));
                                    const digits = String(contact.phone).replace(/\D/g, "");
                                    if (useWhatsApp) {
                                      window.open(`https://wa.me/${digits}`, "_blank");
                                    } else {
                                      window.location.href = `sms:${digits}`;
                                    }
                                  }}
                                  aria-label={tr("Envoyer message à {0}", contact.name)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
                                >
                                  ✉️
                                </button>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
              <Panel title={tx("Dernieres constantes")}>
                <Info label={tx("Temperature")} value={latestVitals.TEMPERATURE || "-"} />
                <Info label={tx("Tension")} value={latestVitals.BLOOD_PRESSURE || "-"} />
                <Info label={tx("SpO2")} value={latestVitals.OXYGEN_SATURATION || "-"} />
                <Info label={tx("Pouls")} value={latestVitals.HEART_RATE || "-"} />
                <Info label={tx("Respiration")} value={latestVitals.RESPIRATORY_RATE || "-"} />
                <Info label={tx("Poids")} value={latestVitals.WEIGHT || "-"} />
                <Info label={tx("Taille")} value={latestVitals.HEIGHT || "-"} />
                <Info label={tx("IMC")} value={calculateBmi(profile.vitalSigns) || "-"} />
                <Info label={tx("Perimetre thoracique")} value={latestVitals.CHEST_CIRCUMFERENCE || "-"} />
                <Info label={tx("Perimetre brachial")} value={latestVitals.ARM_CIRCUMFERENCE || "-"} />
              </Panel>
              <ListPanel title={tx("Consultations")} items={(profile.consultations || []).map((item) => ({
                title: consultationLabel(item),
                subtitle: `${formatDate(item.createdAt)} - ${item.provider?.displayName || "Medecin"}`,
              }))} />
              <ListPanel title={tx("Rendez-vous")} items={(profile.appointments || []).map((item) => ({
                title: item.reason || item.serviceUnit?.name || item.status,
                subtitle: formatDate(item.scheduledAt),
              }))} />
            </div>
          )}

          {mode === "traitements" && (
            <ListPanel title={tx("Traitements prescrits")} items={(profile.prescriptions || []).map((item) => ({
              title: item.instruction || item.status || "Prescription",
              subtitle: `${formatDate(item.prescribingDate)} - ${item.prescriber?.displayName || "Medecin"}`,
              text: item.lineItems?.map((line) => [line.dosage, line.frequency, line.notes].filter(Boolean).join(" - ")).join(", "),
            }))} />
          )}

          {mode === "suivi" && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title={tx("Constantes recentes")}>
                {(profile.vitalSigns || []).slice(0, 10).map((vital) => (
                  <Info key={`${vital.type}-${vital.recordedAt}`} label={txn(vital.type)} value={`${vital.value}${vital.unit ? ` ${vital.unit}` : ""} - ${formatDate(vital.recordedAt)}`} />
                ))}
                {(profile.vitalSigns || []).length === 0 && <Empty />}
              </Panel>
              <ListPanel title={tx("Hospitalisations")} items={(profile.hospitalizations || []).map((item) => ({
                title: item.admissionReason || item.status,
                subtitle: `${formatDate(item.admittedAt)}${item.dischargedAt ? ` - ${formatDate(item.dischargedAt)}` : ""}`,
              }))} />
            </div>
          )}

          {mode === "historique" && (
            <div className="grid gap-4 xl:grid-cols-2">
              <ListPanel title={tx("Historique medical")} items={(profile.medicalHistories || []).map((item) => ({
                title: historyTitle(item.kind),
                subtitle: formatDate(item.eventDate),
                text: formatHistoryDetails(item.kind, item.details),
              }))} />
              <ListPanel title={tx("Examens laboratoire")} items={(profile.labRequests || []).map((item) => ({
                title: item.specimenType || item.status,
                subtitle: formatDate(item.requestedAt),
                text: item.results?.map((result) => `${result.resultName}: ${result.resultValue} ${result.units || ""}`).join(", "),
              }))} />
              <ListPanel title={tx("Imagerie")} items={(profile.imagingRequests || []).map((item) => ({
                title: `${item.modality} - ${item.bodyPart}`,
                subtitle: formatDate(item.createdAt),
                text: item.report?.impression || item.status,
              }))} />
              <ListPanel title={tx("Factures")} items={(profile.invoices || []).map((item) => ({
                title: `Facture ${item.status}`,
                subtitle: formatDate(item.issuedAt),
                text: `Total: ${Number(item.totalAmount).toLocaleString(appLocale())} - Reste: ${Number(item.balanceDue).toLocaleString(appLocale())}`,
              }))} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
      <p className="text-xs text-slate-500">{txn(label)}</p>
      <p className="mt-2 font-semibold text-slate-900 dark:text-white">{txn(value)}</p>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="font-semibold text-slate-900 dark:text-white">{txn(title)}</h2>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">
      <p className="text-xs text-slate-500">{txn(label)}</p>
      <p className="mt-1 font-medium text-slate-900 dark:text-white">{txn(value)}</p>
    </div>
  );
}

function ListPanel({ title, items }: { title: string; items: Array<{ title: string; subtitle: string; text?: string }> }) {
  return (
    <Panel title={txn(title)}>
      {items.length === 0 ? <Empty /> : items.map((item, index) => (
        <div key={`${item.title}-${index}`} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">
          <p className="font-semibold text-slate-900 dark:text-white">{txn(item.title)}</p>
          <p className="mt-1 text-xs text-slate-500">{txn(item.subtitle)}</p>
          {item.text && <p className="mt-2 text-slate-600 dark:text-slate-300 whitespace-pre-line">{txn(item.text)}</p>}
        </div>
      ))}
    </Panel>
  );
}

function Empty() {
  return <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">{tx("Aucune donnée disponible pour le moment.")}</p>;
}

function historyTitle(kind?: string | null) {
  return medicalHistoryKindLabel(kind);
}

function formatHistoryDetails(kind: string | undefined, details?: string | null) {
  if (!details) return "Aucun detail disponible.";

  try {
    const parsed = JSON.parse(details);
    if (!parsed || typeof parsed !== "object") return details;

    if (kind === "MEDICAL_CONSULTATION") {
      return [
        joinValues(parsed.medicalHistory, ["knownDiseases", "surgeries", "allergies", "currentMedications", "familyHistory"]),
        joinValues(parsed.currentSymptoms, ["onset", "painLocation", "intensity", "aggravatingFactors", "associatedSymptoms"]),
        joinValues(parsed.clinicalExam, ["generalState", "auscultation", "palpation", "focusedExam"]),
        [parsed.diagnosis?.principal, ...(parsed.diagnosis?.hypotheses || [])].filter(Boolean).join(" | ") || "-",
        parsed.treatmentPlan?.notes || "-",
        parsed.followUp?.notes || "-",
      ]
        .filter((line) => line && line !== "-")
        .map((line, index) => `${["Antecedents", "Anamnese", "Examen clinique", "Diagnostic", "Traitement", "Suivi"][index]}: ${line}`)
        .join("\n");
    }

    if (kind === "NURSE_ORIENTATION") {
      return [
        `Medecin oriente: ${parsed.physicianName || parsed.physicianId || "-"}`,
        `Consultation creee: ${parsed.consultationId || "-"}`,
        `Observation infirmiere: ${parsed.notes || "-"}`,
      ].join("\n");
    }

    if (kind === "ADMISSION_METADATA") {
      return [
        `Date de naissance: ${parsed.dateOfBirth || "-"}`,
        `Age: ${parsed.age ? `${parsed.age} ans` : "-"}`,
        `Profession: ${parsed.profession || "-"}`,
        `Receptionniste: ${parsed.receptionistName || "-"}`,
        `Contacts famille: ${Array.isArray(parsed.familyContacts) && parsed.familyContacts.length ? parsed.familyContacts.map((contact: any) => `${contact.name || "-"} (${contact.relation || "-"}) ${contact.phone || ""}`).join(" | ") : "-"}`,
      ].join("\n");
    }

    if (kind === "NOUVELLE_VISITE") {
      return [
        `Service oriente: ${parsed.serviceName || "-"}`,
        `Date prevue: ${parsed.scheduledAt ? new Date(parsed.scheduledAt).toLocaleString(appLocale()) : "-"}`,
        `Motif: ${parsed.reason || "-"}`,
        `Statut parcours: ${parsed.workflowStatus || "-"}`,
      ].join("\n");
    }

    return Object.entries(parsed)
      .filter(([, value]) => value !== null && value !== "" && value !== undefined)
      .map(([key, value]) => `${humanizeKey(key)}: ${formatObjectValue(value)}`)
      .join("\n");
  } catch {
    return details;
  }
}

function humanizeKey(key: string) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/^./, (char) => char.toUpperCase());
}

function formatObjectValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "object" ? Object.values(item as Record<string, unknown>).filter(Boolean).join(" ") : String(item)))
      .join(" | ") || "-";
  }
  if (typeof value === "object" && value) {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== null && entryValue !== "" && entryValue !== undefined)
      .map(([key, entryValue]) => `${humanizeKey(key)}: ${formatObjectValue(entryValue)}`)
      .join(" | ") || "-";
  }
  return String(value ?? "-");
}

function joinValues(source: any, keys: string[]) {
  if (!source) return "-";
  return keys.map((key) => source?.[key]).filter(Boolean).join(" | ") || "-";
}

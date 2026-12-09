import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { ClientPagination, useClientPagination } from "../../components/common/ClientPagination";
import { fetchReceptionVisits, type ReceptionVisitRecord } from "../../api/reception";
import { formatPatientDossierId } from "../../utils/formatId";
import { appLocale, tx, txn } from "../../i18n";

type AdmissionRecord = {
  id: string;
  visitId: string;
  patientId: string;
  patient: string;
  service: string;
  doctor: string;
  receptionist: string;
  entryDate: string;
  entryHour: number;
  reason: string;
  status: string;
  insurance: string;
  createdAt?: string;
};

const formatDate = (value?: string | null) =>
  value ? new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium" }).format(new Date(value)) : "-";

const patientName = (patient: ReceptionVisitRecord["patient"]) =>
  [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ") || "Patient";

const serviceName = (visit: ReceptionVisitRecord) => visit.service?.name || "Non affecté";

const receptionistName = (visit: ReceptionVisitRecord) =>
  visit.receptionist?.displayName ||
  [visit.receptionist?.firstName, visit.receptionist?.lastName].filter(Boolean).join(" ") ||
  "Non renseigné";

const reasonText = (visit: ReceptionVisitRecord) => visit.reason || visit.visitType;

const toAdmissionRecord = (visit: ReceptionVisitRecord): AdmissionRecord => {
  const createdAt = visit.arrivedAt;
  const createdDate = new Date(createdAt);
  return {
    visitId: visit.id,
    id: formatPatientDossierId(visit.patient.id, visit.patient.externalId, { truncateTo: 8 }),
    patientId: visit.patient.id,
    patient: patientName(visit.patient),
    service: serviceName(visit),
    doctor: visit.appointment ? "À affecter / consulter le rendez-vous" : "-",
    receptionist: receptionistName(visit),
    entryDate: formatDate(createdAt),
    entryHour: createdDate.getHours(),
    reason: reasonText(visit),
    status: visit.status,
    insurance: visit.patient.insuranceProvider || "-",
    createdAt,
  };
};

export default function HistoriqueReception() {
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState<AdmissionRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<AdmissionRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const visits = await fetchReceptionVisits();
      const sorted = (visits || [])
        .slice()
        .sort((a, b) => new Date(b.arrivedAt).getTime() - new Date(a.arrivedAt).getTime());
      const mapped = sorted.map(toAdmissionRecord);
      setRecords(mapped);
      setSelectedRecord((current) => current || mapped[0] || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger l'historique depuis la base.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
    const handler = () => loadHistory();
    window.addEventListener("aulia:patient.created", handler);
    window.addEventListener("aulia:patient.updated", handler);
    window.addEventListener("aulia:patientRecordsUpdated", handler);
    return () => {
      window.removeEventListener("aulia:patient.created", handler);
      window.removeEventListener("aulia:patient.updated", handler);
      window.removeEventListener("aulia:patientRecordsUpdated", handler);
    };
  }, []);

  const filteredRecords = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    if (!normalized) return records;
    return records.filter((record) =>
      [record.id, record.patient, record.service, record.doctor, record.reason, record.status, record.insurance]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    );
  }, [records, search]);

  const metrics = useMemo(() => {
    const now = new Date();
    const month = records.filter((record) => {
      if (!record.createdAt) return false;
      const created = new Date(record.createdAt);
      return created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear();
    }).length;
    const urgent = records.filter((record) => ["urgent", "urgence", "prioritaire", "critical"].some((key) => record.reason.toLowerCase().includes(key) || record.status.toLowerCase().includes(key))).length;
    const voucher = records.filter((record) => record.reason.toUpperCase().includes("BON_PARAMEDICAL")).length;
    const uniquePatients = new Set(records.map((record) => record.patient)).size;
    return { total: records.length, month, urgent, voucher, uniquePatients };
  }, [records]);

  const frequentAdmissions = useMemo(() => {
    const counts = new Map<string, { patientId: string; patient: string; count: number }>();
    records.forEach((record) => {
      const existing = counts.get(record.patientId);
      counts.set(record.patientId, { patientId: record.patientId, patient: record.patient, count: (existing?.count || 0) + 1 });
    });
    return Array.from(counts.values())
      .filter((item) => item.count > 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [records]);
  const admissionPagination = useClientPagination(filteredRecords, 10);

  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta title={tx("Historique reception | Aulia Care")} description={tx("Historique reception alimente par PostgreSQL.")} />
      <PageBreadcrumb pageTitle={tx("Historique reception")} />

      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">{tx("Source PostgreSQL")}</p>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{tx("Historique des admissions")}</h1>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{tx("Patients recus, bons paramedicaux, urgences et orientations enregistres par la reception.")}</p>
          </div>
          <button onClick={loadHistory} className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white">{tx("Actualiser")}</button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-5">
          <Metric label={tx("Admissions")} value={metrics.total} />
          <Metric label={tx("Ce mois")} value={metrics.month} tone="blue" />
          <Metric label={tx("Patients uniques")} value={metrics.uniquePatients} tone="green" />
          <Metric label={tx("Urgences")} value={metrics.urgent} tone="red" />
          <Metric label={tx("Bons paramedicaux")} value={metrics.voucher} tone="amber" />
        </div>
      </section>

      {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{txn(error)}</div>}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tx("Rechercher patient, service, statut, assurance...")}
              className="w-full rounded-lg border border-slate-200 px-4 py-3 text-sm outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white md:max-w-md"
            />
            <p className="text-sm text-slate-500">{filteredRecords.length} {tx("entree(s)")}</p>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-3 pr-4">{tx("Dossier")}</th>
                  <th className="py-3 pr-4">{tx("Patient")}</th>
                  <th className="py-3 pr-4">{tx("Service")}</th>
                <th className="py-3 pr-4">{tx("Réceptionniste")}</th>
                  <th className="py-3 pr-4">{tx("Date")}</th>
                  <th className="py-3 pr-4">{tx("Statut")}</th>
                  <th className="py-3 pr-4">{tx("Assurance")}</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-500">{tx("Chargement...")}</td></tr>
                ) : filteredRecords.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-500">{tx("Aucune admission trouvee.")}</td></tr>
                ) : admissionPagination.pageItems.map((record) => (
                  <tr key={record.visitId} onClick={() => setSelectedRecord(record)} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-950">
                    <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">{record.id}</td>
                    <td className="py-3 pr-4">{txn(record.patient)}</td>
                    <td className="py-3 pr-4">{txn(record.service)}</td>
                    <td className="py-3 pr-4">{txn(record.receptionist)}</td>
                    <td className="py-3 pr-4">{txn(record.entryDate)}</td>
                    <td className="py-3 pr-4"><StatusBadge status={record.status} /></td>
                    <td className="py-3 pr-4">{txn(record.insurance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ClientPagination
            page={admissionPagination.page}
            totalItems={filteredRecords.length}
            totalPages={admissionPagination.totalPages}
            onPageChange={admissionPagination.setPage}
            label={tx("admissions")}
          />
        </section>

        <aside className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold text-slate-900 dark:text-white">{tx("Detail selection")}</h2>
            {selectedRecord ? (
              <div className="mt-4 space-y-3">
                <Info label={tx("Patient")} value={selectedRecord.patient} />
                <Info label={tx("Service")} value={selectedRecord.service} />
                <Info label={tx("Réceptionniste")} value={selectedRecord.receptionist} />
                <Info label={tx("Motif")} value={selectedRecord.reason} />
                <Info label={tx("Heure d'arrivee")} value={`${selectedRecord.entryHour}h`} />
                <Info label={tx("Statut")} value={<StatusBadge status={selectedRecord.status} />} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500">{tx("Selectionnez une admission.")}</p>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold text-slate-900 dark:text-white">{tx("Patients frequents")}</h2>
            <div className="mt-4 space-y-3">
              {frequentAdmissions.length === 0 ? (
                <p className="text-sm text-slate-500">{tx("Aucune recurrence detectee.")}</p>
              ) : frequentAdmissions.map((item) => (
                <div key={item.patientId} className="flex items-center justify-between rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">
                  <span className="font-medium text-slate-900 dark:text-white">{txn(item.patient)}</span>
                  <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-semibold text-blue-700">{txn(item.count)}</span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Metric({ label, value, tone = "default" }: { label: string; value: number; tone?: "default" | "blue" | "green" | "red" | "amber" }) {
  const colors = {
    default: "text-slate-900 dark:text-white",
    blue: "text-blue-700 dark:text-blue-300",
    green: "text-emerald-700 dark:text-emerald-300",
    red: "text-red-700 dark:text-red-300",
    amber: "text-amber-700 dark:text-amber-300",
  };
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"><p className="text-xs text-slate-500">{txn(label)}</p><p className={`mt-2 text-2xl font-semibold ${colors[tone]}`}>{txn(value)}</p></div>;
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950"><p className="text-xs text-slate-500">{txn(label)}</p><div className="mt-1 font-medium text-slate-900 dark:text-white">{txn(value)}</div></div>;
}

const VISIT_STATUS_LABELS: Record<string, string> = {
  REGISTERED: "Enregistré",
  AWAITING_PAYMENT: "En attente de paiement",
  ORIENTED: "Orienté",
  IN_CONSULTATION: "En consultation",
  COMPLETED: "Terminé",
  CANCELLED: "Annulé",
};

function StatusBadge({ status }: { status: string }) {
  const raw = status.toUpperCase();
  const label = VISIT_STATUS_LABELS[raw] ?? status;
  const normalized = (raw === "COMPLETED" ? "TERMINE" : raw === "CANCELLED" ? "ANNULE" : raw === "AWAITING_PAYMENT" ? "ATTENTE PAIEMENT" : raw);
  const tone = normalized.includes("TERMINE") || normalized.includes("ACTIVE")
    ? "bg-emerald-100 text-emerald-700"
    : normalized.includes("PAIEMENT") || normalized.includes("ATTENTE")
    ? "bg-amber-100 text-amber-700"
    : normalized.includes("ANNULE")
    ? "bg-red-100 text-red-700"
    : "bg-blue-100 text-blue-700";
  return <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{txn(label)}</span>;
}

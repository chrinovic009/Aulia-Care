import { Component, ErrorInfo, ReactNode, useEffect, useMemo, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import DashboardWelcome from "../../components/common/DashboardWelcome";
import { apiFetch } from "../../config/api";
import { useRealtime } from "../../context/RealtimeContext";
import { appLocale, tx, txn } from "../../i18n";

type LabRequest = {
  id: string;
  status: string;
  requestedAt: string;
  completedAt?: string | null;
  specimenType?: string | null;
  priority?: string | null;
  notes?: string | null;
  patient?: { firstName?: string; lastName?: string; phone?: string | null };
  requestedBy?: { displayName?: string | null; firstName?: string | null; lastName?: string | null };
  consultation?: { provider?: { displayName?: string | null; firstName?: string | null; lastName?: string | null } | null } | null;
  results?: Array<{ id: string; resultName: string; resultValue: string; units?: string | null; interpretation?: string | null; verified: boolean; reportedAt: string }>;
};

const formatName = (request: LabRequest) =>
  [request.patient?.firstName, request.patient?.lastName].filter(Boolean).join(" ") || "Patient non renseigne";

const formatUserName = (user?: { displayName?: string | null; firstName?: string | null; lastName?: string | null } | null) =>
  user?.displayName || [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "-";

const formatDate = (value?: string | null) =>
  value ? new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "-";

class DashboardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("DashboardLaboratoire crashed", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 p-6 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
          <div className="rounded-lg border border-red-200 bg-white p-6 shadow-sm dark:border-red-900 dark:bg-slate-900">
            <h2 className="text-xl font-semibold">{tx("Le tableau de bord a rencontré une erreur")}</h2>
            <p className="mt-2 text-sm">{tx("Actualisez la page ou revenez plus tard. Si le problème persiste, vérifiez la connexion au backend.")}</p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function DashboardLaboratoire() {
  const { socket } = useRealtime();
  const [requests, setRequests] = useState<LabRequest[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<LabRequest | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  // Dashboard data (read-only supervision)
  const [overview, setOverview] = useState<any | null>(null);
  const [workflow, setWorkflow] = useState<Record<string, number>>({});
  const [alerts, setAlerts] = useState<any[]>([]);
  const [validations, setValidations] = useState<any[]>([]);
  const [performance, setPerformance] = useState<any | null>(null);
  const [topTests, setTopTests] = useState<any[]>([]);
  const [staffPerformance, setStaffPerformance] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [revenue, setRevenue] = useState<any | null>(null);
  const [quality, setQuality] = useState<any | null>(null);
  const [recentActivity, setRecentActivity] = useState<any[]>([]);

  const loadRequests = async () => {
    setIsLoading(true);
    try {
      const data = await apiFetch<LabRequest[]>("/laboratory");
      setRequests(data);
      setSelectedRequest((current) => current || data[0] || null);    } catch (err) {
      console.error('Unable to load laboratory requests', err);
      setRequests([]);
      setSelectedRequest(null);    } finally {
      setIsLoading(false);
    }
  };

  const loadMetrics = async () => {
    try {
      const data = await apiFetch('/laboratory/dashboard/overview');
      setOverview(data);
      setPerformance(data?.performance || null);
      setTopTests(data?.topTests || []);
      setStaffPerformance(data?.staffPerformance || []);
      setInventory(data?.inventory || []);
      setRevenue(data?.revenue || null);
      setQuality(data?.quality || null);
      setRecentActivity(data?.recentActivity || []);
    } catch (err) {
      console.error('Unable to load laboratory overview', err);
      setOverview(null);
      setPerformance(null);
      setTopTests([]);
      setStaffPerformance([]);
      setInventory([]);
      setRevenue(null);
      setQuality(null);
      setRecentActivity([]);
    }
  };

  const loadWorkflow = async () => {
    try {
      const data = await apiFetch('/laboratory/dashboard/workflow');
      setWorkflow(data || {});
    } catch (err) {
      console.error('Unable to load workflow', err);
      setWorkflow({});
    }
  };

  const loadAlerts = async () => {
    try {
      const data = await apiFetch('/laboratory/dashboard/alerts');
      setAlerts(data || []);
    } catch (err) {
      console.error('Unable to load alerts', err);
      setAlerts([]);
    }
  };

  const loadValidations = async () => {
    try {
      const data = await apiFetch('/laboratory/validations');
      setValidations(data?.items || []);
    } catch (err) {
      console.error('Unable to load laboratory validations', err);
      setValidations([]);
    }
  };

  const refreshDashboard = async () => {
    await Promise.allSettled([loadRequests(), loadMetrics(), loadWorkflow(), loadAlerts(), loadValidations()]);
  };

  useEffect(() => {
    refreshDashboard();
    const handler = () => {
      refreshDashboard();
    };
    window.addEventListener("aulia:consultation.created", handler);
    window.addEventListener("aulia:patient.updated", handler);
    window.addEventListener("aulia:clinicalDataUpdated", handler);
    window.addEventListener("aulia:lab.request.created", handler);
    window.addEventListener("aulia:lab.result.created", handler);
    const refreshFromSocket = () => refreshDashboard();
    socket?.on("lab.result.created", refreshFromSocket);
    socket?.on("lab.item.assigned", refreshFromSocket);
    socket?.on("lab.critical-alert.acknowledged", refreshFromSocket);
    return () => {
      window.removeEventListener("aulia:consultation.created", handler);
      window.removeEventListener("aulia:patient.updated", handler);
      window.removeEventListener("aulia:clinicalDataUpdated", handler);
      window.removeEventListener("aulia:lab.request.created", handler);
      window.removeEventListener("aulia:lab.result.created", handler);
      socket?.off("lab.result.created", refreshFromSocket);
      socket?.off("lab.item.assigned", refreshFromSocket);
      socket?.off("lab.critical-alert.acknowledged", refreshFromSocket);
    };
  }, [socket]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return requests.filter((request) => {
      const matchesStatus = statusFilter === "ALL" || request.status === statusFilter;
      const haystack = [formatName(request), request.specimenType, request.priority, request.notes, formatUserName(request.requestedBy)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return matchesStatus && (!normalized || haystack.includes(normalized));
    });
  }, [requests, query, statusFilter]);

  // Dashboard is read-only: no creation or modification allowed here

  return (
    <DashboardErrorBoundary>
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta title={tx("Laboratoire | Aulia Care")} description={tx("Demandes d'examens et resultats en temps reel.")} />
      <PageBreadcrumb pageTitle={tx("Laboratoire")} />

      <div className="mb-5">
        <DashboardWelcome eyebrow={tx("Aulia Care · Laboratoire")} description={tx("Visualisez les examens reçus, les résultats à valider et l’activité du laboratoire.")} actionLabel={tx("Ouvrir les validations")} to="/laboratoire/validations" />
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{tx("Examens laboratoire")}</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{tx("Reception, execution et validation des resultats patients.")}</p>
          </div>
          <button onClick={() => refreshDashboard()} className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white">{tx("Actualiser")}</button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label={tx("Demandes reçues aujourd'hui")} value={overview?.requestsToday ?? 0} />
          <Metric label={tx("Examens réalisés aujourd'hui")} value={overview?.examsToday ?? 0} />
          <Metric label={tx("Résultats en attente")} value={overview?.resultsPending ?? 0} tone="amber" />
          <Metric label={tx("Validés aujourd'hui")} value={overview?.resultsValidatedToday ?? 0} tone="green" />
          <Metric label={tx("Examens en retard")} value={overview?.overdue ?? 0} tone="red" />
          <Metric label={tx("Revenu du jour")} value={overview?.revenueToday ?? 0} />
        </div>
      </section>

      

      <div className="mt-6 grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid gap-3 md:grid-cols-[1fr_150px] xl:grid-cols-1">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tx("Rechercher patient, examen, medecin...")} className="rounded-lg border border-slate-200 px-4 py-3 text-sm outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-lg border border-slate-200 px-4 py-3 text-sm outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white">
              <option value="ALL">{tx("Tous")}</option>
              <option value="REQUESTED">{tx("Demandes")}</option>
              <option value="IN_PROGRESS">{tx("En cours")}</option>
              <option value="COMPLETED">{tx("Completes")}</option>
              <option value="VERIFIED">{tx("Verifiees")}</option>
            </select>
          </div>

          <div className="mt-4 space-y-3">
            {isLoading ? (
              <p className="text-sm text-slate-500">{tx("Chargement...")}</p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-slate-500">{tx("Aucune demande trouvee.")}</p>
            ) : filtered.map((request) => (
              <button
                key={request.id}
                onClick={() => setSelectedRequest(request)}
                className={`w-full rounded-lg border p-3 text-left transition ${selectedRequest?.id === request.id ? "border-blue-300 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/40" : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{txn(formatName(request))}</p>
                    <p className="mt-1 text-xs text-slate-500">{txn(request.specimenType) || tx("Examen")} - {txn(formatDate(request.requestedAt))}</p>
                  </div>
                  <StatusBadge status={request.status} />
                </div>
                <p className="mt-2 text-xs text-slate-500">{tx("Medecin:")} {txn(formatUserName(request.requestedBy || request.consultation?.provider))}</p>
              </button>
            ))}
          </div>
        </aside>

        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{tx("Centre de supervision")}</h2>
              </div>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
              <Panel title={tx("Workflow temps réel")}>
                {Object.keys(workflow).length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune donnée de workflow disponible.")}</p>
                ) : (
                  <div className="grid gap-2">
                    {Object.entries(workflow).map(([step, count]) => (
                      <div key={step} className="flex items-center justify-between rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                        <div className="text-sm text-slate-700 dark:text-slate-300">{txn(step)}</div>
                        <div className="font-semibold text-slate-900 dark:text-white">{txn(count)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={tx("Alertes critiques")}>
                {alerts.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune alerte critique.")}</p>
                ) : (
                  alerts.map((a, idx) => (
                    <div key={idx} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                      <div className="font-semibold">{txn(a.title) || tx('URGENT')}</div>
                      <div className="text-xs">{txn(a.message)}</div>
                      <div className="mt-1 text-xs text-slate-600">{txn(a.meta) || ''}</div>
                    </div>
                  ))
                )}
              </Panel>

              <Panel title={tx("Validations en attente")}>
                {validations.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune validation en attente.")}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-slate-500">
                          <th>{tx("Patient")}</th>
                          <th>{tx("Examen")}</th>
                          <th>{tx("Laborantin")}</th>
                          <th>{tx("Date saisie")}</th>
                          <th>{tx("Statut")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validations.map((v: any) => (
                          <tr key={v.id} className="border-t">
                            <td className="py-2">{txn(v.patientName)}</td>
                            <td className="py-2">{txn(v.testName)}</td>
                            <td className="py-2">{txn(v.technicianName) || '-'}</td>
                            <td className="py-2">{v.submittedAt ? txn(new Date(v.submittedAt).toLocaleString(appLocale())) : '-'}</td>
                            <td className="py-2">{txn(v.resultStatus) || txn(v.status) || tx('PENDING')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
              <Panel title={tx("Performance du laboratoire")}>
                {performance ? (
                  <div className="text-sm">
                    <div>{tx("Demandes aujourd'hui:")} {txn(performance.requestsToday) ?? 0}</div>
                    <div>{tx("Examens traités aujourd'hui:")} {txn(performance.processedToday) ?? 0}</div>
                    <div>{tx("Taux de traitement:")} {txn(performance.value) ?? 0}%</div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">{tx("Aucune donnée de performance.")}</p>
                )}
              </Panel>

              <Panel title={tx("Top examens demandés")}>
                {topTests.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucun examen disponible.")}</p>
                ) : (
                  <ol className="list-decimal list-inside text-sm">
                    {topTests.map((t: any, idx: number) => (
                      <li key={idx} className="py-1">{txn(t.testName)} — {txn(t.count)}</li>
                    ))}
                  </ol>
                )}
              </Panel>

              <Panel title={tx("Productivité du personnel")}>
                {staffPerformance.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune donnée.")}</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    {staffPerformance.map((s: any) => (
                      <div key={s.name} className="flex items-center justify-between rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                        <div>{txn(s.name)}</div>
                        <div className="text-slate-600">{txn(s.percent)}%</div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
              <Panel title={tx("Surveillance du stock")}>
                {inventory.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucun consommable disponible.")}</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    {inventory.map((item: any) => (
                      <div key={item.id} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                        <div className="flex items-center justify-between gap-2">
                          <span>{txn(item.name)}</span>
                          <span className="font-semibold">{txn(item.percent)} %</span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{tx("Restant:")} {txn(item.quantity)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={tx("Revenus")}>
                {revenue ? (
                  <div className="text-sm">
                    <div>{tx("Total de la base:")} {txn(Number(revenue.total ?? 0).toLocaleString(appLocale()))} {tx("CDF")}</div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">{tx("Aucune donnée financière.")}</p>
                )}
              </Panel>

              <Panel title={tx("Indicateurs qualité")}>
                {quality ? (
                  <div className="text-sm">
                    <div>{tx("Validations réussies:")} {txn(quality.validationsCount) ?? 0}</div>
                    <div>{tx("Envois aujourd'hui:")} {txn(quality.sentCount) ?? 0}</div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">{tx("Aucune donnée qualité.")}</p>
                )}
              </Panel>
            </div>

            <div className="mt-6">
              <Panel title={tx("Historique récent")}>
                {recentActivity.length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune activité récente aujourd'hui.")}</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {recentActivity.map((a: any, idx: number) => (
                      <li key={idx} className="text-slate-700 dark:text-slate-300">{txn(new Date(a.when).toLocaleString(appLocale()))} — {txn(a.description)}</li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </section>
      </div>
    </div>
    </DashboardErrorBoundary>
  );
}

function Metric({ label, value, tone = "default" }: { label: string; value: number; tone?: "default" | "amber" | "green" | "red" }) {
  const colors = {
    default: "text-slate-900 dark:text-white",
    amber: "text-amber-700 dark:text-amber-300",
    green: "text-emerald-700 dark:text-emerald-300",
    red: "text-red-700 dark:text-red-300",
  };
  return <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950"><p className="text-xs leading-4 text-slate-500">{txn(label)}</p><p className={`mt-2 text-2xl font-semibold ${colors[tone]}`}>{txn(value)}</p></div>;
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h3 className="text-sm font-semibold text-slate-900 dark:text-white">{txn(title)}</h3><div className="mt-3 space-y-3">{children}</div></div>;
}

// Note: Input and Info helpers removed — dashboard is read-only supervision-only

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "VERIFIED" || status === "COMPLETED"
      ? "bg-emerald-100 text-emerald-700"
      : status === "REQUESTED"
      ? "bg-amber-100 text-amber-700"
      : "bg-blue-100 text-blue-700";
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{txn(status)}</span>;
}

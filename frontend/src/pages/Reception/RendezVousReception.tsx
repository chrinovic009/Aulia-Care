import { useEffect, useMemo, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { useRealtime } from "../../context/RealtimeContext";
import { getAuthHeaders } from "../../config/api";
import { tx, txn } from "../../i18n";

const statusColor: Record<string, string> = {
  "En attente": "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  "Confirmé · en attente": "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
  "Reçu · en consultation": "bg-aulia-mist text-aulia-teal dark:bg-aulia-teal/20 dark:text-aulia-mist",
  "Consultation effectuée": "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  Confirmé: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
  Refusé: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
  Reprogrammé: "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200",
  Urgent: "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200",
};

const priorityColor: Record<string, string> = {
  Normale: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100",
  Prioritaire: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  Urgent: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
};


type ReceptionRequest = {
  id: string;
  patientName: string;
  service: string;
  doctorRequested: string;
  dateRequested: string;
  status: string;
  priority: string;
  phone: string;
  age: number;
  dossier: string;
  lastVisits: string;
  motive: string;
  requestedOn: string;
  [key: string]: any;
};

const isReceivedAppointment = (request: ReceptionRequest) =>
  ["CHECKED_IN", "COMPLETED"].includes(String(request.appointmentStatus || "").toUpperCase()) ||
  ["REÇU · EN CONSULTATION", "CONSULTATION EFFECTUÉE", "DÉJÀ EFFECTUÉ"].includes(String(request.status || "").toUpperCase());

function toReceptionRequest(appointment: any): ReceptionRequest {
  const patient = appointment.patient || {};
  const rawStatus = String(appointment.status || "SCHEDULED").toUpperCase();
  const consultationStatus = String(appointment.consultation?.status || "").toUpperCase();
  const status = rawStatus === "COMPLETED" || consultationStatus === "FINALIZED"
    ? "Déjà effectué"
    : rawStatus === "CHECKED_IN" || consultationStatus === "IN_PROGRESS"
      ? "En consultation"
      : rawStatus === "CONFIRMED" ? "Confirmé"
        : rawStatus === "CANCELLED" ? "Refusé"
          : "En attente";
  const receptionStatus = rawStatus === "COMPLETED" || consultationStatus === "FINALIZED"
    ? "Consultation effectuée"
    : rawStatus === "CHECKED_IN" || consultationStatus === "IN_PROGRESS"
      ? "Reçu · en consultation"
      : rawStatus === "CONFIRMED" ? "Confirmé · en attente" : status;
  return {
    ...appointment,
    patientName: [patient.lastName, patient.firstName].filter(Boolean).join(" ") || "Patient non renseigné",
    service: appointment.serviceUnit?.name || "Service à confirmer",
    // Booked by a physician: the appointment is with that physician.
    doctorRequested: (appointment.physician ? appointment.physician.displayName || [appointment.physician.firstName, appointment.physician.lastName].filter(Boolean).join(" ") : null) || appointment.provider?.displayName || "À affecter",
    dateRequested: appointment.scheduledAt ? new Date(appointment.scheduledAt).toLocaleString("fr-CD") : "Non planifié",
    requestedOn: appointment.scheduledAt,
    status: receptionStatus,
    appointmentStatus: rawStatus,
    priority: appointment.priority || "Normale",
    phone: patient.phone || "—",
    age: patient.dateOfBirth ? Math.max(0, new Date().getFullYear() - new Date(patient.dateOfBirth).getFullYear()) : 0,
    dossier: patient.externalId || patient.id || "—",
    lastVisits: appointment.reason || "—",
    motive: appointment.reason || "Nouvelle visite",
  };
}

export default function RendezVousReception() {
  const { socket } = useRealtime();
  const [requests, setRequests] = useState<ReceptionRequest[]>([]);
  const [filter, setFilter] = useState<'day' | 'week' | 'month'>('week');
  const [selectedRequest, setSelectedRequest] = useState<any>(null);
  const [reprogramDate, setReprogramDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reprogramTime, setReprogramTime] = useState("09:00");
  const [refusalReason, setRefusalReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);

        const appsRes = await fetch(`${API_BASE_URL}/appointments`, { credentials: "include" });
        const apps = appsRes.ok ? await appsRes.json() : [];
        setRequests(Array.isArray(apps) ? apps.map(toReceptionRequest) : []);
      } catch (e) {
        console.error("Error loading reception data:", e);
        setRequests([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const reload = async () => {
      const response = await fetch(`${API_BASE_URL}/appointments`, { credentials: "include" });
      if (response.ok) setRequests((await response.json()).map(toReceptionRequest));
    };
    const timer = window.setInterval(() => { void reload().catch(() => undefined); }, 15_000);
    return () => window.clearInterval(timer);
  }, [API_BASE_URL]);

  useEffect(() => {
    const refresh = async () => {
      const response = await fetch(`${API_BASE_URL}/appointments`, { credentials: "include" });
      if (response.ok) setRequests((await response.json()).map(toReceptionRequest));
    };
    socket?.on("appointment.created", refresh);
    socket?.on("appointment.updated", refresh);
    return () => {
      socket?.off("appointment.created", refresh);
      socket?.off("appointment.updated", refresh);
    };
  }, [API_BASE_URL, socket]);

  const stats = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const todayRequests = requests.filter((item) => {
      const date = new Date(item.requestedOn);
      return date >= today && date < tomorrow;
    });
    const total = todayRequests.length;

    const confirmed = todayRequests.filter((item) => {
      const s = (item.appointmentStatus || item.status || "").toString().toUpperCase();
      return s === "CONFIRMED" || s === "CONFIRME" || s === "CONFIRMÉ" || s === "CONFIRMÉE";
    }).length;

    const pending = todayRequests.filter((item) => {
      const s = (item.appointmentStatus || item.status || "").toString().toUpperCase();
      return s === "CHECKED_IN" || s === "CHECKEDIN" || s === "CHECKED-IN" || s === "EN_ATTENTE";
    }).length;

    const refused = todayRequests.filter((item) => {
      const s = (item.appointmentStatus || item.status || "").toString().toUpperCase();
      return s === "CANCELLED" || s === "CANCELÉ" || s === "REFUSÉ" || s === "REFUSE";
    }).length;

    return { total, confirmed, pending, refused };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const MS_PER_DAY = 1000 * 60 * 60 * 24;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const getIso = (r: any) => r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date;

    const diffDays = (iso?: string) => {
      if (!iso) return 9999;
      const d = new Date(iso);
      return Math.round((d.getTime() - startOfToday.getTime()) / MS_PER_DAY);
    };

    if (filter === 'day') return requests.filter((r) => diffDays(getIso(r)) === 0);
    if (filter === 'week') return requests.filter((r) => {
      const d = diffDays(getIso(r));
      return d >= 0 && d <= 7;
    });
    if (filter === 'month') return requests.filter((r) => {
      const d = diffDays(getIso(r));
      return d >= 0 && d <= 30;
    });
    if (filter === 'nextMonth') return requests.filter((r) => {
      const d = diffDays(getIso(r));
      return d > 30 && d <= 62; // approx next month
    });
    if (filter === 'past') return requests.filter((r) => diffDays(getIso(r)) < 0);

    return requests;
  }, [requests, filter]);

  // Derived metrics for the aside
  const todayRequests = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return requests.filter((r) => {
      const iso = r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date;
      if (!iso) return false;
      const d = new Date(iso);
      return d >= start && d < end;
    });
  }, [requests]);

  const mostBookedServiceToday = useMemo(() => {
    const map: Record<string, number> = {};
    todayRequests.forEach((r) => { map[r.service || '—'] = (map[r.service || '—'] || 0) + 1; });
    const entries = Object.entries(map);
    if (entries.length === 0) return { service: '—', count: 0 };
    const max = entries.sort((a, b) => b[1] - a[1])[0];
    return { service: max[0], count: max[1] };
  }, [todayRequests]);

  const nextUpcoming = useMemo(() => {
    const now = new Date();
    const future = requests
      .map((r) => ({ r, iso: new Date(r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date || null) }))
      .filter((x) => x.iso && x.iso > now)
      .sort((a, b) => a.iso.getTime() - b.iso.getTime());
    if (!future.length) return null;
    return { ...future[0].r, time: future[0].iso };
  }, [requests]);

  const cancelledOrMissed = useMemo(() => {
    const now = new Date();
    return requests.filter((r) => {
      const s = (r.appointmentStatus || r.status || '').toString().toUpperCase();
      const iso = r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date;
      if (s === 'CANCELLED' || s === 'CANCELÉ' || s === 'REFUSE' || s === 'REFUSÉ') return true;
      if (iso) {
        const d = new Date(iso);
        if (d < now && !(s === 'CONFIRMED' || s === 'CONFIRME' || s === 'CONFIRMÉ')) return true; // missed
      }
      return false;
    }).slice(0, 50);
  }, [requests]);

  const emergencyQueueToday = useMemo(() => {
    return requests.filter((r) => {
      const priority = (r.priority || '').toString().toUpperCase();
      const iso = r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date;
      if (!iso) return false;
      const d = new Date(iso);
      const start = new Date(); start.setHours(0,0,0,0);
      const end = new Date(start.getTime() + 24*60*60*1000);
      return (priority === 'URGENT' || priority.includes('URG')) && d >= start && d < end;
    }).slice(0, 20);
  }, [requests]);

  const historyList = useMemo(() => {
    return requests
      .slice()
      .sort((a, b) => {
        const da = new Date(a.requestedOn || a.dateRequested || a.scheduledAt || a.startDate || a.date || 0).getTime();
        const db = new Date(b.requestedOn || b.dateRequested || b.scheduledAt || b.startDate || b.date || 0).getTime();
        return db - da;
      })
      .slice(0, 15);
  }, [requests]);

  const lastWeekEmergencies = useMemo(() => {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return requests.filter((r) => {
      const p = (r.priority || '').toString().toUpperCase();
      const iso = r.requestedOn || r.dateRequested || r.scheduledAt || r.startDate || r.date;
      if (!iso) return false;
      const d = new Date(iso);
      return p === 'URGENT' && d >= weekAgo && d <= now;
    }).length;
  }, [requests]);

  const openRequest = (request: ReceptionRequest) => {
    setSelectedRequest(request);
    setRefusalReason("");
    const scheduled = request.requestedOn ? new Date(request.requestedOn) : new Date();
    setReprogramDate(scheduled.toISOString().slice(0, 10));
    setReprogramTime(scheduled.toTimeString().slice(0, 5));
  };

  const closeRequest = () => setSelectedRequest(null);

  const updateRequest = async (id: string, changes: Record<string, unknown>) => {
    setActionError(null);
    try {
      const url = `${API_BASE_URL}/appointments/${id}`;
      const response = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify(changes),
      });
      if (response.ok) {
        const updated = await response.json();
        setRequests((prev) => prev.map((r) => (r.id === id ? toReceptionRequest({ ...r, ...updated }) : r)));
        return true;
      }
      const body = await response.json().catch(() => null);
      setActionError(body?.message || "La modification du rendez-vous a été refusée.");
    } catch (e) {
      console.error("Error updating request:", e);
      setActionError("Impossible de joindre le serveur. Aucun changement n’a été enregistré.");
    }
    return false;
  };

  const handleConfirm = async () => {
    if (!selectedRequest) return;
    if (await updateRequest(selectedRequest.id, { status: "CONFIRMED" })) closeRequest();
  };

  const handleReprogram = async () => {
    if (!selectedRequest) return;
    if (await updateRequest(selectedRequest.id, {
      status: "SCHEDULED",
      scheduledAt: new Date(`${reprogramDate}T${reprogramTime}`).toISOString(),
    })) closeRequest();
  };

  const handleRefuse = async () => {
    if (!selectedRequest) return;
    if (!refusalReason.trim()) {
      setActionError("Le motif de refus est obligatoire.");
      return;
    }
    if (await updateRequest(selectedRequest.id, { status: "CANCELLED", statusReason: refusalReason.trim() })) closeRequest();
  };

  if (loading) {
    return (
      <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-950 min-h-screen">
        <PageBreadcrumb pageTitle={tx("Rendez-vous")} />
        <div className="flex items-center justify-center py-12">
          <p className="text-slate-600 dark:text-slate-400">{tx("Chargement des rendez-vous...")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-950 min-h-screen">
      <PageMeta
        title={tx("Rendez-vous Réception | Aulia Care")}
        description={tx("Tableau de bord de gestion des demandes de rendez-vous pour la réception.")}
      />
      <PageBreadcrumb pageTitle={tx("Rendez-vous")} />

      <div className="grid gap-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 text-slate-900 shadow-sm dark:border-gray-800 dark:bg-slate-900 dark:text-white">
            <p className="text-sm font-medium">{tx("📅 Demandes aujourd'hui")}</p>
            <p className="mt-3 text-3xl font-semibold">{txn(stats.total)}</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Demandes en file de gestion")}</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-5 text-slate-900 shadow-sm dark:border-gray-800 dark:bg-slate-900 dark:text-white">
            <p className="text-sm font-medium">{tx("🟢 Confirmés")}</p>
            <p className="mt-3 text-3xl font-semibold">{txn(stats.confirmed)}</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Rendez-vous validés")}</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-5 text-slate-900 shadow-sm dark:border-gray-800 dark:bg-slate-900 dark:text-white">
            <p className="text-sm font-medium">{tx("🟡 En attente validation")}</p>
            <p className="mt-3 text-3xl font-semibold">{txn(stats.pending)}</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Demandes à traiter")}</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-5 text-slate-900 shadow-sm dark:border-gray-800 dark:bg-slate-900 dark:text-white">
            <p className="text-sm font-medium">{tx("🔴 Refusés / reportés")}</p>
            <p className="mt-3 text-3xl font-semibold">{txn(stats.refused)}</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Rendez-vous recalés")}</p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Demandes de rendez-vous")}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Le centre de gestion des demandes médicales de la réception.")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setFilter('day')} aria-pressed={filter==='day'} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter==='day' ? 'border border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                  {tx("Jour")}
                </button>
                <button onClick={() => setFilter('week')} aria-pressed={filter==='week'} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter==='week' ? 'border border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                  {tx("Semaine")}
                </button>
                <button onClick={() => setFilter('month')} aria-pressed={filter==='month'} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter==='month' ? 'border border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                  {tx("Mois")}
                </button>
              </div>
            </div>

            {filteredRequests.length === 0 && (
              <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/40">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{tx("Aucune demande de rendez-vous sur cette période")}</p>
                <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{tx("Les nouvelles demandes des patients et des médecins apparaîtront ici dès leur enregistrement.")}</p>
              </div>
            )}

            <div className={`${filteredRequests.length === 0 ? "hidden" : "hidden md:block"} overflow-x-auto`}>
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-3 px-3">{tx("Patient")}</th>
                    <th className="py-3 px-3">{tx("Service")}</th>
                    <th className="py-3 px-3">{tx("Médecin demandé")}</th>
                    <th className="py-3 px-3">{tx("Date souhaitée")}</th>
                    <th className="py-3 px-3">{tx("Statut")}</th>
                    <th className="py-3 px-3">{tx("Priorité")}</th>
                    <th className="py-3 px-3">{tx("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequests.map((request) => (
                    <tr key={request.id} className="border-b border-slate-200 dark:border-slate-700">
                      <td className="py-3 px-3 text-slate-900 dark:text-white">{txn(request.patientName)}</td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{txn(request.service)}</td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{txn(request.doctorRequested)}</td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{txn(request.dateRequested)}</td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusColor[request.status]}`}>{txn(request.status)}</span>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${priorityColor[request.priority]}`}>{txn(request.priority)}</span>
                      </td>
                      <td className="py-3 px-3">
                        <button onClick={() => openRequest(request)} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                          {tx("Voir")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 space-y-4 md:hidden">
              {filteredRequests.map((request) => (
                <div key={request.id} className="rounded-3xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{txn(request.patientName)}</p>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{txn(request.service)} • {txn(request.dateRequested)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusColor[request.status]}`}>{txn(request.status)}</span>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${priorityColor[request.priority]}`}>{txn(request.priority)}</span>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 text-sm text-slate-600 dark:text-slate-300">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-white">{tx("Médecin demandé:")}</span> {txn(request.doctorRequested)}
                    </div>
                    <div>
                      <span className="font-medium text-slate-900 dark:text-white">{tx("Telephone:")}</span> {txn(request.phone)}
                    </div>
                  </div>
                  <button onClick={() => openRequest(request)} className="mt-4 inline-flex w-full justify-center rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200">
                    {tx("Voir")}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <aside className="space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Suivi opérationnel")}</h4>
              <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{tx("Les créneaux sont contrôlés par le serveur à la confirmation et à la reprogrammation. Aucun conseil clinique ou délai estimé fictif n’est affiché.")}</p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Calendrier global")}</h4>
              <div className="mt-4 grid gap-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
                  <p className="text-sm uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">{tx("Jour")}</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">{txn(mostBookedServiceToday.service)} • {txn(mostBookedServiceToday.count)} {tx("rendez-vous")}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
                  <p className="text-sm uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">{tx("Semaine")}</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">{tx("Urgences cette semaine passée •")} {txn(lastWeekEmergencies)} {tx("cas")}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
                  <p className="text-sm uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">{tx("Mois")}</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">{tx("Affectation médicale gérée par le service")}</p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tx("Annulés / non respectés:")} {cancelledOrMissed.length}</p>
                </div>
              </div>
            </div>

            {nextUpcoming && (
              <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
                <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Prochain rendez-vous")}</h4>
                <div className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                  <div className="font-medium text-slate-900 dark:text-white">{txn((nextUpcoming as any).patientName) || txn((nextUpcoming as any).patient) || txn((nextUpcoming as any).displayName) || '—'}</div>
                  <div className="text-xs">{txn(new Date((nextUpcoming as any).time).toLocaleString())} • {txn((nextUpcoming as any).service) || '—'}</div>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("File des urgences")}</h4>
              <div className="mt-3 space-y-3 text-sm text-slate-600 dark:text-slate-300">
                    {emergencyQueueToday.map((e) => (
                      <div key={e.id || e._id || `${e.patient}-${e.scheduledAt}`} className="flex items-center gap-3 py-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-white shadow-sm">
                          <div className="h-8 w-8 rounded-full bg-rose-200 text-rose-800 flex items-center justify-center">!</div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <div className="truncate">
                              <div className="text-sm font-medium text-slate-900 dark:text-white">{txn(e.patientName) || txn(e.patient) || txn(e.patientDisplay) || txn(e.displayName) || '—'}</div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">{txn(e.service) || txn(e.department) || '—'}</div>
                            </div>
                            <div className="ml-2 flex-shrink-0 text-xs text-rose-600">{txn((e.priority || 'Urgent').toString())}</div>
                          </div>
                        </div>
                      </div>
                    ))}
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-slate-900">
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Historique rendez-vous")}</h4>
              <ul className="mt-3 space-y-3 text-sm text-slate-600 dark:text-slate-300">
                {historyList.map((h) => (
                  <li key={h.id || h._id || `${h.patient}-${h.requestedOn}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
                    <div className="font-semibold text-slate-900 dark:text-white">{txn(h.patientName) || txn(h.patient) || txn(h.displayName) || '—'}</div>
                    <div>{txn(h.service) || txn(h.appointmentType) || txn(h.note) || '—'}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{txn(new Date(h.requestedOn || h.dateRequested || h.scheduledAt || h.startDate || h.date || 0).toLocaleString())}</div>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </div>

      {selectedRequest && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-xl dark:bg-slate-900">
            <div className="max-h-[calc(100vh-3rem)] overflow-y-auto p-6">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-xl font-semibold text-slate-900 dark:text-white">{tx("Détails de la demande")}</h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tx("Gérer la demande avant confirmation, reprogrammation ou refus.")}</p>
                </div>
                <button onClick={closeRequest} className="rounded-full border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-600 dark:text-slate-200">{tx("Fermer")}</button>
              </div>

              <div className="grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
                <div className="space-y-6">
                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Informations patient")}</h4>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Nom")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.patientName)}</div>
                      </div>
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Téléphone")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.phone)}</div>
                      </div>
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Âge")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.age)} {tx("ans")}</div>
                      </div>
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Dossier médical")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.dossier)}</div>
                      </div>
                    </div>
                    <div className="mt-5">
                      <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Dernières visites")}</div>
                      <div className="mt-2 rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">{txn(selectedRequest.lastVisits)}</div>
                    </div>
                  </div>

                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Motif du rendez-vous")}</h4>
                    <p className="mt-3 text-slate-700 dark:text-slate-200">{txn(selectedRequest.motive)}</p>
                  </div>

                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Choix médical")}</h4>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Service demandé")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.service)}</div>
                      </div>
                      <div className="rounded-2xl bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white border border-gray-200 dark:border-slate-700">
                        <div className="text-sm text-slate-500 dark:text-slate-400">{tx("Médecin demandé")}</div>
                        <div className="mt-1 font-semibold">{txn(selectedRequest.doctorRequested)}</div>
                      </div>
                    </div>
                    <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">{tx("Si aucun médecin spécifique, la réception peut assigner automatiquement en fonction de la charge.")}</p>
                  </div>

                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Disponibilité")}</h4>
                    <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{tx("Le créneau est vérifié contre les rendez-vous actifs de l’unité lors de l’enregistrement. En cas de collision, le backend refuse la modification.")}</p>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Actions réceptionniste")}</h4>
                    <div className="mt-4 space-y-3">
                      {actionError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{txn(actionError)}</p> : null}
                      <button disabled={isReceivedAppointment(selectedRequest)} onClick={handleConfirm} className="w-full rounded-2xl bg-emerald-900 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45">{tx("✅ Confirmer")}</button>
                      <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{tx("🔄 Reprogrammer")}</p>
                        <div className="mt-4 space-y-3">
                          <input type="date" value={reprogramDate} onChange={(e) => setReprogramDate(e.target.value)} className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                          <input type="time" value={reprogramTime} onChange={(e) => setReprogramTime(e.target.value)} className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                          <button disabled={isReceivedAppointment(selectedRequest)} onClick={handleReprogram} className="w-full rounded-2xl bg-sky-900 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-45">{tx("Reprogrammer")}</button>
                        </div>
                      </div>
                      <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{tx("❌ Refuser")}</p>
                        <textarea placeholder={tx("Motif de refus")} value={refusalReason} onChange={(e) => setRefusalReason(e.target.value)} className="mt-3 h-24 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                        <button disabled={isReceivedAppointment(selectedRequest)} onClick={handleRefuse} className="mt-3 w-full rounded-2xl bg-red-900 px-4 py-3 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-45">{tx("Refuser")}</button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-3xl border border-gray-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Informations de contrôle")}</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{tx("Ce centre vérifie les disponibilités, équilibre la charge et priorise les urgences avant attribution.")}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

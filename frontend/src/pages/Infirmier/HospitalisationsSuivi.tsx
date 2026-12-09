import { useEffect, useMemo, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { fetchNurseHospitalizations, recordNurseRound } from "../../api/nurse";
import { isQueued } from "../../offline/offlineQueue";
import { ClientPagination, useClientPagination } from "../../components/common/ClientPagination";
import { tr, tx, txn } from "../../i18n";

type ClinicalState = "Stable" | "Surveillance" | "Critique" | "Isolement";

type Hospitalisation = {
  id: string;
  patientName: string;
  age?: number;
  sex?: "M" | "F" | "Autre";
  avatarUrl?: string;
  room: string;
  bed?: string;
  service: string;
  admittedAt: string; // ISO
  status?: string;
  clinicalState: ClinicalState;
  currentTreatments?: string[];
  nurseInCharge?: string;
  nurseInChargeId?: string;
  notes?: string;
  dischargePlanned?: boolean;
  dischargeStage?: "prêt" | "attente medecin" | "attente paiement" | "attente ordonnance" | null;
  dischargedAt?: string | null;
  access?: { canWrite: boolean; reason: string };
};

const mapHospitalizationRecord = (record: any): Hospitalisation => {
  const patientName = [record.patient?.firstName, record.patient?.lastName].filter(Boolean).join(" ") || "Patient inconnu";
  const admittedAt = record.admittedAt || record.createdAt || new Date().toISOString();
  const room = record.bed?.room?.number || record.bedNumber || "—";
  const bed = record.bed?.code || record.bedNumber || "—";
  const service = record.ServiceUnit?.name || "—";
  const status = record.status || "ADMITTED";
  let clinicalState: ClinicalState = "Stable";

  if (status === "TRANSFERRED") clinicalState = "Surveillance";
  else if (status === "DISCHARGED") clinicalState = "Stable";
  else if (/critique|critical/i.test(record.admissionReason || "")) clinicalState = "Critique";
  else if (/isolement|isolation/i.test(record.admissionReason || "")) clinicalState = "Isolement";
  else clinicalState = "Surveillance";

  const age = record.patient?.dateOfBirth ? Math.floor((Date.now() - new Date(record.patient.dateOfBirth).getTime()) / (1000 * 60 * 60 * 24 * 365.25)) : undefined;
  const sex = record.patient?.gender || "Autre";

  return {
    id: record.id,
    patientName,
    age,
    sex,
    room,
    bed,
    service,
    admittedAt,
    status,
    clinicalState,
    currentTreatments: (record.Consultation || []).flatMap((consultation: any) => (consultation.prescriptions || []).flatMap((prescription: any) => (prescription.lineItems || []).map((line: any) => line.medication?.name || line.dosage).filter(Boolean))).slice(0, 8),
    nurseInCharge: record.nurseInCharge?.displayName || "—",
    nurseInChargeId: record.nurseInCharge?.id,
    notes: record.admissionReason || "Aucune note disponible",
    dischargePlanned: record.status === "DISCHARGED",
    dischargeStage: record.status === "DISCHARGED" ? "prêt" : null,
    dischargedAt: record.dischargedAt || null,
    access: record.access,
  };
};

export default function HospitalisationsSuivi() {
  const { currentUser } = useAuth();
  const [items, setItems] = useState<Hospitalisation[]>([]);
  const [query, setQuery] = useState("");
  const [filterState, setFilterState] = useState<ClinicalState | "Tous">("Tous");
  const [viewMode, setViewMode] = useState<"cards" | "rooms">("cards");
  const [selected, setSelected] = useState<Hospitalisation | null>(null);
  const [panelMode, setPanelMode] = useState<"dossier" | "historique" | "observation" | "transfer" | "discharge">("dossier");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [observationText, setObservationText] = useState("");
  const [transferRoom, setTransferRoom] = useState("");
  const [transferBed, setTransferBed] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [dischargeStageSel, setDischargeStageSel] = useState<Hospitalisation['dischargeStage']>(null);
  const [dischargeNote, setDischargeNote] = useState("");

  useTheme();

  const loadHospitalizations = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const records = await fetchNurseHospitalizations();
      setItems(records.map(mapHospitalizationRecord));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger les hospitalisations.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadHospitalizations();
    const interval = window.setInterval(() => void loadHospitalizations(), 30_000);
    const refresh = () => void loadHospitalizations();
    window.addEventListener("aulia:hospitalization.updated", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("aulia:hospitalization.updated", refresh);
    };
  }, []);

  const stats = useMemo(() => {
    const total = items.length;
    const bedsOccupied = items.filter((i) => !!i.room).length;
    const critical = items.filter((i) => i.clinicalState === "Critique").length;
    const stable = items.filter((i) => i.clinicalState === "Stable").length;
    const discharges = items.filter((i) => i.dischargePlanned).length;
    return { total, bedsOccupied, critical, stable, discharges };
  }, [items]);

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (filterState !== "Tous" && i.clinicalState !== filterState) return false;
      if (!query) return true;
      const q = query.toLowerCase();
      return [i.patientName, i.room, i.service, i.nurseInCharge].some((s) => (s || "").toLowerCase().includes(q));
    });
  }, [items, filterState, query]);
  const hospitalizationPagination = useClientPagination(filtered, 10);

  const byRooms = useMemo(() => {
    const map = new Map<string, Hospitalisation[]>();
    items.forEach((i) => {
      const r = i.room || "—";
      if (!map.has(r)) map.set(r, []);
      map.get(r)!.push(i);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const formatDuration = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    const days = Math.floor(diff / (24 * 3600 * 1000));
    if (days === 0) return "Aujourd'hui";
    if (days === 1) return "Hier";
    return `Admis il y a ${days} jours`;
  };

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const submitObservation = async () => {
    if (!selected || !observationText) return;
    try {
      const sent = await recordNurseRound(selected.id, { action: "observation", observation: observationText });
      setObservationText("");
      setPanelMode("dossier");
      if (isQueued(sent)) {
        setError("Hors ligne : observation gardée sur l’appareil avec son heure réelle, envoyée automatiquement au retour du réseau.");
        return;
      }
      await loadHospitalizations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer l'observation.");
    }
  };

  const submitTransfer = () => {
    setError("Le transfert doit être prescrit et validé par le médecin responsable avec un lit réellement disponible. Aucun changement local n’a été effectué.");
  };

  const submitDischarge = () => {
    setError("La sortie doit être validée par le médecin responsable. Aucun changement local n’a été effectué.");
  };

  const [dischargeModalOpen, setDischargeModalOpen] = useState(false);
  const [modalDischarge] = useState<Hospitalisation | null>(null);

  const finalizeDischarge = () => {
    setError("La finalisation de sortie est réservée au workflow médical validé. Aucun changement local n’a été effectué.");
    setDischargeModalOpen(false);
  };

  const canEditSelected = selected ? currentUser?.primaryRole === "ADMIN" || currentUser?.primaryRole === "SUPER_ADMIN" || Boolean(selected.access?.canWrite) : false;

  return (
    <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-950 min-h-screen">
      <PageMeta title={tx("Hospitalisations suivies | Aulia Care")} description={tx("Vue de supervision des hospitalisations pour l'infirmière")} />
      <PageBreadcrumb pageTitle={tx("Hospitalisations suivies")} />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-3xl border bg-white p-4">
          <p className="text-xs text-slate-500">{tx("Hospitalisés")}</p>
          <p className="mt-2 text-2xl font-semibold">{txn(stats.total)}</p>
        </div>
        <div className="rounded-3xl border bg-white p-4">
          <p className="text-xs text-slate-500">{tx("Lits occupés")}</p>
          <p className="mt-2 text-2xl font-semibold">{txn(stats.bedsOccupied)}</p>
        </div>
        <div className="rounded-3xl border bg-white p-4">
          <p className="text-xs text-slate-500">{tx("Critiques")}</p>
          <p className="mt-2 text-2xl font-semibold text-red-600">{txn(stats.critical)}</p>
        </div>
        <div className="rounded-3xl border bg-white p-4">
          <p className="text-xs text-slate-500">{tx("Stables")}</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700">{txn(stats.stable)}</p>
        </div>
        <div className="rounded-3xl border bg-white p-4">
          <p className="text-xs text-slate-500">{tx("Sorties prévues")}</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700">{txn(stats.discharges)}</p>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <input
          placeholder={tx("Rechercher patient, chambre, service, infirmier")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-2xl border px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white lg:w-1/2"
        />
        <select
          value={filterState}
          onChange={(e) => setFilterState(e.target.value as any)}
          className="rounded-2xl border px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          <option value="Tous">{tx("Tous")}</option>
          <option value="Stable">{tx("Stable")}</option>
          <option value="Surveillance">{tx("Surveillance")}</option>
          <option value="Critique">{tx("Critique")}</option>
          <option value="Isolement">{tx("Isolement")}</option>
        </select>
        <div className="rounded-2xl border px-3 py-2 bg-white dark:bg-slate-900">
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="radio" checked={viewMode === "cards"} onChange={() => setViewMode("cards")} />
            <span>{tx("Cartes")}</span>
          </label>
          <label className="inline-flex items-center gap-2 ml-3 text-sm">
            <input type="radio" checked={viewMode === "rooms"} onChange={() => setViewMode("rooms")} />
            <span>{tx("Par chambre")}</span>
          </label>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-3xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700 dark:border-red-800 dark:bg-red-900/10 dark:text-red-300">
          {txn(error)}
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div>
          {isLoading ? (
            <div className="rounded-3xl border bg-white p-6 text-center text-slate-500">{tx("Chargement des hospitalisations...")}</div>
          ) : viewMode === "cards" ? (
            <div className="space-y-4">
              {filtered.length === 0 ? (
                <div className="rounded-2xl p-6 bg-white">{tx("Aucune hospitalisation trouvée.")}</div>
              ) : (
                hospitalizationPagination.pageItems.map((h) => (
                  <div key={h.id} className="rounded-2xl border bg-white p-5 flex flex-col gap-4">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-lg font-semibold text-slate-800">{txn(getInitials(h.patientName))}</div>
                      <div>
                        <div className="font-semibold">{txn(h.patientName)} <span className="text-sm text-slate-500">{h.age ? tr("· {0} ans", h.age) : ''} {h.sex ? `· ${h.sex}` : ''}</span></div>
                        <div className="text-xs text-slate-500">{txn(h.service)} {tx("· Chambre")} {txn(h.room)} {tx("· Lit")} {txn(h.bed) || '—'}</div>
                      </div>
                    </div>
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">{tx("Statut clinique")}</p>
                          <p className="mt-1 font-semibold text-slate-900">{txn(h.clinicalState)}</p>
                        </div>
                        <div className="rounded-2xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">{tx("Infirmier en charge")}</p>
                          <p className="mt-1 font-semibold text-slate-900">{txn(h.nurseInCharge)}</p>
                        </div>
                        <div className="rounded-2xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">{tx("Admis")}</p>
                          <p className="mt-1 font-semibold text-slate-900">{txn(formatDuration(h.admittedAt))}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button onClick={() => { setSelected(h); setPanelMode("dossier"); }} className="rounded-2xl border px-3 py-2 text-sm">{tx("Voir dossier")}</button>
                        <button onClick={() => { setSelected(h); setPanelMode("historique"); }} className="rounded-2xl border px-3 py-2 text-sm">{tx("Historique")}</button>
                        <button
                          disabled={!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId)}
                          onClick={() => { setSelected(h); setPanelMode("observation"); setObservationText(""); }}
                          className={`rounded-2xl border px-3 py-2 text-sm ${!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId) ? 'cursor-not-allowed opacity-50' : ''}`}
                        >
                          {tx("Ajouter observation")}
                        </button>
                        <button
                          disabled={!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId)}
                          onClick={() => { setSelected(h); setPanelMode("transfer"); setTransferRoom(h.room || ""); setTransferBed(h.bed || ""); }}
                          className={`rounded-2xl border px-3 py-2 text-sm ${!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId) ? 'cursor-not-allowed opacity-50' : ''}`}
                        >
                          {tx("Transférer")}
                        </button>
                        <button
                          disabled={!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId)}
                          onClick={() => { setSelected(h); setPanelMode("discharge"); setDischargeStageSel(h.dischargeStage || 'prêt'); }}
                          className={`rounded-2xl border px-3 py-2 text-sm ${!currentUser || (currentUser.primaryRole !== 'ADMIN' && currentUser.primaryRole !== 'SUPER_ADMIN' && currentUser.id !== h.nurseInChargeId) ? 'cursor-not-allowed opacity-50' : ''}`}
                        >
                          {tx("Préparer sortie")}
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
              <ClientPagination
                page={hospitalizationPagination.page}
                totalItems={filtered.length}
                totalPages={hospitalizationPagination.totalPages}
                onPageChange={hospitalizationPagination.setPage}
                label={tx("hospitalisations")}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {byRooms.map(([room, list]) => (
                <div key={room} className="rounded-2xl border bg-white p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">{tx("Chambre")} {txn(room)}</div>
                    <div className="text-sm text-slate-500">{list.length} {tx("occupé")}{list.length > 1 ? tx('s') : ''}</div>
                  </div>
                  <div className="mt-3 space-y-2">
                    {list.map((h) => (
                      <div key={h.id} className="flex items-center justify-between rounded-lg border px-3 py-2">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-800">{txn(getInitials(h.patientName))}</div>
                          <div>
                            <div className="font-semibold">{txn(h.patientName)}</div>
                            <div className="text-xs text-slate-500">{h.currentTreatments?.length ? txn(h.currentTreatments.join(' · ')) : '—'}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => { setSelected(h); setPanelMode("dossier"); }} className="rounded-2xl border px-3 py-1 text-sm">{tx("Voir")}</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="rounded-3xl border bg-white p-4">
            {!selected ? (
              <div className="text-slate-500">{tx("Sélectionnez une hospitalisation pour voir le détail.")}</div>
            ) : (
              <div>
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">{tx("Patient")}</p>
                    <h3 className="mt-1 text-xl font-semibold">{txn(selected.patientName)}</h3>
                    <p className="text-sm text-slate-500">{tx("Chambre")} {txn(selected.room)} {tx("· Lit")} {txn(selected.bed) || '—'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">{tx("Nurse")}</p>
                    <p className="font-semibold">{txn(selected.nurseInCharge)}</p>
                  </div>
                </div>

                {!canEditSelected && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 mb-4">
                    {tx("Accès en lecture seule. Vous n'êtes pas l'infirmière en charge de cette hospitalisation.")}
                  </div>
                )}

                <div className="grid gap-4">
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">{tx("Statut clinique")}</p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">{txn(selected.clinicalState)}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">{tx("Service")}</p>
                    <p className="mt-2 font-semibold text-slate-900">{txn(selected.service)}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">{tx("Admis")}</p>
                    <p className="mt-2 font-semibold text-slate-900">{txn(formatDuration(selected.admittedAt))}</p>
                  </div>
                </div>

                <div className="mt-4 rounded-3xl border bg-slate-50 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-slate-500">{tx("Actions")}</p>
                      <p className="mt-1 text-sm text-slate-700">{tx("Modifications réservées au personnel en charge.")}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => setPanelMode("dossier")}
                      className="rounded-2xl border px-3 py-2 text-sm"
                    >
                      {tx("Retour")}
                    </button>
                    <button
                      onClick={() => setPanelMode("historique")}
                      className="rounded-2xl border px-3 py-2 text-sm"
                    >
                      {tx("Historique")}
                    </button>
                    <button
                      onClick={() => setPanelMode("observation")}
                      disabled={!canEditSelected}
                      className={`rounded-2xl border px-3 py-2 text-sm ${!canEditSelected ? 'cursor-not-allowed opacity-50' : ''}`}
                    >
                      {tx("Ajouter observation")}
                    </button>
                    <button
                      onClick={() => {
                        setPanelMode("transfer");
                        setTransferRoom(selected.room || "");
                        setTransferBed(selected.bed || "");
                      }}
                      disabled={!canEditSelected}
                      className={`rounded-2xl border px-3 py-2 text-sm ${!canEditSelected ? 'cursor-not-allowed opacity-50' : ''}`}
                    >
                      {tx("Transférer")}
                    </button>
                    <button
                      onClick={() => {
                        setPanelMode("discharge");
                        setDischargeStageSel(selected.dischargeStage || 'prêt');
                      }}
                      disabled={!canEditSelected}
                      className={`rounded-2xl border px-3 py-2 text-sm ${!canEditSelected ? 'cursor-not-allowed opacity-50' : ''}`}
                    >
                      {tx("Préparer sortie")}
                    </button>
                  </div>
                </div>

                <div className="mt-4 rounded-3xl border bg-white p-4">
                  {panelMode === "dossier" && (
                    <div>
                      <p className="text-xs text-slate-500">{tx("Résumé rapide")}</p>
                      <div className="mt-2 text-sm text-slate-700 whitespace-pre-wrap">{txn(selected.notes) || tx('Aucune observation historique')}</div>
                    </div>
                  )}

                  {panelMode === "historique" && (
                    <div>
                      <p className="text-xs text-slate-500">{tx("Historique rapide")}</p>
                      <div className="mt-2 max-h-40 overflow-auto text-sm text-slate-700 whitespace-pre-wrap">{txn(selected.notes) || tx('Aucune observation historique')}</div>
                      <div className="mt-3 flex gap-2">
                        <button onClick={() => setPanelMode('dossier')} className="rounded-2xl border px-3 py-2">{tx("Retour")}</button>
                      </div>
                    </div>
                  )}

                  {panelMode === "observation" && (
                    <div>
                      <p className="text-xs text-slate-500">{tx("Ajouter observation rapide")}</p>
                      <div className="mt-2 flex gap-2 flex-wrap">
                        {['Patient stable', 'Douleur modérée', 'Risque infection'].map((s) => (
                          <button key={s} onClick={() => setObservationText(s)} className="rounded-full bg-slate-100 px-3 py-1 text-sm">{txn(s)}</button>
                        ))}
                      </div>
                      <textarea value={observationText} onChange={(e) => setObservationText(e.target.value)} rows={4} className="w-full mt-2 rounded-2xl border p-3" />
                      <div className="mt-3 flex gap-2">
                        <button onClick={submitObservation} className="flex-1 rounded-2xl bg-slate-900 text-white px-3 py-2">{tx("Enregistrer")}</button>
                        <button onClick={() => setPanelMode('dossier')} className="flex-1 rounded-2xl border px-3 py-2">{tx("Annuler")}</button>
                      </div>
                    </div>
                  )}

                  {panelMode === "transfer" && (
                    <div>
                      <p className="text-xs text-slate-500">{tx("Transfert de patient")}</p>
                      <div className="mt-2">
                        <label className="text-xs">{tx("Nouvelle chambre")}</label>
                        <input value={transferRoom} onChange={(e) => setTransferRoom(e.target.value)} className="w-full rounded-2xl border px-3 py-2 mt-1" />
                      </div>
                      <div className="mt-2">
                        <label className="text-xs">{tx("Lit")}</label>
                        <input value={transferBed} onChange={(e) => setTransferBed(e.target.value)} className="w-full rounded-2xl border px-3 py-2 mt-1" />
                      </div>
                      <div className="mt-2">
                        <label className="text-xs">{tx("Raison")}</label>
                        <input value={transferReason} onChange={(e) => setTransferReason(e.target.value)} className="w-full rounded-2xl border px-3 py-2 mt-1" />
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button onClick={submitTransfer} className="flex-1 rounded-2xl bg-slate-900 text-white px-3 py-2">{tx("Transférer")}</button>
                        <button onClick={() => setPanelMode('dossier')} className="flex-1 rounded-2xl border px-3 py-2">{tx("Annuler")}</button>
                      </div>
                    </div>
                  )}

                  {panelMode === "discharge" && (
                    <div>
                      <p className="text-xs text-slate-500">{tx("Préparer sortie")}</p>
                      <div className="mt-2">
                        <label className="text-xs">{tx("Étape")}</label>
                        <select value={dischargeStageSel || ''} onChange={(e) => setDischargeStageSel(e.target.value as any)} className="w-full rounded-2xl border px-3 py-2 mt-1">
                          <option value="prêt">{tx("prêt")}</option>
                          <option value="attente medecin">{tx("attente medecin")}</option>
                          <option value="attente paiement">{tx("attente paiement")}</option>
                          <option value="attente ordonnance">{tx("attente ordonnance")}</option>
                        </select>
                      </div>
                      <div className="mt-2">
                        <label className="text-xs">{tx("Note")}</label>
                        <input value={dischargeNote} onChange={(e) => setDischargeNote(e.target.value)} className="w-full rounded-2xl border px-3 py-2 mt-1" />
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button onClick={submitDischarge} className="flex-1 rounded-2xl bg-amber-600 text-white px-3 py-2">{tx("Planifier sortie")}</button>
                        <button onClick={() => setPanelMode('dossier')} className="flex-1 rounded-2xl border px-3 py-2">{tx("Annuler")}</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {dischargeModalOpen && modalDischarge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-slate-500">{tx("Sortie prévue")}</p>
                <h3 className="mt-1 text-lg font-semibold">{txn(modalDischarge.patientName)}</h3>
                <p className="text-sm text-slate-500">{txn(modalDischarge.service)} {tx("· Chambre")} {txn(modalDischarge.room)}</p>
              </div>
              <button onClick={() => setDischargeModalOpen(false)} className="rounded-2xl border px-3 py-2">{tx("Fermer")}</button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-slate-700">
              <div>
                <p className="text-xs text-slate-500">{tx("Étape")}</p>
                <div className="font-semibold">{txn(modalDischarge.dischargeStage) || tx('prêt')}</div>
              </div>
              <div>
                <p className="text-xs text-slate-500">{tx("Notes")}</p>
                <div className="mt-1 whitespace-pre-wrap">{txn(modalDischarge.notes) || '—'}</div>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <button onClick={finalizeDischarge} className="flex-1 rounded-2xl bg-amber-600 text-white px-4 py-2">{tx("Finaliser")}</button>
              <button onClick={() => setDischargeModalOpen(false)} className="flex-1 rounded-2xl border px-4 py-2">{tx("Annuler")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

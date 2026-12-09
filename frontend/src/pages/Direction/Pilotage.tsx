import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, BedDouble, Clock, HeartPulse, RefreshCw, Wallet } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { appLocale, tr, tx, txn } from "../../i18n";

type Occupant = { hospitalizationId: string; patient: { id: string; firstName: string; lastName: string; gender: string | null }; reason: string; admittedAt: string; days: number } | null;
type Board = {
  units: Array<{ id: string; name: string; occupancy: number | null; totals: Record<string, number>; rooms: Array<{ id: string; number: string; name: string | null; floor: string | null; beds: Array<{ id: string; code: string; status: string; occupant: Occupant }> }> }>;
  totals: Record<string, number>; occupancy: number | null; admittedWithoutBed: number;
};
type UnitRow = { serviceUnitId: string; name: string; beds: number; admissions: number; patientDays: number; occupancy: number | null; averageLengthOfStay: number | null; deaths: number; discharges: number; mortality: number | null; turnover: number | null };
type Amount = { label: string; amount: number };
type Indicators = {
  period: { from: string; to: string; days: number };
  hospital: { beds: number; admissions: number; patientDays: number; occupancy: number | null; averageLengthOfStay: number | null; discharges: number; inHospitalDeaths: number; allDeaths: number; mortality: number | null; turnover: number | null; consultations: number };
  perUnit: UnitRow[];
  revenue: { invoiced: number; collected: number; outstanding: number; collectionRate: number | null; byActivity: Amount[]; byService: Amount[]; byMethod: Amount[] };
  definitions: Record<string, string>;
};

const DIRECTION = ["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR", "FINANCE"];
const input = "h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const pct = (value: number | null) => (value == null ? "—" : `${value.toLocaleString(appLocale())} %`);
const num = (value: number | null, unit = "") => (value == null ? "—" : `${value.toLocaleString(appLocale())}${unit}`);
const cdf = (value: number) => `${Math.round(value).toLocaleString(appLocale())} FC`;
const BED_STYLE: Record<string, string> = { FREE: "border-emerald-300 bg-emerald-50 text-emerald-800", OCCUPIED: "border-rose-300 bg-rose-50 text-rose-800", CLEANING: "border-amber-300 bg-amber-50 text-amber-800", RESERVED: "border-blue-300 bg-blue-50 text-blue-800" };
const BED_LABEL: Record<string, string> = { FREE: "Libre", OCCUPIED: "Occupé", CLEANING: "Nettoyage", RESERVED: "Réservé" };
const ACTIVITY: Record<string, string> = { ADMISSION_FEE: "Admissions / consultations", SERVICE: "Actes et prestations", PHARMACY: "Pharmacie", LABORATORY: "Laboratoire", RADIOLOGY: "Imagerie", SURGERY: "Chirurgie", SUBSCRIPTION_MONTHLY: "Abonnements", OTHER: "Autres" };
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };

function Bars({ rows, labels }: { rows: Amount[]; labels?: Record<string, string> }) {
  const max = Math.max(1, ...rows.map((row) => row.amount));
  if (!rows.length) return <p className="text-sm text-slate-500">{tx("Aucune donnée sur la période.")}</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.label} className="text-sm">
          <div className="flex justify-between"><span>{txn(labels?.[row.label]) ?? txn(row.label)}</span><span className="font-semibold">{txn(cdf(row.amount))}</span></div>
          <div className="mt-1 h-2 rounded bg-slate-100 dark:bg-slate-800"><div className="h-2 rounded bg-aulia-teal" style={{ width: `${(row.amount / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

/** Tableau des lits de tout l'hôpital et indicateurs de pilotage de la direction. */
export default function Pilotage() {
  const { currentUser } = useAuth();
  const isDirection = DIRECTION.includes(currentUser?.primaryRole ?? "");
  const [tab, setTab] = useState<"beds" | "indicators">(isDirection ? "indicators" : "beds");
  const [board, setBoard] = useState<Board | null>(null);
  const [data, setData] = useState<Indicators | null>(null);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBoard(await apiFetch<Board>("/indicators/beds"));
      if (isDirection) {
        const end = new Date(to); end.setDate(end.getDate() + 1);
        setData(await apiFetch<Indicators>(`/indicators?from=${encodeURIComponent(new Date(from).toISOString())}&to=${encodeURIComponent(end.toISOString())}`));
      }
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [from, to, isDirection]);
  useEffect(() => { void load(); }, [load]);
  const free = useMemo(() => board?.totals.FREE ?? 0, [board]);

  return (
    <AdminPageShell title={tx("Pilotage de l’hôpital")} subtitle={tx("Lits de tout l’établissement en temps réel, taux d’occupation, durée moyenne de séjour, mortalité hospitalière et recettes par activité et par service.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /> {tx("Actualiser")}</button>}>
      <PageMeta title={tx("Pilotage — lits et indicateurs")} description={tx("Tableau des lits et indicateurs de direction")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      <div className="flex flex-wrap gap-2">
        {isDirection && <button className={tab === "indicators" ? `${ghost} border-aulia-teal text-aulia-teal` : ghost} onClick={() => setTab("indicators")}><Activity size={16} /> {tx("Indicateurs")}</button>}
        <button className={tab === "beds" ? `${ghost} border-aulia-teal text-aulia-teal` : ghost} onClick={() => setTab("beds")}><BedDouble size={16} /> {tx("Tableau des lits")}</button>
      </div>

      {tab === "beds" && board && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard icon={<BedDouble size={18} />} label={tx("Lits")} value={board.totals.beds ?? 0} />
            <StatCard icon={<BedDouble size={18} />} tone="red" label={tx("Occupés")} value={board.totals.OCCUPIED ?? 0} hint={tr("Occupation {0}", pct(board.occupancy))} />
            <StatCard icon={<BedDouble size={18} />} tone="green" label={tx("Libres")} value={free} />
            <StatCard icon={<BedDouble size={18} />} tone="amber" label={tx("Nettoyage / réservés")} value={(board.totals.CLEANING ?? 0) + (board.totals.RESERVED ?? 0)} />
            <StatCard icon={<Clock size={18} />} tone={board.admittedWithoutBed ? "red" : "slate"} label={tx("Admis sans lit")} value={board.admittedWithoutBed} />
          </div>
          {board.units.map((unit) => (
            <Panel key={unit.id} title={tr("{0} — {1}/{2} occupés ({3})", unit.name, unit.totals.OCCUPIED ?? 0, unit.totals.beds, pct(unit.occupancy))}>
              <div className="space-y-3">
                {unit.rooms.map((room) => (
                  <div key={room.id}>
                    <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{tx("Chambre")} {txn(room.number)}{room.name ? ` · ${room.name}` : ""}{room.floor ? tr(" · étage {0}", room.floor) : ""}</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {room.beds.map((bed) => (
                        <div key={bed.id} className={`rounded-lg border p-2 text-sm ${BED_STYLE[bed.status] ?? ""}`}>
                          <div className="flex justify-between font-semibold"><span>{tx("Lit")} {txn(bed.code)}</span><span>{txn(BED_LABEL[bed.status]) ?? txn(bed.status)}</span></div>
                          {bed.occupant && <div className="mt-1">{txn(bed.occupant.patient.lastName)} {txn(bed.occupant.patient.firstName)} {tx("· J")}{txn(bed.occupant.days)}<div className="truncate text-xs opacity-80">{txn(bed.occupant.reason)}</div></div>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          ))}
          {!board.units.length && <p className="text-sm text-slate-500">{tx("Aucune chambre d’hospitalisation configurée.")}</p>}
        </>
      )}

      {tab === "indicators" && isDirection && (
        <>
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label>{tx("Du")} <input className={input} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>{tx("au")} <input className={input} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          {data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard icon={<BedDouble size={18} />} tone="blue" label={tx("Taux d’occupation")} value={pct(data.hospital.occupancy)} hint={tr("{0} journées · {1} lits", num(data.hospital.patientDays), data.hospital.beds)} />
                <StatCard icon={<Clock size={18} />} label={tx("Durée moyenne de séjour")} value={num(data.hospital.averageLengthOfStay, " j")} hint={tr("{0} admissions · rotation {1}", data.hospital.admissions, num(data.hospital.turnover))} />
                <StatCard icon={<HeartPulse size={18} />} tone="red" label={tx("Mortalité hospitalière")} value={pct(data.hospital.mortality)} hint={tr("{0} décès hospitaliers / {1} au total", data.hospital.inHospitalDeaths, data.hospital.allDeaths)} />
                <StatCard icon={<Wallet size={18} />} tone="green" label={tx("Recettes encaissées")} value={cdf(data.revenue.collected)} hint={tr("Facturé {0} · recouvrement {1}", cdf(data.revenue.invoiced), pct(data.revenue.collectionRate))} />
              </div>
              <Panel title={tx("Par service d’hospitalisation")}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-slate-500"><th>{tx("Service")}</th><th>{tx("Lits")}</th><th>{tx("Admissions")}</th><th>{tx("Journées")}</th><th>{tx("Occupation")}</th><th>{tx("DMS")}</th><th>{tx("Sorties")}</th><th>{tx("Décès")}</th><th>{tx("Mortalité")}</th><th>{tx("Rotation")}</th></tr></thead>
                    <tbody>{data.perUnit.map((row) => (
                      <tr key={row.serviceUnitId} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="py-1 font-medium">{txn(row.name)}</td><td>{txn(row.beds)}</td><td>{txn(row.admissions)}</td><td>{txn(num(row.patientDays))}</td><td>{txn(pct(row.occupancy))}</td><td>{txn(num(row.averageLengthOfStay, " j"))}</td><td>{txn(row.discharges)}</td><td>{txn(row.deaths)}</td><td>{txn(pct(row.mortality))}</td><td>{txn(num(row.turnover))}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </Panel>
              <div className="grid gap-4 lg:grid-cols-3">
                <Panel title={tx("Facturé par activité")}><Bars rows={data.revenue.byActivity} labels={ACTIVITY} /></Panel>
                <Panel title={tx("Facturé par prestation")}><Bars rows={data.revenue.byService.slice(0, 12)} /></Panel>
                <Panel title={tx("Encaissé par mode")}><Bars rows={data.revenue.byMethod} /></Panel>
              </div>
              <Panel title={tx("Définitions")}>
                <ul className="list-disc pl-5 text-sm text-slate-600 dark:text-slate-300">{Object.entries(data.definitions).map(([key, value]) => <li key={key}>{txn(value)}</li>)}</ul>
                <p className="mt-2 text-sm">{tx("Reste à recouvrer sur la période :")} <b>{txn(cdf(data.revenue.outstanding))}</b> {tx("· consultations :")} <b>{txn(data.hospital.consultations)}</b></p>
              </Panel>
            </>
          )}
        </>
      )}
    </AdminPageShell>
  );
}

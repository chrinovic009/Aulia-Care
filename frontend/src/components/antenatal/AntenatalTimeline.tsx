import { AlertTriangle, CalendarDays, CheckCircle2, Clock3, Hourglass } from "lucide-react";
import { type AntenatalBilling, type AntenatalCare, formatShortDate, invoiceStatusLabel, VISIT_STATUS } from "../../api/antenatal";

const BILL_TONE: Record<string, string> = { PAID: "bg-emerald-50 text-emerald-700", COVERED: "bg-sky-50 text-sky-700", CANCELLED: "bg-slate-100 text-slate-500" };

/** Invoice of a CPN (or of the pregnancy package): amount and where it stands at the cashier. */
function BillChip({ bill, prefix = "" }: { bill?: AntenatalBilling; prefix?: string }) {
  if (!bill) return null;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${BILL_TONE[bill.status] ?? "bg-amber-50 text-amber-800"}`}>{prefix}{new Intl.NumberFormat("fr-FR").format(bill.amount)} CDF · {invoiceStatusLabel(bill.status)}</span>;
}

const weeksBetween = (from: string, to: string) => Math.floor((new Date(to).getTime() - new Date(from).getTime()) / (7 * 86_400_000));

/** The pregnancy at a glance: term, expected date and the CPN calendar. */
export default function AntenatalTimeline({ care }: { care: AntenatalCare }) {
  const progress = Math.min(100, Math.round((care.weeks / 40) * 100));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-rose-50 p-3.5 text-rose-900 dark:bg-rose-500/10 dark:text-rose-100">
          <p className="text-xs font-medium opacity-70">Terme</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{care.weeks}<span className="ml-1 text-sm font-medium opacity-70">SA</span></p>
        </div>
        <div className="rounded-2xl bg-slate-50 p-3.5 text-slate-800 dark:bg-slate-800/60 dark:text-slate-100">
          <p className="text-xs font-medium opacity-70">Accouchement prévu</p>
          <p className="mt-1 text-base font-semibold">{formatShortDate(care.expectedDeliveryDate)}</p>
        </div>
        <div className="rounded-2xl bg-slate-50 p-3.5 text-slate-800 dark:bg-slate-800/60 dark:text-slate-100">
          <p className="text-xs font-medium opacity-70">Gestité · parité</p>
          <p className="mt-1 text-base font-semibold">G{care.gravida ?? "?"} · P{care.parity ?? "?"}</p>
        </div>
      </div>

      {care.packageBilling && <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">Forfait CPN de la grossesse <BillChip bill={care.packageBilling} /></p>}

      <div>
        <div className="flex items-center justify-between text-xs text-slate-500"><span>Début</span><span>40 SA</span></div>
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-gradient-to-r from-rose-400 to-rose-600 transition-all duration-700" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <ol className="relative space-y-3 border-l-2 border-slate-100 pl-5 dark:border-slate-800">
        {care.visits.map((visit) => {
          const status = VISIT_STATUS[visit.status];
          const Icon = visit.status === "DONE" ? CheckCircle2 : visit.status === "WAITING" ? Hourglass : visit.status === "MISSED" ? AlertTriangle : CalendarDays;
          const from = weeksBetween(care.lastMenstrualPeriod, visit.windowStart);
          const to = weeksBetween(care.lastMenstrualPeriod, visit.windowEnd);
          return (
            <li key={visit.id} className="relative">
              <span className={`absolute -left-[31px] top-1 flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white dark:ring-slate-900 ${visit.status === "DONE" ? "bg-emerald-500 text-white" : visit.status === "WAITING" ? "bg-amber-500 text-white" : visit.status === "MISSED" ? "bg-rose-500 text-white" : "bg-slate-200 text-slate-500 dark:bg-slate-700"}`}>
                <Icon size={11} />
              </span>
              <div className="rounded-2xl border border-slate-100 p-3.5 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900 dark:text-white">CPN {visit.number}{visit.slot ? <span className="ml-1.5 text-sm font-normal text-slate-500">· {visit.slot.label}</span> : <span className="ml-1.5 text-sm font-normal text-slate-500">· visite supplémentaire</span>}</p>
                  <span className="flex flex-wrap items-center gap-1.5"><BillChip bill={visit.billing} /><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${status.tone}`}>{status.label}</span></span>
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Clock3 size={12} />
                  {visit.status === "DONE" ? `Réalisée le ${formatShortDate(visit.completedAt)}${visit.gestationalWeeks !== null ? ` à ${visit.gestationalWeeks} SA` : ""}${visit.nurse ? ` par ${visit.nurse}` : ""}`
                    : from === to ? `À ${from} SA` : `Entre ${from} et ${to} SA · du ${formatShortDate(visit.windowStart)} au ${formatShortDate(visit.windowEnd)}`}
                </p>
                {visit.dangerSigns.length > 0 && (
                  <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-rose-700 dark:text-rose-300">Signes de danger :</span>
                    {visit.dangerSigns.map((sign) => <span key={sign} className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200">{sign}</span>)}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

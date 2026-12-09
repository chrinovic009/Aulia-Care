import { AlertTriangle, ArrowLeftRight, BedDouble, CalendarClock, ClipboardList } from "lucide-react";
import type { ActiveService, NurseWorkspace, NursingFamily, NursingServiceDefinition } from "../../../api/nursing";
import { FAMILY_THEME, formatDay, iconFor } from "./nursingTheme";
import { tx, txn } from "../../../i18n";

const ORIGIN_LABEL: Record<ActiveService["origin"], string> = {
  PRIMARY: "Service principal",
  REINFORCEMENT: "Renfort",
  SUPERVISED: "Service dirigé",
};

/** The page header: the service in its family colours, with today's figures. */
export default function ServiceBanner({
  service,
  family,
  active,
  services,
  catalogueServices,
  workspace,
  onSwitch,
}: {
  service: NursingServiceDefinition;
  family?: NursingFamily;
  active: ActiveService;
  services: ActiveService[];
  catalogueServices: NursingServiceDefinition[];
  workspace: NurseWorkspace;
  onSwitch: (code: ActiveService["code"]) => void;
}) {
  const theme = FAMILY_THEME[service.family];
  const Icon = iconFor(service.icon);
  const serviceToday = workspace.stats.byService.find((row) => row.service === service.code)?.count ?? 0;
  const stats = [
    { label: "Gestes du service aujourd’hui", value: serviceToday, icon: ClipboardList },
    { label: "Mes gestes aujourd’hui", value: workspace.stats.myActsToday, icon: CalendarClock },
    { label: "Alertes du jour", value: workspace.stats.alertsToday, icon: AlertTriangle, alert: workspace.stats.alertsToday > 0 },
    { label: "Patients hospitalisés", value: workspace.stats.hospitalized, icon: BedDouble },
  ];

  return (
    <section className={`relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br ${theme.banner} p-5 text-white shadow-xl shadow-slate-900/10 sm:p-8`}>
      {/* Heartbeat line and soft light: the Aulia signature, drawn once. */}
      <svg aria-hidden="true" viewBox="0 0 600 120" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-28 w-full opacity-25">
        <path d="M0 80h170l18-34 22 62 20-90 18 62h120l14-22 16 34 14-12h188" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="aulia-banner-ecg" />
      </svg>
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 -z-10 h-56 w-56 rounded-full bg-white/5 blur-3xl" />

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4 sm:gap-5">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur sm:h-16 sm:w-16">
            <Icon size={30} strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">{txn(family?.label) ?? tx("Service infirmier")}</p>
            <h1 className="mt-1 text-2xl font-semibold leading-tight sm:text-3xl">{txn(service.label)}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/80">{txn(service.description)}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
              <span className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/20">{txn(ORIGIN_LABEL[active.origin])}</span>
              {active.origin === "REINFORCEMENT" && active.until && (
                <span className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/20">{tx("jusqu’au")} {txn(formatDay(active.until))}</span>
              )}
            </div>
          </div>
        </div>

        {services.length > 1 && (
          <div className="flex shrink-0 flex-col gap-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-white/70"><ArrowLeftRight size={13} /> {tx("Mes services")}</p>
            <div className="flex flex-wrap gap-2">
              {services.map((item) => {
                const definition = catalogueServices.find((entry) => entry.code === item.code);
                const ItemIcon = iconFor(definition?.icon);
                const current = item.code === service.code;
                return (
                  <button key={item.code} type="button" onClick={() => onSwitch(item.code)} aria-pressed={current}
                    className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition ${current ? "bg-white text-slate-900 shadow-sm" : "bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20"}`}>
                    <ItemIcon size={15} />{txn(definition?.label) ?? txn(item.code)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <dl className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className={`rounded-2xl px-4 py-3 ring-1 backdrop-blur ${stat.alert ? "bg-white text-rose-700 ring-white" : "bg-white/10 ring-white/15"}`}>
            <dt className={`flex items-center gap-1.5 text-xs ${stat.alert ? "text-rose-600" : "text-white/70"}`}><stat.icon size={13} />{txn(stat.label)}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{txn(stat.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import WatchPanel from "./WatchPanel";
import { WATCHABLE_ACTS } from "../../../api/careRounds";
import { Link, useSearchParams } from "react-router-dom";
import { Award, LayoutGrid, Stethoscope, UserRoundSearch, Users } from "lucide-react";
import PageMeta from "../../../components/common/PageMeta";
import {
  fetchNurseWorkspace,
  fetchNursingActs,
  fetchNursingCatalogue,
  type NurseWorkspace as Workspace,
  type NursingActView,
  type NursingCatalogue,
  type NursingPatient,
  type NursingServiceCode,
} from "../../../api/nursing";
import ActForm from "./ActForm";
import ActHistory from "./ActHistory";
import AntenatalTab from "./AntenatalTab";
import ServiceBanner from "./ServiceBanner";
import { FAMILY_THEME, iconFor } from "./nursingTheme";
import { CompetenciesTab, OverviewTab, PatientsTab, TeamTab } from "./WorkspaceTabs";
import { tr, tx, txn } from "../../../i18n";

type Tab = { key: string; label: string; icon: ReturnType<typeof iconFor> };

/**
 * The nurse's space: one NURSE role, the service of assignment decides what is
 * shown. A banner in the service colours, then tabs: overview, patients, one
 * tab per gesture proper to the service, competencies (and the team for the
 * management posts).
 */
export default function NurseWorkspace() {
  const [params, setParams] = useSearchParams();
  const [catalogue, setCatalogue] = useState<NursingCatalogue | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<NursingActView[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [presetPatient, setPresetPatient] = useState<NursingPatient | null>(null);
  const [lastPatient, setLastPatient] = useState<{ id: string; name: string | null } | null>(null);
  const pick = useCallback((patient: { id: string; name: string | null }) => {
    setPresetPatient({ id: patient.id, name: patient.name, gender: null, age: null, workflowStatus: "", hospitalized: false, hospitalizationId: null, bed: null, admittedAt: null, reason: null } as NursingPatient);
    setLastPatient(patient);
  }, []);

  // A round opened from the rounds page arrives with its patient already chosen.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("aulia:nurse-preset-patient");
      if (raw) { sessionStorage.removeItem("aulia:nurse-preset-patient"); pick(JSON.parse(raw) as { id: string; name: string | null }); }
    } catch { /* storage unavailable */ }
  }, [pick]);

  const loadWorkspace = useCallback(() => fetchNurseWorkspace().then(setWorkspace), []);

  useEffect(() => {
    Promise.all([fetchNursingCatalogue(), fetchNurseWorkspace()])
      .then(([nextCatalogue, nextWorkspace]) => { setCatalogue(nextCatalogue); setWorkspace(nextWorkspace); })
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Impossible de charger votre espace."));
  }, []);

  const activeCode = useMemo(() => {
    const wanted = params.get("service");
    const services = workspace?.services ?? [];
    return (services.find((item) => item.code === wanted) ?? services[0])?.code ?? null;
  }, [params, workspace]);

  const service = catalogue?.services.find((item) => item.code === activeCode) ?? null;
  const active = workspace?.services.find((item) => item.code === activeCode) ?? null;
  const theme = FAMILY_THEME[service?.family ?? "HOSPITALIZATION"];
  const isManagement = service?.family === "MANAGEMENT";
  const ledService = workspace?.assignment?.supervisedService ?? null;

  const tabs: Tab[] = useMemo(() => {
    if (!service) return [];
    const list: Tab[] = [{ key: "apercu", label: "Aperçu", icon: LayoutGrid }];
    if (service.acts.some((act) => act.subject === "patient")) list.push({ key: "patients", label: "Patients", icon: UserRoundSearch });
    for (const act of service.acts) list.push({ key: act.code, label: act.label, icon: iconFor(act.icon) });
    list.push({ key: "competences", label: "Compétences", icon: Award });
    if (isManagement) list.push({ key: "equipe", label: "Équipe", icon: Users });
    return list;
  }, [service, isManagement]);

  const tab = tabs.find((item) => item.key === params.get("onglet"))?.key ?? "apercu";
  const act = service?.acts.find((item) => item.code === tab) ?? null;

  const go = (next: { service?: NursingServiceCode; onglet?: string }) => {
    const query = new URLSearchParams(params);
    if (next.service) query.set("service", next.service);
    if (next.onglet) query.set("onglet", next.onglet); else if (next.service) query.delete("onglet");
    setParams(query, { replace: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (!service || !act || act.flow === "antenatal") return;
    let alive = true;
    setHistoryLoading(true);
    fetchNursingActs({ service: service.code, actCode: act.code, limit: 20 })
      .then((rows) => { if (alive) setHistory(rows); })
      .catch(() => { if (alive) setHistory([]); })
      .finally(() => { if (alive) setHistoryLoading(false); });
    return () => { alive = false; };
  }, [service, act]);

  if (error) {
    return <div className="mx-auto max-w-xl rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">{txn(error)}</div>;
  }

  if (!catalogue || !workspace) {
    return (
      <div className="space-y-6">
        <div className="h-64 animate-pulse rounded-[2rem] bg-slate-200/70 dark:bg-slate-800" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/70" />
        <div className="grid gap-6 lg:grid-cols-2"><div className="h-72 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800/70" /><div className="h-72 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800/70" /></div>
      </div>
    );
  }

  if (!service || !active) {
    return (
      <>
        <PageMeta title={tx("Mon service | Aulia Care")} description={tx("Espace infirmier")} />
        <section className="relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#0a1d3a] via-[#0b4f5c] to-[#0d9488] p-8 text-white shadow-xl sm:p-12">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><Stethoscope size={30} strokeWidth={1.75} /></span>
          <h1 className="mt-6 text-2xl font-semibold sm:text-3xl">{tx("Votre service n’est pas encore attribué")}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-white/80">
            {tx("L’administration choisit le service de chaque infirmier (urgences, pédiatrie, dialyse…). Dès que le vôtre est fixé, vous retrouvez ici ses gestes et ses compétences. En attendant, la prise des constantes reste disponible.")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/nurse/patients" className="inline-flex min-h-11 items-center rounded-xl bg-white px-5 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-teal-50">{tx("Prendre les constantes")}</Link>
            <Link to="/nurse/hospitalized" className="inline-flex min-h-11 items-center rounded-xl bg-white/10 px-5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/20">{tx("Hospitalisations")}</Link>
          </div>
        </section>
      </>
    );
  }

  const family = catalogue.families.find((item) => item.code === service.family);

  return (
    <div className="space-y-6">
      <PageMeta title={tr("{0} | Aulia Care", service.label)} description={tr("Espace infirmier — {0}", service.label)} />
      <ServiceBanner service={service} family={family} active={active} services={workspace.services} catalogueServices={catalogue.services} workspace={workspace}
        onSwitch={(code) => go({ service: code })} />

      <nav aria-label={tx("Onglets du service")} className="sticky top-[4.5rem] z-20 -mx-1 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="inline-flex min-w-full gap-1 rounded-2xl border border-slate-200/80 bg-white/90 p-1.5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/90" role="tablist">
          {tabs.map((item) => {
            const current = item.key === tab;
            return (
              <button key={item.key} type="button" role="tab" aria-selected={current} onClick={() => go({ onglet: item.key })}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition ${current
                  ? `${theme.solid} shadow-sm`
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"}`}>
                <item.icon size={16} />{txn(item.label)}
              </button>
            );
          })}
        </div>
      </nav>

      <div key={`${service.code}-${tab}`} className="aulia-tab-enter">
        {tab === "apercu" && <OverviewTab service={service} theme={theme} workspace={workspace} catalogue={catalogue} onOpenAct={(code) => go({ onglet: code })} />}
        {tab === "patients" && (
          <PatientsTab service={service} theme={theme} onChoose={(patient, code) => { setPresetPatient(patient); go({ onglet: code }); }} />
        )}
        {act?.flow === "antenatal" && <AntenatalTab act={act} theme={theme} />}
        {act && act.flow !== "antenatal" && act.code in WATCHABLE_ACTS && (
          <div className="mb-6"><WatchPanel service={service.code} act={act} theme={theme} patient={lastPatient} onPick={pick} /></div>
        )}
        {act && act.flow !== "antenatal" && (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <ActForm service={service.code} act={act} theme={theme} presetPatient={presetPatient} staffService={service.code === "HEAD_NURSE" ? ledService : null}
              onSaved={(saved) => { setHistory((current) => [saved, ...current].slice(0, 20)); if (saved.patient) setLastPatient(saved.patient); void loadWorkspace(); }} />
            <ActHistory entries={history} act={act} loading={historyLoading} title={tr("Historique — {0}", act.label)} />
          </div>
        )}
        {tab === "competences" && <CompetenciesTab service={service} theme={theme} />}
        {tab === "equipe" && <TeamTab catalogue={catalogue} theme={theme} ledService={ledService} director={service.code === "NURSING_DIRECTOR"} />}
      </div>

    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BedDouble, CheckCircle2, Hourglass, Loader2, Search, Sparkles, Users } from "lucide-react";
import {
  fetchNursingActs,
  fetchNursingPatients,
  fetchNursingTeam,
  type NurseWorkspace,
  type NursingActView,
  type NursingCatalogue,
  type NursingPatient,
  type NursingServiceCode,
  type NursingServiceDefinition,
  type TeamMember,
} from "../../../api/nursing";
import ActHistory from "./ActHistory";
import { actResolver, type FamilyTheme, FAMILY_THEME, iconFor, initials } from "./nursingTheme";
import { tr, tx, txn } from "../../../i18n";

const card = "rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900";

/* ----- Aperçu ------------------------------------------------------------- */
export function OverviewTab({ service, theme, workspace, catalogue, onOpenAct }: {
  service: NursingServiceDefinition;
  theme: FamilyTheme;
  workspace: NurseWorkspace;
  catalogue: NursingCatalogue;
  onOpenAct: (code: string) => void;
}) {
  const recent = workspace.recent.filter((entry) => entry.service === service.code);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section className={card}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Les gestes de votre service")}</h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Choisissez un geste pour l’enregistrer et retrouver son historique.")}</p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {service.acts.map((act) => {
              const Icon = iconFor(act.icon);
              return (
                <button key={act.code} type="button" onClick={() => onOpenAct(act.code)}
                  className="group flex items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 text-left transition hover:-translate-y-0.5 hover:border-slate-300 hover:bg-white hover:shadow-md dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-950">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${theme.soft}`}><Icon size={20} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-white">
                      {txn(act.label)}
                      <ArrowRight size={15} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
                    </span>
                    <span className="mt-0.5 block text-sm leading-5 text-slate-500 dark:text-slate-400">{txn(act.description)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <ActHistory entries={recent} resolveAct={actResolver(catalogue)} showAct title={tx("Dernières activités du service")} empty="Aucun geste enregistré dans ce service pour l’instant." />
      </div>

      <div className="space-y-6">
        <section className={card}>
          <h2 className="font-semibold text-slate-900 dark:text-white">{tx("Aujourd’hui")}</h2>
          <ul className="mt-4 space-y-3">
            <li className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"><Hourglass size={18} /></span>
              <span className="flex-1 text-sm text-slate-600 dark:text-slate-300">{tx("Patients en attente de l’infirmier")}</span>
              <span className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{txn(workspace.stats.waitingForNurse)}</span>
            </li>
            <li className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"><BedDouble size={18} /></span>
              <span className="flex-1 text-sm text-slate-600 dark:text-slate-300">{tx("Patients hospitalisés")}</span>
              <span className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{txn(workspace.stats.hospitalized)}</span>
            </li>
          </ul>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <Link to="/nurse/patients" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{tx("Prendre les constantes")}</Link>
            <Link to="/nurse/hospitalized" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{tx("Hospitalisations")}</Link>
          </div>
        </section>

        <section className={card}>
          <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Sparkles size={16} className={theme.accent} /> {tx("Compétences du service")}</h2>
          <ul className="mt-4 space-y-2.5">
            {service.competencies.map((competency) => (
              <li key={competency} className="flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-300">
                <CheckCircle2 size={16} className={`mt-0.5 shrink-0 ${theme.accent}`} />{txn(competency)}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/* ----- Patients ----------------------------------------------------------- */
export function PatientsTab({ service, theme, onChoose }: {
  service: NursingServiceDefinition;
  theme: FamilyTheme;
  onChoose: (patient: NursingPatient, actCode: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [patients, setPatients] = useState<NursingPatient[]>([]);
  const [loading, setLoading] = useState(true);
  const patientActs = service.acts.filter((act) => act.subject === "patient" && !act.flow);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      fetchNursingPatients(search)
        .then((rows) => { if (alive) setPatients(rows); })
        .catch(() => { if (alive) setPatients([]); })
        .finally(() => { if (alive) setLoading(false); });
    }, search ? 300 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [search]);

  return (
    <section className={card}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Patients")}</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Patients hospitalisés et en attente de l’infirmier. Cherchez un nom pour trouver les autres.")}</p>
        </div>
        <label className="relative block sm:w-80">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tx("Rechercher un patient…")}
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/60 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
        </label>
      </div>

      {loading ? (
        <div className="mt-6 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-36 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}</div>
      ) : patients.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {search ? tx("Aucun patient ne correspond à cette recherche.") : tx("Aucun patient hospitalisé ni en attente pour le moment.")}
        </p>
      ) : (
        <ul className="mt-6 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {patients.map((patient) => (
            <li key={patient.id} className="flex flex-col rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700">{txn(initials(patient.name))}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900 dark:text-white">{txn(patient.name)}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{txn([patient.age !== null ? `${patient.age} ans` : null, patient.gender].filter(Boolean).join(" · ")) || "—"}</p>
                </div>
                {patient.hospitalized ? (
                  <span className="shrink-0 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-800 dark:bg-sky-500/15 dark:text-sky-200">{patient.bed ? tr("Lit {0}", patient.bed) : tx("Hospitalisé")}</span>
                ) : patient.workflowStatus === "EN_ATTENTE_INFIRMERIE" ? (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">{tx("En attente")}</span>
                ) : null}
              </div>
              {patient.reason && <p className="mt-3 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{txn(patient.reason)}</p>}
              {patientActs.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                  {patientActs.map((act) => {
                    const Icon = iconFor(act.icon);
                    return (
                      <button key={act.code} type="button" onClick={() => onChoose(patient, act.code)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 transition hover:shadow-sm ${theme.soft}`}>
                        <Icon size={13} />{txn(act.label)}
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ----- Compétences -------------------------------------------------------- */
export function CompetenciesTab({ service, theme }: { service: NursingServiceDefinition; theme: FamilyTheme }) {
  const [mine, setMine] = useState<NursingActView[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchNursingActs({ service: service.code, limit: 100 })
      .then((rows) => { if (alive) setMine(rows.filter((row) => row.mine)); })
      .catch(() => { if (alive) setMine([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [service.code]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className={card}>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Compétences attendues")}</h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Ce qu’un infirmier de ce service doit maîtriser.")}</p>
        <ol className="mt-5 space-y-3">
          {service.competencies.map((competency, index) => (
            <li key={competency} className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1 ${theme.soft}`}>{txn(index + 1)}</span>
              <span className="pt-0.5 text-sm text-slate-700 dark:text-slate-200">{txn(competency)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section className={card}>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Ma pratique")}</h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Les gestes que vous avez enregistrés récemment dans ce service.")}</p>
        {loading ? <p className="mt-6 flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Chargement…")}</p> : (
          <ul className="mt-5 space-y-3">
            {service.acts.map((act) => {
              const count = mine.filter((row) => row.actCode === act.code).length;
              const max = Math.max(1, ...service.acts.map((item) => mine.filter((row) => row.actCode === item.code).length));
              const Icon = iconFor(act.icon);
              return (
                <li key={act.code}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200"><Icon size={15} className={theme.accent} />{txn(act.label)}</span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{txn(count)}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className={`h-full rounded-full ${FAMILY_THEME[service.family].dot} transition-all duration-700`} style={{ width: `${(count / max) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ----- Équipe (encadrement) ------------------------------------------------ */
export function TeamTab({ catalogue, theme, ledService, director }: {
  catalogue: NursingCatalogue;
  theme: FamilyTheme;
  ledService: NursingServiceCode | null;
  director: boolean;
}) {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetchNursingTeam().then(setTeam).catch(() => setTeam([])).finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => {
    const members = director ? team : team.filter((member) => member.services.some((item) => item.code === ledService));
    const byService = new Map<string, TeamMember[]>();
    for (const member of members) {
      const key = member.assignment?.primaryService ?? "NONE";
      byService.set(key, [...(byService.get(key) ?? []), member]);
    }
    return [...byService.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [team, director, ledService]);

  const label = (code: string) => catalogue.services.find((service) => service.code === code)?.label ?? "Sans service";

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><Users size={18} className={theme.accent} /> {director ? tx("Les infirmiers de l’établissement") : tr("L’équipe — {0}", ledService ? label(ledService) : "service non défini")}</h2>
      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{director ? tx("Répartition par service d’affectation.") : tx("Infirmiers affectés ou en renfort dans le service que vous dirigez.")}</p>
      {loading ? <p className="mt-6 flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Chargement…")}</p>
        : groups.length === 0 ? <p className="mt-6 rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">{tx("Aucun infirmier pour le moment.")}</p>
        : (
          <div className="mt-6 space-y-6">
            {groups.map(([code, members]) => {
              const definition = catalogue.services.find((service) => service.code === code);
              const Icon = iconFor(definition?.icon);
              const tone = definition ? FAMILY_THEME[definition.family] : theme;
              return (
                <div key={code}>
                  <p className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ring-1 ${tone.soft}`}><Icon size={14} /></span>
                    {txn(label(code))} <span className="font-normal text-slate-400">· {members.length}</span>
                  </p>
                  <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                    {members.map((member) => (
                      <li key={member.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-800">
                        {member.photo ? <img src={member.photo} alt="" className="h-10 w-10 rounded-full object-cover" />
                          : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-200">{txn(initials(member.name))}</span>}
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{txn(member.name)}</span>
                          <span className="block text-xs text-slate-500">{txn(member.services.filter((item) => item.origin === "REINFORCEMENT").map((item) => `Renfort ${label(item.code)}`).join(", ")) || tx("Service principal")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
    </section>
  );
}

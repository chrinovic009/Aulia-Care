import { lazy, Suspense } from "react";
import { useParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import PageMeta from "../../../components/common/PageMeta";
import { tx } from "../../../i18n";

/** The 14 tabs of the owner console, in the order of the specification. */
const CONSOLE_TABS = [
  { slug: "vue-generale", label: "Vue générale", load: () => import("./VueGenerale") },
  { slug: "etablissements", label: "Établissements", load: () => import("./Etablissements") },
  { slug: "groupes", label: "Groupes hospitaliers", load: () => import("./Groupes") },
  { slug: "utilisateurs", label: "Utilisateurs et administrateurs", load: () => import("./Utilisateurs") },
  { slug: "abonnements", label: "Abonnements et licences", load: () => import("./Abonnements") },
  { slug: "facturation", label: "Facturation et paiements", load: () => import("./Facturation") },
  { slug: "infrastructure", label: "Infrastructure et déploiements", load: () => import("./Infrastructure") },
  { slug: "modules", label: "Modules et fonctionnalités", load: () => import("./Modules") },
  { slug: "versions", label: "Versions et mises à jour", load: () => import("./Versions") },
  { slug: "securite", label: "Sécurité et conformité", load: () => import("./Securite") },
  { slug: "support", label: "Support et assistance", load: () => import("./Support") },
  { slug: "journal", label: "Journal d’audit", load: () => import("./Journal") },
  { slug: "anima", label: "ANIMA", load: () => import("./Anima") },
  { slug: "profil", label: "Profil", load: () => import("./Profil") },
] as const;

const PAGES = Object.fromEntries(CONSOLE_TABS.map((tab) => [tab.slug, lazy(tab.load)]));

/** Console du propriétaire du logiciel (compte DEV). La navigation entre les 14 onglets se fait uniquement par le menu latéral. */
export default function ConsoleDev() {
  const { tab } = useParams();
  const current = CONSOLE_TABS.find((item) => item.slug === tab) ?? CONSOLE_TABS[0];
  const Page = PAGES[current.slug];
  return (
    <>
      <PageMeta title={`Aulia Care — ${tx(current.label)}`} description={tx("Console plateforme Aulia Care")} />
      <div className="mb-6">
        <h2 className="text-xl font-semibold text-gray-800 dark:text-white/90">{tx(current.label)}</h2>
      </div>
      <Suspense fallback={<p className="flex items-center gap-2 text-sm text-gray-500"><LoaderCircle className="h-4 w-4 animate-spin" />{tx("Chargement…")}</p>}>
        <Page />
      </Suspense>
    </>
  );
}

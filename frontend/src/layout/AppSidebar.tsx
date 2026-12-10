import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

// Assume these icons are imported from an icon library
import {
  BoxCubeIcon,
  CalenderIcon,
  ChevronDownIcon,
  GridIcon,
  HorizontaLDots,
  UserCircleIcon,
  TaskIcon,
  TimeIcon,
  DocsIcon,
  ChatIcon,
  FolderIcon,
  DollarLineIcon,
  LockIcon,
  PlusIcon,
  PieChartIcon,
} from "../icons";
import { useSidebar } from "../context/SidebarContext";
import { useAuth, hasRole, getHomePath } from "../context/AuthContext";
import { type AuliaLayer, usePlatformLayers } from "../context/PlatformLayersContext";
import { useClinicModules } from "../context/ClinicModulesContext";
import { apiFetch } from "../config/api";
import SidebarWidget from "./SidebarWidget";
import { NavGlyph, isAlertTab } from "./NavGlyph";
import { useNavBadges } from "./useNavBadges";
import { Modal } from "../components/ui/modal";
import { tr, tx, txn } from "../i18n";

type NavItem = {
  name: string;
  icon: React.ReactNode;
  path?: string;
  subItems?: { name: string; path: string; pro?: boolean; new?: boolean }[];
  layers?: AuliaLayer[];
  platformOnly?: boolean;
};

const navItems: NavItem[] = [
  {
    icon: <GridIcon />,
    name: "Dashboard principal",
    path: "/",
  },
  {
    icon: <UserCircleIcon />,
    name: "Mon dossier médical",
    path: "/dossier-medical",
  },
  {
    icon: <TaskIcon />,
    name: "Mes traitements",
    path: "/traitements",
  },
  {
    icon: <TimeIcon />,
    name: "Ma montre connectée",
    path: "/montre-connectee",
    layers: ["CONNECTED"],
  },
  {
    icon: <UserCircleIcon />,
    name: "Mes enfants",
    path: "/enfants",
    layers: ["CONNECTED"],
  },
  {
    icon: <CalenderIcon />,
    name: "Rendez-vous",
    path: "/rendez-vous",
  },
  {
    icon: <DocsIcon />,
    name: "Examens & résultats",
    path: "/examens-resultats",
  },
  {
    icon: <BoxCubeIcon />,
    name: "Hospitalisation",
    path: "/hospitalisation",
  },
  {
    icon: <TimeIcon />,
    name: "Suivi quotidien",
    path: "/suivi-quotidien",
    layers: ["CONNECTED"],
  },
  {
    icon: <ChatIcon />,
    name: "Messages",
    path: "/messages",
  },
  {
    icon: <FolderIcon />,
    name: "Historique médical",
    path: "/historique-medical",
  },
  {
    icon: <DollarLineIcon />,
    name: "Paiements",
    path: "/paiements",
  },
  {
    icon: <LockIcon />,
    name: "Profil & sécurité",
    path: "/profile",
  },
];

const receptionNavItems: NavItem[] = [
  {
    icon: <GridIcon />,
    name: "Dashboard réception",
    path: "/reception",
  },
  {
    icon: <UserCircleIcon />,
    name: "Patients",
    path: "/reception/patients",
  },
  {
    icon: <PlusIcon />,
    name: "Nouvelle admission",
    path: "/reception/admission",
  },
  {
    icon: <PlusIcon />,
    name: "Consultations prénatales",
    path: "/reception/cpn",
  },
  {
    icon: <CalenderIcon />,
    name: "Rendez-vous",
    path: "/reception/rendez-vous",
  },
  {
    icon: <DocsIcon />,
    name: "Abonnements",
    path: "/reception/abonnements",
  },
  {
    icon: <BoxCubeIcon />,
    name: "Montres connectées",
    path: "/reception/montres",
    layers: ["CONNECTED"],
  },
  {
    icon: <BoxCubeIcon />,
    name: "Hospitalisations",
    path: "/reception/hospitalisations",
  },
  {
    icon: <ChatIcon />,
    name: "Messages internes",
    path: "/reception/messages",
  },
  {
    icon: <FolderIcon />,
    name: "Historique admissions",
    path: "/reception/historique",
  },
  {
    icon: <LockIcon />,
    name: "Compte réception",
    path: "/reception/profile",
  },
];

const nurseNavItems: NavItem[] = [
  {
    icon: <GridIcon />,
    name: "Mon service",
    path: "/nurse",
  },
  { icon: <TaskIcon />, name: "Mes unités de soins", path: "/unites" },
  {
    icon: <UserCircleIcon />,
    name: "Patients assignés",
    path: "/nurse/patients",
  },
  {
    icon: <CalenderIcon />,
    name: "Tournées & horaires",
    path: "/nurse/rounds",
  },
  {
    icon: <ChatIcon />,
    name: "Communication médecin",
    path: "/nurse/messages",
  },
  {
    icon: <BoxCubeIcon />,
    name: "Hospitalisations suivies",
    path: "/nurse/hospitalized",
  },
  {
    icon: <LockIcon />,
    name: "Profil infirmier",
    path: "/nurse/profile",
  },
];

const doctorNavItems: NavItem[] = [
  {
    icon: <GridIcon />,
    name: "Dashboard médical",
    path: "/doctor",
  },
  { icon: <TaskIcon />, name: "Mes unités de soins", path: "/unites" },
  {
    icon: <UserCircleIcon />,
    name: "Patients",
    path: "/doctor/patients",
  },
  {
    icon: <TaskIcon />,
    name: "Consultations",
    path: "/doctor/consultations",
  },
  {
    icon: <DocsIcon />,
    name: "Brouillons",
    path: "/doctor/drafts",
  },
  {
    icon: <DocsIcon />,
    name: "Prescriptions",
    path: "/doctor/prescriptions",
  },
  {
    icon: <PlusIcon />,
    name: "Examens demandés",
    path: "/doctor/exams",
  },
  {
    icon: <BoxCubeIcon />,
    name: "Hospitalisations",
    path: "/doctor/hospitalizations",
  },
  {
    icon: <CalenderIcon />,
    name: "Mes rendez-vous",
    path: "/doctor/appointments",
  },
  {
    icon: <LockIcon />,
    name: "Bloc opératoire",
    path: "/doctor/surgery",
  },
  {
    icon: <ChatIcon />,
    name: "Messages médicaux",
    path: "/doctor/messages",
  },
  {
    icon: <LockIcon />,
    name: "Profil médecin",
    path: "/doctor/profile",
  },
];

const cashierNavItems: NavItem[] = [
  {
    icon: <DollarLineIcon />,
    name: "Dashboard caisse",
    path: "/caissier",
  },
  {
    icon: <DollarLineIcon />,
    name: "Facturation",
    path: "/caissier/facturation",
  },
  { icon: <DollarLineIcon />, name: "Ma caisse", path: "/caissier/caisse" },
   {
    icon: <ChatIcon />,
    name: "Messages caisse",
    path: "/caissier/messages",
  },
  {
    icon: <FolderIcon />,
    name: "Historique paiements",
    path: "/caissier/historique",
  },
  {
    icon: <LockIcon />,
    name: "Profil caissier",
    path: "/caissier/profile",
  },
];

const financeNavItems: NavItem[] = [
  { icon: <DollarLineIcon />, name: "Tableau de bord", path: "/finance" },
  { icon: <FolderIcon />, name: "Trésorerie & opérations", path: "/finance/tresorerie" },
  { icon: <TaskIcon />, name: "Budgets & investissements", path: "/finance/budgets" },
  { icon: <DocsIcon />, name: "Rapprochement des unités", path: "/finance/rapprochement-unites" },
  { icon: <UserCircleIcon />, name: "Ressources humaines & paie", path: "/finance/rh" },
  { icon: <DollarLineIcon />, name: "Caisse, taux et créances", path: "/finance/caisse" },
  { icon: <DocsIcon />, name: "Comptabilité SYSCOHADA", path: "/finance/comptabilite" },
  { icon: <DocsIcon />, name: "Tiers payant", path: "/finance/tiers-payant" },
  { icon: <ChatIcon />, name: "Messages", path: "/finance/messages" },
  { icon: <LockIcon />, name: "Profil finance", path: "/finance/profile" },
];

/** Pages of the radiologist in charge: catalogue, team and reports. */
const RADIOLOGIST_ONLY = new Set(["/radiologie/catalogue", "/radiologie/techniciens", "/radiologie/rapports"]);

const radiologyNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Dashboard Radiologie", path: "/radiologie" },
  { icon: <FolderIcon />, name: "File d'attente", path: "/radiologie/file-attente" },
  { icon: <DocsIcon />, name: "Workflow PACS / RIS", path: "/radiologie/workflow" },
  { icon: <TaskIcon />, name: "Catalogue & tarification", path: "/radiologie/catalogue" },
  { icon: <UserCircleIcon />, name: "Techniciens", path: "/radiologie/techniciens" },
  { icon: <BoxCubeIcon />, name: "Équipements & maintenance", path: "/radiologie/equipements" },
  { icon: <CalenderIcon />, name: "Planning & agenda", path: "/radiologie/planning" },
  { icon: <TaskIcon />, name: "Dossiers & historique", path: "/radiologie/historique" },
  { icon: <DocsIcon />, name: "Rapports & analyses", path: "/radiologie/rapports" },
  { icon: <ChatIcon />, name: "Messages & communication", path: "/radiologie/messages" },
  { icon: <LockIcon />, name: "Profil & paramètres", path: "/radiologie/profile" },
];

const administrationNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Dashboard admin", path: "/administration" },
  { icon: <UserCircleIcon />, name: "Personnel", path: "/administration/personnel" },
  { icon: <CalenderIcon />, name: "Ressources humaines", path: "/administration/rh" },
  { icon: <PieChartIcon />, name: "Mesure de productivité", path: "/administration/mesure" },
  { icon: <TaskIcon />, name: "Unités de soins", path: "/administration/unites-soins" },
  { icon: <BoxCubeIcon />, name: "Services", path: "/administration/services" },
  { icon: <FolderIcon />, name: "Departements", path: "/administration/departements" },
  { icon: <CalenderIcon />, name: "Salles & lits", path: "/administration/salles" },
  { icon: <ChatIcon />, name: "Messages admin", path: "/administration/messages" },
  { icon: <DocsIcon />, name: "Rapports", path: "/administration/rapports" },
  { icon: <DocsIcon />, name: "Rapprochement des unités", path: "/administration/rapprochement-unites" },
  { icon: <TaskIcon />, name: "Stock pharmacie", path: "/administration/stock" },
  { icon: <DocsIcon />, name: "Identité de l'hôpital", path: "/administration/identite" },
  { icon: <BoxCubeIcon />, name: "Montres Aulia", path: "/administration/montres", layers: ["CONNECTED"] },
  { icon: <LockIcon />, name: "Profil admin", path: "/administration/profile" },
];

const careUnitsNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Mes unités de soins", path: "/unites" },
];

/** Professional spaces built over the care units, shown to the professions that work in them. */
const SPECIALTY_SPACES: Array<{ path: string; name: string; roles: string[] }> = [
  { path: "/anesthesie", name: "Espace anesthésie", roles: ["ANESTHESIOLOGIST"] },
  { path: "/chirurgie", name: "Espace chirurgie", roles: ["SURGEON"] },
  { path: "/sage-femme", name: "Espace sage-femme", roles: ["MIDWIFE"] },
  { path: "/ambulance", name: "Ambulance terrain", roles: ["PARAMEDIC"] },
  { path: "/regulation", name: "Centre de régulation", roles: ["PARAMEDIC", "PHYSICIAN", "NURSE"] },
];
const SPECIALTY_PREFIXES = SPECIALTY_SPACES.map((space) => space.path);

const pharmacyNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Dashboard pharmacie", path: "/pharmacie" },
  { icon: <TaskIcon />, name: "Delivrance", path: "/pharmacie/delivrance" },
  { icon: <FolderIcon />, name: "Historique", path: "/pharmacie/historique" },
  { icon: <BoxCubeIcon />, name: "Stock", path: "/pharmacie/stock" },
  { icon: <LockIcon />, name: "Sécurité de prescription", path: "/pharmacie/securite" },
  { icon: <ChatIcon />, name: "Messages", path: "/pharmacie/messages" },
  { icon: <LockIcon />, name: "Profil pharmacie", path: "/pharmacie/profile" },
];

const laboratoryNavItemsFactory = (isLabManager: boolean): NavItem[] => [
  { icon: <GridIcon />, name: "Dashboard laboratoire", path: "/laboratoire" },
  ...(isLabManager ? [{ icon: <DocsIcon />, name: "Catalogue laboratoire", path: "/laboratoire/catalogue" }] : []),
  { icon: <TaskIcon />, name: "Activité laboratoire", path: "/laboratoire/activite" },
  { icon: <DocsIcon />, name: "Validations", path: "/laboratoire/validations" },
  ...(isLabManager ? [{ icon: <UserCircleIcon />, name: "Techniciens", path: "/laboratoire/techniciens" }] : []),
  { icon: <ChatIcon />, name: "Messages", path: "/laboratoire/messages" },
  { icon: <LockIcon />, name: "Profil laboratoire", path: "/laboratoire/profile" },
];

const superAdminNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Dashboard DG", path: "/admin" },
  { icon: <ChatIcon />, name: "Messages administrateurs", path: "/admin/messages" },
  { icon: <UserCircleIcon />, name: "Ressources humaines", path: "/admin/rh" },
  { icon: <PieChartIcon />, name: "Mesure de productivité", path: "/admin/mesure" },
  { icon: <DocsIcon />, name: "Identité de l'hôpital", path: "/admin/identite" },
  { icon: <LockIcon />, name: "Profil super admin", path: "/admin/profile" },
];

const developerNavItems: NavItem[] = [
  { icon: <GridIcon />, name: "Vue générale", path: "/dev/console/vue-generale", platformOnly: true },
  { icon: <BoxCubeIcon />, name: "Établissements", path: "/dev/console/etablissements", platformOnly: true },
  { icon: <BoxCubeIcon />, name: "Groupes hospitaliers", path: "/dev/console/groupes", platformOnly: true },
  { icon: <UserCircleIcon />, name: "Utilisateurs et administrateurs", path: "/dev/console/utilisateurs", platformOnly: true },
  { icon: <DocsIcon />, name: "Abonnements et licences", path: "/dev/console/abonnements", platformOnly: true },
  { icon: <DocsIcon />, name: "Facturation et paiements", path: "/dev/console/facturation", platformOnly: true },
  { icon: <BoxCubeIcon />, name: "Infrastructure et déploiements", path: "/dev/console/infrastructure", platformOnly: true },
  { icon: <GridIcon />, name: "Modules et fonctionnalités", path: "/dev/console/modules", platformOnly: true },
  { icon: <TaskIcon />, name: "Versions et mises à jour", path: "/dev/console/versions", platformOnly: true },
  { icon: <TaskIcon />, name: "Sécurité et conformité", path: "/dev/console/securite", platformOnly: true },
  { icon: <ChatIcon />, name: "Support et assistance", path: "/dev/console/support", platformOnly: true },
  { icon: <DocsIcon />, name: "Journal d’audit", path: "/dev/console/journal", platformOnly: true },
  { icon: <GridIcon />, name: "ANIMA", path: "/dev/console/anima", platformOnly: true },
  { icon: <UserCircleIcon />, name: "Profil", path: "/dev/console/profil", platformOnly: true },
];

const othersItems: NavItem[] = [];
/** Unit responsables build their services and prices; physicians, reception and cashier bill them. */
const PRESTATION_ROLES = ["ADMIN", "MEDICAL_DIRECTOR", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "RADIOLOGIST", "LAB_MANAGER", "CASHIER", "RECEPTIONIST"];

const AppSidebar: React.FC = () => {
  const { isExpanded, isMobileOpen, isHovered, setIsHovered } = useSidebar();
  const location = useLocation();

  const { currentUser } = useAuth();
  const badges = useNavBadges(Boolean(currentUser?.clinicId && currentUser.primaryRole !== "DEV" && currentUser.primaryRole !== "PATIENT"));
  const { isEnabled, layers } = usePlatformLayers();
  const { isPathEnabled } = useClinicModules();
  // Before the installation configuration is available, never advertise an
  // optional layer as active. This mirrors the fail-closed route/API policy.
  const activeSubscriptionLabel = (layers.configured ? layers.enabledLayers : [])
    .map((layer) => ({ CORE: "Aulia Care Core", CONNECTED: "Aulia Care Connected Care", DIAGNOSTIC: "Aulia Care Diagnostic Agent" })[layer])
    .join(" + ") || (currentUser?.primaryRole === "DEV" ? "Provisioning plateforme" : "Configuration en attente");
  const [clinicBrand, setClinicBrand] = useState<{ name?: string; brandDisplayName?: string | null; documentLogoUrl?: string | null }>({});
  const isLabManager = Boolean(
    currentUser?.primaryRole === "LAB_MANAGER" ||
    currentUser?.role === "LAB_MANAGER" ||
    currentUser?.serviceResponsabilites?.some((responsability) =>
      responsability?.service?.name?.toLowerCase().includes('laboratoire'),
    ),
  );

  const [openSubmenu, setOpenSubmenu] = useState<{
    type: "main" | "others";
    index: number;
  } | null>(null);

  useEffect(() => {
    // DEV is platform-scoped: it has no clinic identity and must never make a
    // hospital-scoped branding request.  The API deliberately denies it.
    // Every clinic account (patients included) reads the minimal identity of
    // its own establishment: name and logo only.
    if (!currentUser?.clinicId) {
      setClinicBrand({});
      return;
    }
    const loadClinicBrand = () => apiFetch<{ name?: string; brandDisplayName?: string | null; documentLogoUrl?: string | null }>("/administration/clinic-identity")
      .then(setClinicBrand)
      .catch(() => setClinicBrand({}));
    void loadClinicBrand();
    window.addEventListener("aulia:clinic-branding-updated", loadClinicBrand);
    const onBrandingStorage = (event: StorageEvent) => {
      if (event.key === "aulia:clinic-document-branding") void loadClinicBrand();
    };
    window.addEventListener("storage", onBrandingStorage);
    return () => {
      window.removeEventListener("aulia:clinic-branding-updated", loadClinicBrand);
      window.removeEventListener("storage", onBrandingStorage);
    };
  }, [currentUser?.id, currentUser?.clinicId, currentUser?.primaryRole]);
  // The personal HR space keeps the menu of the person's own workspace.
  const sectionPath = (location.pathname.startsWith("/mon-espace-rh") || location.pathname.startsWith("/prestations")) && currentUser ? getHomePath(currentUser) : location.pathname;
  const isDirectorSection = sectionPath.startsWith("/medical-director");
  const isReceptionSection = sectionPath.startsWith("/reception");
  const isNurseSection = sectionPath.startsWith("/nurse");
  const isDoctorSection = sectionPath.startsWith("/doctor");
  const isCashierSection = sectionPath.startsWith("/caissier");
  const isFinanceSection = sectionPath.startsWith("/finance");
  const isRadiologySection = sectionPath.startsWith("/radiologie");
  const isAdministrationSection = sectionPath.startsWith("/administration");
  const isPharmacySection = sectionPath.startsWith("/pharmacie");
  const isLaboratorySection = sectionPath.startsWith("/laboratoire");
  const isSuperAdminSection = sectionPath.startsWith("/admin");
  const isDeveloperSection = sectionPath.startsWith("/dev");
  const isCareUnitsSection = sectionPath.startsWith("/unites") || SPECIALTY_PREFIXES.some((prefix) => sectionPath.startsWith(prefix));
  const activeNavItems = isDoctorSection
    ? doctorNavItems
    : isNurseSection
    ? nurseNavItems
    : isReceptionSection
    ? receptionNavItems
    : isCashierSection
    ? cashierNavItems
    : isFinanceSection
    ? financeNavItems
    : isRadiologySection
    ? (currentUser?.role === "RADIOLOGY_TECHNICIAN" ? radiologyNavItems.filter((item) => !RADIOLOGIST_ONLY.has(item.path ?? "")) : radiologyNavItems)
    : isAdministrationSection
    ? administrationNavItems
    : isPharmacySection
    ? pharmacyNavItems
    : isLaboratorySection
    ? laboratoryNavItemsFactory(isLabManager)
    : isSuperAdminSection
    ? superAdminNavItems
    : isDeveloperSection
    ? developerNavItems
    : isCareUnitsSection
    ? [...SPECIALTY_SPACES.filter((space) => space.roles.includes(currentUser?.primaryRole ?? "")).map((space) => ({ icon: <TaskIcon />, name: space.name, path: space.path })), ...careUnitsNavItems]
    : navItems;
  const extras:NavItem[]=[];
  if(hasRole(currentUser,"MEDICAL_DIRECTOR")) extras.push({icon:<DocsIcon/>,name:"Direction médicale",path:"/medical-director"});
  if(currentUser?.primaryRole && ["NURSE","PHYSICIAN","SURGEON","ANESTHESIOLOGIST","MIDWIFE","PARAMEDIC","DIALYSIS_STAFF"].includes(currentUser.primaryRole)) extras.unshift({icon:<TaskIcon/>,name:"Ma liste de travail",path:"/ma-liste"});
  if(currentUser?.primaryRole && ["PHYSICIAN","SURGEON","ANESTHESIOLOGIST","MIDWIFE"].includes(currentUser.primaryRole)) extras.push({icon:<ChatIcon/>,name:"Avis spécialisés",path:"/doctor/referrals"});
  if(currentUser?.primaryRole && ["NURSE","ADMIN","SUPER_ADMIN","RECEPTIONIST"].includes(currentUser.primaryRole)) extras.push({icon:<BoxCubeIcon/>,name:"Morgue",path:"/morgue"}); if(currentUser?.primaryRole && ["PHARMACIST","ANESTHESIOLOGIST","NURSE","MIDWIFE","PHYSICIAN","SURGEON","DIALYSIS_STAFF","LAB_MANAGER","MEDICAL_DIRECTOR"].includes(currentUser.primaryRole)) extras.push({icon:<DocsIcon/>,name:"Stupéfiants & transfusions",path:"/registres"}); if(currentUser?.primaryRole && ["ADMIN","SUPER_ADMIN","MEDICAL_DIRECTOR","FINANCE","NURSE","MIDWIFE","PHYSICIAN","SURGEON","RECEPTIONIST"].includes(currentUser.primaryRole)) extras.push({icon:<GridIcon/>,name:["ADMIN","SUPER_ADMIN","MEDICAL_DIRECTOR","FINANCE"].includes(currentUser.primaryRole)?"Pilotage & indicateurs":"Tableau des lits",path:"/pilotage"}); if(currentUser?.primaryRole && ["ADMIN","SUPER_ADMIN","MEDICAL_DIRECTOR"].includes(currentUser.primaryRole)) extras.push({icon:<DocsIcon/>,name:"Rapport SNIS / DHIS2",path:"/direction/snis"}); const roleNow=currentUser?.primaryRole??""; if(["PHYSICIAN","SURGEON","ANESTHESIOLOGIST","MIDWIFE","NURSE","MEDICAL_DIRECTOR","RECEPTIONIST"].includes(roleNow)) extras.push({icon:<DocsIcon/>,name:"Documents médicaux",path:"/documents-medicaux"}); if(["RECEPTIONIST","CASHIER","LAB_TECHNICIAN","RADIOLOGY_TECHNICIAN","PHARMACIST","NURSE"].includes(roleNow)) extras.push({icon:<TaskIcon/>,name:"Tickets et appel",path:"/accueil-guichet"}); if(["NURSE","MIDWIFE","PHYSICIAN","SURGEON","ANESTHESIOLOGIST","DIALYSIS_STAFF","LAB_TECHNICIAN","LAB_MANAGER","RADIOLOGY_TECHNICIAN","RADIOLOGIST","PHARMACIST","MEDICAL_DIRECTOR","ADMIN","SUPER_ADMIN"].includes(roleNow)) extras.push({icon:<TaskIcon/>,name:"Qualité et sécurité",path:"/qualite"}); if(!["PATIENT","DEV","FINANCE"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Logistique et maintenance",path:"/logistique"}); if(["LAB_MANAGER","LAB_TECHNICIAN","ANESTHESIOLOGIST","SURGEON"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Banque de sang",path:"/banque-de-sang"}); if(["PARAMEDIC","ADMIN","MEDICAL_DIRECTOR"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Suivi des ambulances",path:"/ambulance/suivi"}); if(roleNow==="PHARMACIST") extras.push({icon:<BoxCubeIcon/>,name:"Inventaire",path:"/pharmacie/inventaire"}); if(["RADIOLOGY_TECHNICIAN","RADIOLOGIST","LAB_TECHNICIAN","LAB_MANAGER"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Interopérabilité",path:"/interoperabilite"}); if(!["PATIENT","DEV"].includes(roleNow)) extras.push({icon:<TaskIcon/>,name:"Sécurité du patient",path:"/securite-patient"}); if(["LAB_TECHNICIAN","LAB_MANAGER"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Microbiologie",path:"/microbiologie"}); if(roleNow && roleNow!=="PATIENT") extras.push({icon:<UserCircleIcon/>,name:"Sécurité de mon compte",path:"/securite-compte"}); if(["ADMIN","SUPER_ADMIN"].includes(roleNow)) extras.push({icon:<ChatIcon/>,name:"Messagerie patients (SMS)",path:"/administration/messagerie"}); if(["NURSE","MIDWIFE","PHYSICIAN","SURGEON","ANESTHESIOLOGIST","MEDICAL_DIRECTOR","ADMIN","SUPER_ADMIN"].includes(roleNow)) extras.push({icon:<TaskIcon/>,name:"Alerte précoce (NEWS2)",path:"/alerte-precoce"}); if(!["PATIENT","DEV"].includes(roleNow) && roleNow) extras.push({icon:<CalenderIcon/>,name:"Gardes et astreintes",path:"/gardes"}); if(["NURSE","MIDWIFE","PHYSICIAN","SURGEON","ANESTHESIOLOGIST","DIALYSIS_STAFF","PHARMACIST","MEDICAL_DIRECTOR","ADMIN","SUPER_ADMIN"].includes(roleNow)) extras.push({icon:<BoxCubeIcon/>,name:"Circuit du médicament",path:"/pharmacie/circuit"}); if(["CASHIER","FINANCE","ADMIN","SUPER_ADMIN"].includes(roleNow)) extras.push({icon:<DocsIcon/>,name:"Facture normalisée (DGI)",path:"/finance/facture-normalisee"});
  if(currentUser?.primaryRole && !["PATIENT","DEV"].includes(currentUser.primaryRole)) extras.push({icon:<CalenderIcon/>,name:"Mon espace RH",path:"/mon-espace-rh"});
  if(currentUser?.primaryRole && PRESTATION_ROLES.includes(currentUser.primaryRole)) extras.push({icon:<BoxCubeIcon/>,name:"Prestations & tarifs",path:"/prestations"});
  if(currentUser?.primaryRole==="ADMIN" || currentUser?.primaryRole==="SUPER_ADMIN") extras.push({icon:<UserCircleIcon/>,name:"Médecin directeur",path:currentUser.primaryRole==="ADMIN"?"/administration/medical-director":"/admin/medical-director"});
  // Modules not enabled for this establishment disappear from the menu (their data is kept).
  const keepItem = (item: NavItem): NavItem | null => { if (item.subItems) { const subItems = item.subItems.filter((sub) => isPathEnabled(sub.path)); return subItems.length ? { ...item, subItems } : null; } return !item.path || isPathEnabled(item.path) ? item : null; };
  const visibleNavItems = [...(isDirectorSection ? doctorNavItems : activeNavItems),...extras].map(keepItem).filter((item): item is NavItem => item !== null);
  const [lockedItem, setLockedItem] = useState<NavItem | null>(null);
  const isLayerLocked = (item: NavItem) => !item.platformOnly && !(item.layers ?? ["CORE"]).every(isEnabled);
  const [subMenuHeight, setSubMenuHeight] = useState<Record<string, number>>(
    {}
  );
  const subMenuRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // const isActive = (path: string) => location.pathname === path;
  const isActive = useCallback(
    (path: string) => location.pathname === path,
    [location.pathname]
  );

  useEffect(() => {
    let submenuMatched = false;
    ["main", "others"].forEach((menuType) => {
      const items = menuType === "main" ? navItems : othersItems;
      items.forEach((nav, index) => {
        if (nav.subItems) {
          nav.subItems.forEach((subItem) => {
            if (isActive(subItem.path)) {
              setOpenSubmenu({
                type: menuType as "main" | "others",
                index,
              });
              submenuMatched = true;
            }
          });
        }
      });
    });

    if (!submenuMatched) {
      setOpenSubmenu(null);
    }
  }, [location, isActive]);

  useEffect(() => {
    if (openSubmenu !== null) {
      const key = `${openSubmenu.type}-${openSubmenu.index}`;
      if (subMenuRefs.current[key]) {
        setSubMenuHeight((prevHeights) => ({
          ...prevHeights,
          [key]: subMenuRefs.current[key]?.scrollHeight || 0,
        }));
      }
    }
  }, [openSubmenu]);

  const handleSubmenuToggle = (index: number, menuType: "main" | "others") => {
    setOpenSubmenu((prevOpenSubmenu) => {
      if (
        prevOpenSubmenu &&
        prevOpenSubmenu.type === menuType &&
        prevOpenSubmenu.index === index
      ) {
        return null;
      }
      return { type: menuType, index };
    });
  };

  const renderMenuItems = (items: NavItem[], menuType: "main" | "others") => (
    <ul className="flex flex-col gap-4">
      {items.map((nav, index) => (
        <li key={nav.name}>
          {nav.subItems ? (
            <button
              onClick={() => handleSubmenuToggle(index, menuType)}
              className={`menu-item group ${
                openSubmenu?.type === menuType && openSubmenu?.index === index
                  ? "menu-item-active"
                  : "menu-item-inactive"
              } cursor-pointer ${
                !isExpanded && !isHovered
                  ? "md:justify-center"
                  : "md:justify-start"
              }`}
            >
              <span
                className={`menu-item-icon-size  ${
                  openSubmenu?.type === menuType && openSubmenu?.index === index
                    ? "menu-item-icon-active"
                    : "menu-item-icon-inactive"
                }`}
              >
                {txn(nav.icon)}
              </span>
              {(isExpanded || isHovered || isMobileOpen) && (
                <span className="menu-item-text">{txn(nav.name)}</span>
              )}
              {(isExpanded || isHovered || isMobileOpen) && (
                <ChevronDownIcon
                  className={`ml-auto w-5 h-5 transition-transform duration-200 ${
                    openSubmenu?.type === menuType &&
                    openSubmenu?.index === index
                      ? "rotate-180 text-brand-500"
                      : ""
                  }`}
                />
              )}
            </button>
          ) : (
            nav.path && (
              isLayerLocked(nav) ? (
              <button
                type="button"
                onClick={() => setLockedItem(nav)}
                className={`menu-item group ${
                  "menu-item-inactive"
                }`}
                aria-label={tr("{0} — option non incluse dans cet abonnement", nav.name)}
              >
                <span
                  className="menu-item-icon-size menu-item-icon-inactive"
                >
                  <span className="relative inline-flex">{txn(nav.icon)}<LockIcon className="absolute -bottom-1.5 -right-1.5 size-3.5 rounded-full bg-white p-0.5 text-amber-500 dark:bg-gray-900" /></span>
                </span>
                {(isExpanded || isHovered || isMobileOpen) && (
                  <><span className="menu-item-text">{txn(nav.name)}</span><span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400"><LockIcon className="size-4" /> {tx("Premium")}</span></>
                )}
              </button>
              ) : (
                <Link
                  to={nav.path}
                  className={`menu-item group ${
                    isActive(nav.path) ? "menu-item-active" : "menu-item-inactive"
                  } ${isAlertTab(nav.path, badges) ? "!text-red-600 dark:!text-red-400" : ""}`}
                >
                  <NavGlyph
                    path={nav.path}
                    badges={badges}
                    compact={!isExpanded && !isHovered && !isMobileOpen}
                    fallback={<span className={`menu-item-icon-size ${isActive(nav.path) ? "menu-item-icon-active" : "menu-item-icon-inactive"}`}>{txn(nav.icon)}</span>}
                  />
                  {(isExpanded || isHovered || isMobileOpen) && (
                    <span className={`menu-item-text ${isAlertTab(nav.path, badges) ? "font-semibold" : ""}`}>{txn(nav.name)}{isAlertTab(nav.path, badges) ? tx(" · sous le seuil") : ""}</span>
                  )}
                </Link>
              )
            )
          )}
          {nav.subItems && (isExpanded || isHovered || isMobileOpen) && (
            <div
              ref={(el) => {
                subMenuRefs.current[`${menuType}-${index}`] = el;
              }}
              className="overflow-hidden transition-all duration-300"
              style={{
                height:
                  openSubmenu?.type === menuType && openSubmenu?.index === index
                    ? `${subMenuHeight[`${menuType}-${index}`]}px`
                    : "0px",
              }}
            >
              <ul className="mt-2 space-y-1 ml-9">
                {nav.subItems.map((subItem) => (
                  <li key={subItem.name}>
                    <Link
                      to={subItem.path}
                      className={`menu-dropdown-item ${
                        isActive(subItem.path)
                          ? "menu-dropdown-item-active"
                          : "menu-dropdown-item-inactive"
                      }`}
                    >
                      {txn(subItem.name)}
                      <span className="flex items-center gap-1 ml-auto">
                        {subItem.new && (
                          <span
                            className={`ml-auto ${
                              isActive(subItem.path)
                                ? "menu-dropdown-badge-active"
                                : "menu-dropdown-badge-inactive"
                            } menu-dropdown-badge`}
                          >
                            {tx("new")}
                          </span>
                        )}
                        {subItem.pro && (
                          <span
                            className={`ml-auto ${
                              isActive(subItem.path)
                                ? "menu-dropdown-badge-active"
                                : "menu-dropdown-badge-inactive"
                            } menu-dropdown-badge`}
                          >
                            {tx("pro")}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ul>
  );

  return (<>
    <aside
      className={`fixed top-16 flex h-[calc(100dvh-4rem)] flex-col px-5 left-0 bg-white dark:bg-gray-900 dark:border-gray-800 text-gray-900 transition-all duration-300 ease-in-out z-50 border-r border-gray-200 lg:top-0 lg:h-[100dvh] 
        ${
          isExpanded || isMobileOpen
            ? "w-[290px]"
            : isHovered
            ? "w-[290px]"
            : "w-[90px]"
        }
        ${isMobileOpen ? "translate-x-0" : "-translate-x-full"}
        md:translate-x-0`}
      onMouseEnter={() => !isExpanded && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="flex w-full flex-col items-center justify-center gap-2 py-8 text-center">
        <Link to="/" className="flex items-center justify-center" aria-label={tx("Accueil Aulia Care")}>
          {isExpanded || isHovered || isMobileOpen ? (
            <>
              <img
                className="dark:hidden"
                src="/images/logo/logo.png"
                alt={tx("Logo")}
                width={120}
              />
              <img
                className="hidden dark:block"
                src="/images/logo/logo-dark.png"
                alt={tx("Logo")}
                width={120}
              />
            </>
          ) : (
            <img
              src="/images/logo/logo-icon.png"
              alt={tx("Logo")}
              width={64}
              height={64}
            />
          )}
        </Link>
        {(isExpanded || isHovered || isMobileOpen) && (
          <div className="flex max-w-[220px] items-center justify-center gap-2">
            {clinicBrand.documentLogoUrl && (
              <img
                src={clinicBrand.documentLogoUrl}
                alt={tr("Logo de {0}", clinicBrand.brandDisplayName || clinicBrand.name || "l’établissement")}
                className="h-8 w-8 shrink-0 rounded object-contain"
              />
            )}
            <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
              {currentUser?.primaryRole === "PATIENT" ? tx("Votre établissement : ") : tx("Géré par ")}
              {txn(clinicBrand.brandDisplayName) || txn(clinicBrand.name) || tx("votre établissement")}
            </p>
          </div>
        )}
      </div>
      <div className="flex flex-col overflow-y-auto duration-300 ease-linear no-scrollbar">
        <nav className="mb-6">
          <div className="flex flex-col gap-4">
            <div>
              <h2
                className={`mb-4 text-xs uppercase flex leading-[20px] text-gray-400 ${
                  !isExpanded && !isHovered
                    ? "md:justify-center"
                    : "justify-start"
                }`}
              >
                {isExpanded || isHovered || isMobileOpen ? (
                  isReceptionSection
                    ? tx("INTERFACE RÉCEPTION")
                    : isAdministrationSection
                    ? tx("ADMINISTRATION")
                    : isPharmacySection
                    ? tx("PHARMACIE")
                    : isSuperAdminSection
                    ? tx("SUPER ADMIN")
                    : isDeveloperSection
                    ? tx("CONFIGURATION DEV")
                    : isCareUnitsSection
                    ? tx("UNITÉS DE SOINS")
                    : currentUser?.primaryRole === "PATIENT"
                    ? tx("MON ESPACE PATIENT")
                    : tx("MON ESPACE")
                ) : (
                  <HorizontaLDots className="size-6" />
                )}
              </h2>
              {renderMenuItems(visibleNavItems, "main")}
            </div>
            {othersItems.length > 0 && (
              <div className="">
                <h2
                  className={`mb-4 text-xs uppercase flex leading-[20px] text-gray-400 ${
                    !isExpanded && !isHovered
                      ? "md:justify-center"
                      : "justify-start"
                  }`}
                >
                  {isExpanded || isHovered || isMobileOpen ? (
                    tx("Others")
                  ) : (
                    <HorizontaLDots />
                  )}
                </h2>
                {renderMenuItems(othersItems, "others")}
              </div>
            )}
          </div>
        </nav>
        {currentUser?.primaryRole !== "DEV" && (isExpanded || isHovered || isMobileOpen) ? <SidebarWidget /> : null}
      </div>
    </aside>
    <Modal isOpen={Boolean(lockedItem)} onClose={() => setLockedItem(null)} className="max-w-lg p-0">
      <div className="p-6 sm:p-8">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300"><LockIcon className="size-6" /></div>
        <p className="mt-5 text-xs font-bold uppercase tracking-[.16em] text-aulia-teal">{tx("Abonnement actuel ·")} {txn(activeSubscriptionLabel)}</p>
        <h2 className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">{txn(lockedItem?.name)} {tx("n’est pas inclus")}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{tx("Cette fonctionnalité nécessite l'abonnement")} {txn(lockedItem?.layers?.join(" + "))}{tx(". Aucun accès ni aucune donnée ne sera ouvert tant que cet abonnement n’est pas activée.")}</p>
        <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => setLockedItem(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{tx("Annuler")}</button>
          <a href={`mailto:chrinovicnyembo009@gmail.com.local?subject=${encodeURIComponent(`Demande d’activation — ${lockedItem?.name || "Aulia Care"}`)}`} className="rounded-xl bg-aulia-teal px-4 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-aulia-teal/90">{tx("Contacter le développeur")}</a>
        </div>
      </div>
    </Modal>
  </>);
};

export default AppSidebar;

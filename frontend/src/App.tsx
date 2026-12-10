import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import AppLayout from "./layout/AppLayout";
import { ScrollToTop } from "./components/common/ScrollToTop";
import AuliaPageLoader from "./components/common/AuliaPageLoader";
import { RequireAuth, RoleGuard, HomeRedirect } from "./components/auth/RequireAuth";
import { LayerGuard, LayerRouteGate } from "./components/auth/LayerGuard";
import { tx } from "./i18n";

const SignIn = lazy(() => import("./pages/AuthPages/SignIn")); const SignUp = lazy(() => import("./pages/AuthPages/SignUp")); const NotFound = lazy(() => import("./pages/OtherPage/NotFound")); const UserProfiles = lazy(() => import("./pages/UserProfiles")); const DossierMedical = lazy(() => import("./pages/Patient/DossierMedical")); const SuiviQuotidien = lazy(() => import("./pages/Patient/SuiviQuotidien")); const Messages = lazy(() => import("./pages/Patient/Messages")); const MesTraitements = lazy(() => import("./pages/Patient/MesTraitements")); const HistoriqueMedical = lazy(() => import("./pages/Patient/HistoriqueMedical")); const PatientDashboard = lazy(() => import("./pages/Patient/PatientDashboard")); const PatientAppointments = lazy(() => import("./pages/Patient/PatientAppointments")); const PatientResults = lazy(() => import("./pages/Patient/PatientResults")); const PatientHospitalization = lazy(() => import("./pages/Patient/PatientHospitalization")); const PatientPayments = lazy(() => import("./pages/Patient/PatientPayments")); const MontreConnectee = lazy(() => import("./pages/Patient/MontreConnectee")); const MesEnfants = lazy(() => import("./pages/Patient/MesEnfants"));
const ReceptionDashboard = lazy(() => import("./pages/Reception/Dashboard")); const ReceptionPatients = lazy(() => import("./pages/Reception/Patients")); const ReceptionAdmission = lazy(() => import("./pages/Reception/Admission")); const CpnReception = lazy(() => import("./pages/Reception/CpnReception")); const PrestationsTarifs = lazy(() => import("./pages/Prestations/PrestationsTarifs")); const RendezVousMedecin = lazy(() => import("./pages/Medecin/RendezVousMedecin")); const ReceptionProfile = lazy(() => import("./pages/Reception/ProfileReception")); const ReceptionMessages = lazy(() => import("./pages/Reception/MessagesReception")); const HospitalisationReception = lazy(() => import("./pages/Reception/HospitalisationReception")); const HistoriqueReception = lazy(() => import("./pages/Reception/HistoriqueReception")); const AbonnementsReception = lazy(() => import("./pages/Reception/AbonnementsReception")); const RendezVousReception = lazy(() => import("./pages/Reception/RendezVousReception"));
const MontresReception = lazy(() => import("./pages/Reception/MontresReception"));
const NurseWorkspace = lazy(() => import("./pages/Infirmier/espace/NurseWorkspace")); const PatientAssignes = lazy(() => import("./pages/Infirmier/PatientAssignes")); const MessagesInfirmier = lazy(() => import("./pages/Infirmier/MessagesInfirmier")); const ProfileInfirmier = lazy(() => import("./pages/Infirmier/ProfileInfirmier")); const RoundsInfirmier = lazy(() => import("./pages/Infirmier/Rounds")); const HospitalisationInfirmier = lazy(() => import("./pages/Infirmier/HospitalisationsSuivi"));
const DashboardMedecin = lazy(() => import("./pages/Medecin/DashboardMedecin")); const PatientsMedecin = lazy(() => import("./pages/Medecin/PatientsMedecin")); const BrouillonsMedecin = lazy(() => import("./pages/Medecin/BrouillonsMedecin")); const ExamensMedecin = lazy(() => import("./pages/Medecin/ExamensMedecin")); const PrescriptionsMedecin = lazy(() => import("./pages/Medecin/PrescriptionsMedecin")); const HospitalisationsMedecin = lazy(() => import("./pages/Medecin/HospitalisationsMedecin")); const BlocOperatoireMedecin = lazy(() => import("./pages/Medecin/BlocOperatoireMedecin")); const MessagesMedecin = lazy(() => import("./pages/Medecin/MessagesMedecin")); const ProfileMedecin = lazy(() => import("./pages/Medecin/ProfileMedecin"));
const DashboardCaissier = lazy(() => import("./pages/Caissier/DashboardCaissier")); const MessagesCaissier = lazy(() => import("./pages/Caissier/MessagesCaissier")); const FacturationCaissier = lazy(() => import("./pages/Caissier/FacturationCaissier")); const HistoriqueCaissier = lazy(() => import("./pages/Caissier/HistoriqueCaissier")); const ProfileCaissier = lazy(() => import("./pages/Caissier/ProfileCaissier"));
const DashboardAdmin = lazy(() => import("./pages/Administration/DashboardAdmin")); const GestionPersAdmin = lazy(() => import("./pages/Administration/GestionPersAdmin")); const GestionServAdmin = lazy(() => import("./pages/Administration/GestionServAdmin")); const GestionDepartAdmin = lazy(() => import("./pages/Administration/GestionDepartAdmin")); const GestionSalleAdmin = lazy(() => import("./pages/Administration/GestionSalleAdmin")); const RapportAdmin = lazy(() => import("./pages/Administration/RapportAdmin")); const GestionStockAdmin = lazy(() => import("./pages/Administration/GestionStockAdmin")); const ProfilAdmin = lazy(() => import("./pages/Administration/ProfileAdmin")); const MessagesAdmin = lazy(() => import("./pages/Administration/MessagesAdmin"));
const ClinicBrandingPage = lazy(() => import("./pages/Administration/ClinicBranding"));
const GestionMontresAulia = lazy(() => import("./pages/Administration/GestionMontresAulia"));
const DashboardPharmacie = lazy(() => import("./pages/Pharmacie/DashboardPharmacie")); const DelivrancePharmacie = lazy(() => import("./pages/Pharmacie/DelivrancePharmacie")); const HistoriquePharmacie = lazy(() => import("./pages/Pharmacie/HistoriquePharmacie")); const GestionStockPharmacie = lazy(() => import("./pages/Pharmacie/GestionStockPharmacie")); const MessagesPharmacie = lazy(() => import("./pages/Pharmacie/MessagesPharmacie")); const ProfilePharmacie = lazy(() => import("./pages/Pharmacie/ProfilePharmacie")); const SecuritePrescriptionPharmacie = lazy(() => import("./pages/Pharmacie/SecuritePrescriptionPharmacie")); const MesUnites = lazy(() => import("./pages/Unites/MesUnites")); const UnitWorkspace = lazy(() => import("./pages/Unites/UnitWorkspace")); const UnitesSoinsAdmin = lazy(() => import("./pages/Administration/UnitesSoinsAdmin"));
const DashboardLaboratoire = lazy(() => import("./pages/Laboratoire/DashboardLaboratoire")); const CatalogueLab = lazy(() => import("./pages/Laboratoire/CatalogueLab")); const ActivityLab = lazy(() => import("./pages/Laboratoire/ActivityLab")); const ValidationsLab = lazy(() => import("./pages/Laboratoire/ValidationsLab")); const TechniciensLab = lazy(() => import("./pages/Laboratoire/TechniciensLab")); const MessagesLaboratoire = lazy(() => import("./pages/Laboratoire/MessagesLaboratoire")); const ProfileLaboratoire = lazy(() => import("./pages/Laboratoire/ProfileLab"));
const Morgue = lazy(() => import("./pages/Morgue/Morgue")); const Registres = lazy(() => import("./pages/Registres/Registres")); const Pilotage = lazy(() => import("./pages/Direction/Pilotage")); const Comptabilite = lazy(() => import("./pages/Finance/Comptabilite")); const RapportSnis = lazy(() => import("./pages/Direction/RapportSnis")); const DocumentsMedicaux = lazy(() => import("./pages/Documents/DocumentsMedicaux")); const AlertePrecoce = lazy(() => import("./pages/Infirmier/AlertePrecoce")); const Gardes = lazy(() => import("./pages/Direction/Gardes")); const FluxPharmacie = lazy(() => import("./pages/Pharmacie/FluxPharmacie")); const FactureNormalisee = lazy(() => import("./pages/Finance/FactureNormalisee")); const AccueilGuichet = lazy(() => import("./pages/Accueil/AccueilGuichet")); const EcranAppel = lazy(() => import("./pages/Accueil/EcranAppel")); const Qualite = lazy(() => import("./pages/Qualite/Qualite")); const Logistique = lazy(() => import("./pages/Logistique/Logistique")); const BanqueDeSang = lazy(() => import("./pages/Logistique/BanqueDeSang")); const SuiviAmbulance = lazy(() => import("./pages/Logistique/SuiviAmbulance")); const InventairePharmacie = lazy(() => import("./pages/Logistique/InventairePharmacie")); const Interoperabilite = lazy(() => import("./pages/Logistique/Interoperabilite")); const TiersPayant = lazy(() => import("./pages/Finance/TiersPayant")); const SecuritePatient = lazy(() => import("./pages/Qualite/SecuritePatient")); const Microbiologie = lazy(() => import("./pages/Laboratoire/Microbiologie")); const SecuriteCompte = lazy(() => import("./pages/Compte/SecuriteCompte")); const Messagerie = lazy(() => import("./pages/Administration/Messagerie")); const MaCaisse = lazy(() => import("./pages/Caissier/MaCaisse")); const MaListeDeTravail = lazy(() => import("./pages/Specialites/MaListeDeTravail")); const EspaceAmbulance = lazy(() => import("./pages/Ambulance/EspaceAmbulance")); const CentreRegulation = lazy(() => import("./pages/Ambulance/CentreRegulation")); const EspaceSageFemme = lazy(() => import("./pages/SageFemme/EspaceSageFemme")); const EspaceChirurgie = lazy(() => import("./pages/Chirurgie/EspaceChirurgie")); const EspaceAnesthesie = lazy(() => import("./pages/Anesthesie/EspaceAnesthesie")); const MesureProductivite = lazy(() => import("./pages/Administration/MesureProductivite")); const TechniciensRadio = lazy(() => import("./pages/Radiologie/TechniciensRadio")); const DashboardSupAdmin = lazy(() => import("./pages/SuperAdmin/DashboardSupAdmin")); const ProfileSupAdmin = lazy(() => import("./pages/SuperAdmin/ProfileSupAdmin")); const MessagesSupAdmin = lazy(() => import("./pages/SuperAdmin/MessagesSupAdmin")); const Guide = lazy(() => import("./pages/Guide")); const DashboardFinance = lazy(() => import("./pages/Finance/DashboardFinance")); const TresorerieFinance = lazy(() => import("./pages/Finance/TresorerieFinance")); const BudgetsFinance = lazy(() => import("./pages/Finance/BudgetsFinance")); const RapprochementUnites = lazy(() => import("./pages/Finance/RapprochementUnites")); const RessourcesHumaines = lazy(() => import("./pages/RH/RessourcesHumaines")); const MonEspaceRH = lazy(() => import("./pages/RH/MonEspaceRH")); const MessagesFinance = lazy(() => import("./pages/Finance/MessagesFinance")); const ProfileFinance = lazy(() => import("./pages/Finance/ProfileFinance"));
const DashboardRadio = lazy(() => import("./pages/Radiologie/DashboardRadio")); const WaitingQueueRadio = lazy(() => import("./pages/Radiologie/WaitingQueueRadio")); const WorkflowRadio = lazy(() => import("./pages/Radiologie/WorkflowRadio")); const CatalogueRadio = lazy(() => import("./pages/Radiologie/CatalogueRadio")); const EquipmentRadio = lazy(() => import("./pages/Radiologie/EquipmentRadio")); const SchedulingRadio = lazy(() => import("./pages/Radiologie/SchedulingRadio")); const HistoryRadio = lazy(() => import("./pages/Radiologie/HistoryRadio")); const ReportsRadio = lazy(() => import("./pages/Radiologie/ReportsRadio")); const MessagesRadio = lazy(() => import("./pages/Radiologie/MessagesRadio")); const ProfileRadio = lazy(() => import("./pages/Radiologie/ProfileRadio"));
const Director = lazy(()=>import('./pages/MedicalDirector/Director'));
const DirectorAssignment = lazy(()=>import('./pages/MedicalDirector/DirectorAssignment'));
const Referrals = lazy(()=>import('./pages/Medecin/Referrals'));
const CoucheChoix = lazy(() => import("./pages/Dev/CoucheChoix")); const ModulesEtablissement = lazy(() => import("./pages/Dev/ModulesEtablissement")); const ConsoleDev = lazy(() => import("./pages/Dev/Console/ConsoleDev"));

export default function App() {
  return (
    <>
      <Router>
        <AuliaPageLoader />
        <ScrollToTop />
        <Suspense fallback={<div className="grid min-h-[45vh] place-items-center text-sm text-slate-500 dark:text-slate-300">{tx("Chargement sécurisé de l’espace Aulia Care…")}</div>}>
        <Routes>
          {/* Dashboard Layout */}
          <Route element={<RequireAuth><LayerRouteGate><AppLayout /></LayerRouteGate></RequireAuth>}>

            {/* Page d'erreur */}
            <Route path="/guide" element={<RoleGuard requiredRoles={["PATIENT"]}><Guide /></RoleGuard>} />

            {/* Page Patient */}
            <Route index path="/" element={<HomeRedirect />} />
            <Route path="/profile" element={<RoleGuard requiredRoles={["PATIENT"]}><UserProfiles /></RoleGuard>} />
            <Route path="/patient" element={<RoleGuard requiredRoles={["PATIENT"]}><PatientDashboard /></RoleGuard>} />
            <Route path="/dossier-medical" element={<RoleGuard requiredRoles={["PATIENT"]}><DossierMedical /></RoleGuard>} />
            <Route path="/traitements" element={<RoleGuard requiredRoles={["PATIENT"]}><MesTraitements /></RoleGuard>} />
            <Route path="/rendez-vous" element={<RoleGuard requiredRoles={["PATIENT"]}><PatientAppointments /></RoleGuard>} />
            <Route path="/examens-resultats" element={<RoleGuard requiredRoles={["PATIENT"]}><PatientResults /></RoleGuard>} />
            <Route path="/hospitalisation" element={<RoleGuard requiredRoles={["PATIENT"]}><PatientHospitalization /></RoleGuard>} />
            <Route path="/suivi-quotidien" element={<RoleGuard requiredRoles={["PATIENT"]}><LayerGuard layer="DIAGNOSTIC"><SuiviQuotidien /></LayerGuard></RoleGuard>} />
            <Route path="/montre-connectee" element={<RoleGuard requiredRoles={["PATIENT"]}><LayerGuard layer="CONNECTED"><MontreConnectee /></LayerGuard></RoleGuard>} />
            <Route path="/enfants" element={<RoleGuard requiredRoles={["PATIENT"]}><LayerGuard layer="CONNECTED"><MesEnfants /></LayerGuard></RoleGuard>} />
            <Route path="/messages" element={<RoleGuard requiredRoles={["PATIENT"]}><Messages /></RoleGuard>} />
            <Route path="/historique-medical" element={<RoleGuard requiredRoles={["PATIENT"]}><HistoriqueMedical /></RoleGuard>} />
            <Route path="/paiements" element={<RoleGuard requiredRoles={["PATIENT"]}><PatientPayments /></RoleGuard>} />
            <Route path="/profil-securite" element={<RoleGuard requiredRoles={["PATIENT"]}><UserProfiles /></RoleGuard>} />
            
            {/* Page Receptioniste */}
            <Route path="/reception" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><ReceptionDashboard /></RoleGuard>} />
            <Route path="/reception/guide" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><Guide /></RoleGuard>} />
            <Route path="/reception/patients" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><ReceptionPatients /></RoleGuard>} />
            <Route path="/reception/admission" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><ReceptionAdmission /></RoleGuard>} />
            <Route path="/reception/cpn" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><CpnReception /></RoleGuard>} />
            <Route path="/reception/rendez-vous" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><RendezVousReception /></RoleGuard>} />
            <Route path="/reception/abonnements" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><AbonnementsReception /></RoleGuard>} />
            <Route path="/reception/montres" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><LayerGuard layer="CONNECTED"><MontresReception /></LayerGuard></RoleGuard>} />
            <Route path="/reception/hospitalisations" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><HospitalisationReception /></RoleGuard>} />
            <Route path="/reception/messages" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><ReceptionMessages /></RoleGuard>} />
            <Route path="/reception/historique" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><HistoriqueReception /></RoleGuard>} />
            <Route path="/reception/profile" element={<RoleGuard requiredRoles={["RECEPTIONIST"]}><ReceptionProfile /></RoleGuard>} />

            {/* Page Infirmier */}
            <Route path="/nurse" element={<RoleGuard requiredRoles={["NURSE"]}><NurseWorkspace /></RoleGuard>} />
            <Route path="/nurse/guide" element={<RoleGuard requiredRoles={["NURSE"]}><Guide /></RoleGuard>} />
            <Route path="/nurse/patients" element={<RoleGuard requiredRoles={["NURSE"]}><PatientAssignes /></RoleGuard>} />
            <Route path="/nurse/rounds" element={<RoleGuard requiredRoles={["NURSE"]}><RoundsInfirmier /></RoleGuard>} />
            <Route path="/nurse/hospitalized" element={<RoleGuard requiredRoles={["NURSE"]}><HospitalisationInfirmier /></RoleGuard>} />
            <Route path="/nurse/messages" element={<RoleGuard requiredRoles={["NURSE"]}><MessagesInfirmier /></RoleGuard>} />
            <Route path="/nurse/profile" element={<RoleGuard requiredRoles={["NURSE"]}><ProfileInfirmier /></RoleGuard>} />

            <Route path="/medical-director" element={<RoleGuard requiredRoles={["MEDICAL_DIRECTOR"]}><Director /></RoleGuard>} />
            <Route path="/administration/medical-director" element={<RoleGuard requiredRoles={["ADMIN"]}><DirectorAssignment /></RoleGuard>} />
            <Route path="/admin/medical-director" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><DirectorAssignment /></RoleGuard>} />
            <Route path="/doctor/referrals" element={<RoleGuard requiredRoles={["PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE"]}><Referrals /></RoleGuard>} />
            {/* Page Médecin */}
            <Route path="/doctor/" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><DashboardMedecin /></RoleGuard>} />
            <Route path="/doctor/guide" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><Guide /></RoleGuard>} />
            <Route path="/doctor/patients" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><PatientsMedecin /></RoleGuard>} />
            <Route path="/doctor/consultations" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><DashboardMedecin /></RoleGuard>} />
            <Route path="/doctor/drafts" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><BrouillonsMedecin /></RoleGuard>} />
            <Route path="/doctor/prescriptions" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><PrescriptionsMedecin /></RoleGuard>} />
            <Route path="/doctor/exams" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><ExamensMedecin /></RoleGuard>} />
            <Route path="/doctor/appointments" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><RendezVousMedecin /></RoleGuard>} />
            <Route path="/doctor/hospitalizations" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><HospitalisationsMedecin /></RoleGuard>} />
            <Route path="/doctor/surgery" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><BlocOperatoireMedecin /></RoleGuard>} />
            <Route path="/doctor/messages" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><MessagesMedecin /></RoleGuard>} />
            <Route path="/doctor/profile" element={<RoleGuard requiredRoles={["PHYSICIAN"]}><ProfileMedecin /></RoleGuard>} />

            {/* Page Caissier */}
            <Route path="/caissier" element={<RoleGuard requiredRoles={["CASHIER"]}><DashboardCaissier /></RoleGuard>} />
            <Route path="/caissier/guide" element={<RoleGuard requiredRoles={["CASHIER"]}><Guide /></RoleGuard>} />
            <Route path="/caissier/messages" element={<RoleGuard requiredRoles={["CASHIER"]}><MessagesCaissier /></RoleGuard>} />
            <Route path="/caissier/facturation" element={<RoleGuard requiredRoles={["CASHIER"]}><FacturationCaissier /></RoleGuard>} />
            <Route path="/caissier/historique" element={<RoleGuard requiredRoles={["CASHIER"]}><HistoriqueCaissier /></RoleGuard>} />
            <Route path="/caissier/profile" element={<RoleGuard requiredRoles={["CASHIER"]}><ProfileCaissier /></RoleGuard>} />

            {/* Finance */}
            <Route path="/finance" element={<RoleGuard requiredRoles={["FINANCE"]}><DashboardFinance /></RoleGuard>} />
            <Route path="/finance/tresorerie" element={<RoleGuard requiredRoles={["FINANCE"]}><TresorerieFinance /></RoleGuard>} />
            <Route path="/finance/budgets" element={<RoleGuard requiredRoles={["FINANCE"]}><BudgetsFinance /></RoleGuard>} />
            <Route path="/finance/rapprochement-unites" element={<RoleGuard requiredRoles={["FINANCE"]}><RapprochementUnites /></RoleGuard>} />
            <Route path="/administration/rapprochement-unites" element={<RoleGuard requiredRoles={["ADMIN"]}><RapprochementUnites /></RoleGuard>} />
            <Route path="/finance/rh" element={<RoleGuard requiredRoles={["FINANCE"]}><RessourcesHumaines /></RoleGuard>} />
            <Route path="/administration/rh" element={<RoleGuard requiredRoles={["ADMIN"]}><RessourcesHumaines /></RoleGuard>} />
            <Route path="/administration/mesure" element={<RoleGuard requiredRoles={["ADMIN"]}><MesureProductivite /></RoleGuard>} />
            <Route path="/admin/mesure" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><MesureProductivite /></RoleGuard>} />
            <Route path="/admin/rh" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><RessourcesHumaines /></RoleGuard>} />
            <Route path="/prestations" element={<RoleGuard requiredRoles={["ADMIN", "MEDICAL_DIRECTOR", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "RADIOLOGIST", "LAB_MANAGER", "CASHIER", "RECEPTIONIST"]}><PrestationsTarifs /></RoleGuard>} />
            <Route path="/mon-espace-rh" element={<RoleGuard requiredRoles={["SUPER_ADMIN", "ADMIN", "FINANCE", "CASHIER", "RECEPTIONIST", "NURSE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "PARAMEDIC", "DIALYSIS_STAFF", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "PHARMACIST"]}><MonEspaceRH /></RoleGuard>} />
            <Route path="/finance/messages" element={<RoleGuard requiredRoles={["FINANCE"]}><MessagesFinance /></RoleGuard>} />
            <Route path="/finance/profile" element={<RoleGuard requiredRoles={["FINANCE"]}><ProfileFinance /></RoleGuard>} />

            {/* Radiologie */}
            <Route path="/radiologie" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><DashboardRadio /></RoleGuard>} />
            <Route path="/radiologie/file-attente" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><WaitingQueueRadio /></RoleGuard>} />
            <Route path="/radiologie/workflow" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><WorkflowRadio /></RoleGuard>} />
            <Route path="/radiologie/catalogue" element={<RoleGuard requiredRoles={["RADIOLOGIST"]}><CatalogueRadio /></RoleGuard>} />
            <Route path="/radiologie/equipements" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><EquipmentRadio /></RoleGuard>} />
            <Route path="/radiologie/planning" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><SchedulingRadio /></RoleGuard>} />
            <Route path="/radiologie/historique" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><HistoryRadio /></RoleGuard>} />
            <Route path="/radiologie/rapports" element={<RoleGuard requiredRoles={["RADIOLOGIST"]}><ReportsRadio /></RoleGuard>} />
            <Route path="/radiologie/messages" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><MessagesRadio /></RoleGuard>} />
            <Route path="/radiologie/techniciens" element={<RoleGuard requiredRoles={["RADIOLOGIST"]}><TechniciensRadio /></RoleGuard>} />
            <Route path="/radiologie/guide" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><Guide /></RoleGuard>} />
            <Route path="/radiologie/profile" element={<RoleGuard requiredRoles={["RADIOLOGIST", "RADIOLOGY_TECHNICIAN"]}><ProfileRadio /></RoleGuard>} />

            {/* Administration clinique */}
            <Route path="/administration" element={<RoleGuard requiredRoles={["ADMIN"]}><DashboardAdmin /></RoleGuard>} />
            <Route path="/administration/guide" element={<RoleGuard requiredRoles={["ADMIN"]}><Guide /></RoleGuard>} />
            <Route path="/administration/personnel" element={<RoleGuard requiredRoles={["ADMIN"]}><GestionPersAdmin /></RoleGuard>} />
            <Route path="/administration/services" element={<RoleGuard requiredRoles={["ADMIN"]}><GestionServAdmin /></RoleGuard>} />
            <Route path="/administration/departements" element={<RoleGuard requiredRoles={["ADMIN"]}><GestionDepartAdmin /></RoleGuard>} />
            <Route path="/administration/salles" element={<RoleGuard requiredRoles={["ADMIN"]}><GestionSalleAdmin /></RoleGuard>} />
            <Route path="/administration/messages" element={<RoleGuard requiredRoles={["ADMIN"]}><MessagesAdmin /></RoleGuard>} />
            <Route path="/administration/rapports" element={<RoleGuard requiredRoles={["ADMIN"]}><RapportAdmin /></RoleGuard>} />
            <Route path="/administration/stock" element={<RoleGuard requiredRoles={["ADMIN"]}><GestionStockAdmin /></RoleGuard>} />
            <Route path="/administration/identite" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN"]}><ClinicBrandingPage /></RoleGuard>} />
            <Route path="/administration/montres" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN"]}><LayerGuard layer="CONNECTED"><GestionMontresAulia /></LayerGuard></RoleGuard>} />
            <Route path="/administration/unites-soins" element={<RoleGuard requiredRoles={["ADMIN"]}><UnitesSoinsAdmin /></RoleGuard>} />
            <Route path="/chirurgie" element={<RoleGuard requiredRoles={["SURGEON", "PHYSICIAN"]}><EspaceChirurgie /></RoleGuard>} />
            <Route path="/sage-femme" element={<RoleGuard requiredRoles={["MIDWIFE", "PHYSICIAN", "NURSE"]}><EspaceSageFemme /></RoleGuard>} />
            <Route path="/ambulance" element={<RoleGuard requiredRoles={["PARAMEDIC", "NURSE", "PHYSICIAN"]}><EspaceAmbulance /></RoleGuard>} />
            <Route path="/regulation" element={<RoleGuard requiredRoles={["PARAMEDIC", "PHYSICIAN", "NURSE"]}><CentreRegulation /></RoleGuard>} />
            <Route path="/ma-liste" element={<RoleGuard requiredRoles={["NURSE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "PARAMEDIC", "DIALYSIS_STAFF"]}><MaListeDeTravail /></RoleGuard>} />
            <Route path="/caissier/caisse" element={<RoleGuard requiredRoles={["CASHIER"]}><MaCaisse /></RoleGuard>} />
            <Route path="/finance/caisse" element={<RoleGuard requiredRoles={["FINANCE", "ADMIN", "SUPER_ADMIN"]}><MaCaisse /></RoleGuard>} />
            <Route path="/morgue" element={<RoleGuard requiredRoles={["NURSE", "ADMIN", "SUPER_ADMIN", "RECEPTIONIST", "PHYSICIAN", "CASHIER", "FINANCE"]}><Morgue /></RoleGuard>} /><Route path="/registres" element={<RoleGuard requiredRoles={["PHARMACIST", "ANESTHESIOLOGIST", "NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "DIALYSIS_STAFF", "LAB_MANAGER", "LAB_TECHNICIAN", "MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"]}><Registres /></RoleGuard>} /><Route path="/pilotage" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR", "FINANCE", "NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "RECEPTIONIST"]}><Pilotage /></RoleGuard>} /><Route path="/finance/comptabilite" element={<RoleGuard requiredRoles={["FINANCE", "ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR"]}><Comptabilite /></RoleGuard>} /><Route path="/direction/snis" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR", "FINANCE"]}><RapportSnis /></RoleGuard>} /><Route path="/alerte-precoce" element={<RoleGuard requiredRoles={["NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"]}><AlertePrecoce /></RoleGuard>} /><Route path="/gardes" element={<RoleGuard requiredRoles={["MEDICAL_DIRECTOR", "SUPER_ADMIN", "ADMIN", "RECEPTIONIST", "NURSE", "PHYSICIAN", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "SURGEON", "ANESTHESIOLOGIST", "PHARMACIST", "CASHIER", "FINANCE", "PARAMEDIC", "DIALYSIS_STAFF", "MIDWIFE"]}><Gardes /></RoleGuard>} /><Route path="/pharmacie/circuit" element={<RoleGuard requiredRoles={["NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "DIALYSIS_STAFF", "PHARMACIST", "MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"]}><FluxPharmacie /></RoleGuard>} /><Route path="/finance/facture-normalisee" element={<RoleGuard requiredRoles={["CASHIER", "FINANCE", "ADMIN", "SUPER_ADMIN"]}><FactureNormalisee /></RoleGuard>} /><Route path="/documents-medicaux" element={<RoleGuard requiredRoles={["PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "NURSE", "MEDICAL_DIRECTOR", "RECEPTIONIST", "ADMIN", "SUPER_ADMIN"]}><DocumentsMedicaux /></RoleGuard>} /><Route path="/accueil-guichet" element={<RoleGuard requiredRoles={["RECEPTIONIST", "NURSE", "MIDWIFE", "ADMIN", "SUPER_ADMIN", "CASHIER", "PHYSICIAN", "SURGEON", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "PHARMACIST"]}><AccueilGuichet /></RoleGuard>} /><Route path="/qualite" element={<RoleGuard requiredRoles={["NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "DIALYSIS_STAFF", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "PHARMACIST", "MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"]}><Qualite /></RoleGuard>} /><Route path="/logistique" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR", "NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "DIALYSIS_STAFF", "PHARMACIST", "PARAMEDIC", "RECEPTIONIST", "CASHIER"]}><Logistique /></RoleGuard>} /><Route path="/banque-de-sang" element={<RoleGuard requiredRoles={["LAB_MANAGER", "LAB_TECHNICIAN", "NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MEDICAL_DIRECTOR"]}><BanqueDeSang /></RoleGuard>} /><Route path="/ambulance/suivi" element={<RoleGuard requiredRoles={["PARAMEDIC", "NURSE", "PHYSICIAN", "ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR", "CASHIER", "FINANCE"]}><SuiviAmbulance /></RoleGuard>} /><Route path="/pharmacie/inventaire" element={<RoleGuard requiredRoles={["PHARMACIST", "ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR"]}><InventairePharmacie /></RoleGuard>} /><Route path="/interoperabilite" element={<RoleGuard requiredRoles={["RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "LAB_TECHNICIAN", "LAB_MANAGER", "ADMIN", "SUPER_ADMIN"]}><Interoperabilite /></RoleGuard>} /><Route path="/finance/tiers-payant" element={<RoleGuard requiredRoles={["FINANCE", "ADMIN", "SUPER_ADMIN"]}><TiersPayant /></RoleGuard>} /><Route path="/securite-patient" element={<RoleGuard requiredRoles={["MEDICAL_DIRECTOR", "SUPER_ADMIN", "ADMIN", "RECEPTIONIST", "NURSE", "PHYSICIAN", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "SURGEON", "ANESTHESIOLOGIST", "PHARMACIST", "CASHIER", "FINANCE", "PARAMEDIC", "DIALYSIS_STAFF", "MIDWIFE"]}><SecuritePatient /></RoleGuard>} /><Route path="/microbiologie" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER", "PHYSICIAN", "SURGEON", "MEDICAL_DIRECTOR", "PHARMACIST"]}><Microbiologie /></RoleGuard>} /><Route path="/securite-compte" element={<RoleGuard requiredRoles={["MEDICAL_DIRECTOR", "SUPER_ADMIN", "ADMIN", "RECEPTIONIST", "NURSE", "PHYSICIAN", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "SURGEON", "ANESTHESIOLOGIST", "PHARMACIST", "CASHIER", "FINANCE", "PARAMEDIC", "DIALYSIS_STAFF", "MIDWIFE", "DEV"]}><SecuriteCompte /></RoleGuard>} /><Route path="/administration/messagerie" element={<RoleGuard requiredRoles={["ADMIN", "SUPER_ADMIN"]}><Messagerie /></RoleGuard>} />
            <Route path="/anesthesie" element={<RoleGuard requiredRoles={["ANESTHESIOLOGIST", "PHYSICIAN", "NURSE"]}><EspaceAnesthesie /></RoleGuard>} />
            <Route path="/unites" element={<RoleGuard requiredRoles={["NURSE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "PARAMEDIC", "DIALYSIS_STAFF", "RECEPTIONIST", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "PHARMACIST"]}><MesUnites /></RoleGuard>} />
            <Route path="/unites/:unitId" element={<RoleGuard requiredRoles={["NURSE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "PARAMEDIC", "DIALYSIS_STAFF", "RECEPTIONIST", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGIST", "RADIOLOGY_TECHNICIAN", "PHARMACIST"]}><UnitWorkspace /></RoleGuard>} />
            <Route path="/administration/profile" element={<RoleGuard requiredRoles={["ADMIN"]}><ProfilAdmin /></RoleGuard>} />

            {/* Pharmacie */}
            <Route path="/pharmacie" element={<RoleGuard requiredRoles={["PHARMACIST"]}><DashboardPharmacie /></RoleGuard>} />
            <Route path="/pharmacie/guide" element={<RoleGuard requiredRoles={["PHARMACIST"]}><Guide /></RoleGuard>} />
            <Route path="/pharmacie/delivrance" element={<RoleGuard requiredRoles={["PHARMACIST"]}><DelivrancePharmacie /></RoleGuard>} />
            <Route path="/pharmacie/historique" element={<RoleGuard requiredRoles={["PHARMACIST"]}><HistoriquePharmacie /></RoleGuard>} />
            <Route path="/pharmacie/stock" element={<RoleGuard requiredRoles={["PHARMACIST"]}><GestionStockPharmacie /></RoleGuard>} />
            <Route path="/pharmacie/messages" element={<RoleGuard requiredRoles={["PHARMACIST"]}><MessagesPharmacie /></RoleGuard>} />
            <Route path="/pharmacie/securite" element={<RoleGuard requiredRoles={["PHARMACIST", "PHYSICIAN"]}><SecuritePrescriptionPharmacie /></RoleGuard>} />
            <Route path="/pharmacie/profile" element={<RoleGuard requiredRoles={["PHARMACIST"]}><ProfilePharmacie /></RoleGuard>} />

            {/* Laboratoire */}
            <Route path="/laboratoire" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><DashboardLaboratoire /></RoleGuard>} />
            <Route path="/laboratoire/guide" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><Guide /></RoleGuard>} />
            <Route path="/laboratoire/activite" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><ActivityLab /></RoleGuard>} />
            <Route path="/laboratoire/validations" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><ValidationsLab /></RoleGuard>} />
            <Route path="/laboratoire/techniciens" element={<RoleGuard requiredRoles={["LAB_MANAGER"]}><TechniciensLab /></RoleGuard>} />
            <Route path="/laboratoire/catalogue" element={<RoleGuard requiredRoles={["LAB_MANAGER"]}><CatalogueLab /></RoleGuard>} />
            <Route path="/laboratoire/messages" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><MessagesLaboratoire /></RoleGuard>} />
            <Route path="/laboratoire/profile" element={<RoleGuard requiredRoles={["LAB_TECHNICIAN", "LAB_MANAGER"]}><ProfileLaboratoire /></RoleGuard>} />

            {/* Super Admin */}
            <Route path="/admin" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><DashboardSupAdmin /></RoleGuard>} />
            <Route path="/admin/messages" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><MessagesSupAdmin /></RoleGuard>} />
            <Route path="/admin/guide" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><Guide /></RoleGuard>} />
            <Route path="/admin/profile" element={<RoleGuard requiredRoles={["SUPER_ADMIN"]}><ProfileSupAdmin /></RoleGuard>} />
            <Route path="/admin/identite" element={<RoleGuard requiredRoles={["SUPER_ADMIN", "ADMIN"]}><ClinicBrandingPage /></RoleGuard>} />

            <Route path="/dev/couches" element={<RoleGuard requiredRoles={["DEV"]}><CoucheChoix /></RoleGuard>} />
            <Route path="/dev/modules" element={<RoleGuard requiredRoles={["DEV"]}><ModulesEtablissement /></RoleGuard>} />
            <Route path="/dev/console/:tab?" element={<RoleGuard requiredRoles={["DEV"]}><ConsoleDev /></RoleGuard>} />

          </Route>

          {/* Auth Layout */}
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/ecran-appel" element={<RoleGuard requiredRoles={["RECEPTIONIST", "NURSE", "MIDWIFE", "ADMIN", "SUPER_ADMIN", "CASHIER", "PHYSICIAN", "SURGEON", "LAB_TECHNICIAN", "LAB_MANAGER", "RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "PHARMACIST"]}><EcranAppel /></RoleGuard>} />

          {/* Fallback Route */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </Router>
    </>
  );
}

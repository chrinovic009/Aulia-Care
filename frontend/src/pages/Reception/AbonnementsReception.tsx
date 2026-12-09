import { useEffect, useMemo, useState } from "react";
import { Building2, FileText, Plus, RefreshCw, ShieldCheck, Users } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import RosterImportPanel from "./RosterImportPanel";
import { AdminPageShell, DataTable, Panel, StatCard, StatusBadge, formatDate, formatMoney } from "../Administration/adminUi";
import { ClientPagination, useClientPagination } from "../../components/common/ClientPagination";
import {
  SubscriptionCompany,
  SubscriptionEmployee,
  admitSubscriptionEmployee,
  createSubscriptionCompany,
  createSubscriptionEmployee,
  fetchAdmissibleSubscriptionEmployees,
  fetchSubscriptionCompanies,
  fetchSubscriptionCompany,
  generateMonthlySubscriptionInvoice,
  updateSubscriptionCompany,
} from "../../api/subscriptions";
import { tx, txn } from "../../i18n";

const statusTone = (status?: string) => {
  if (status === "ACTIVE" || status === "ISSUED") return "green" as const;
  if (status === "SUSPENDED" || status === "DRAFT") return "amber" as const;
  if (status === "INACTIVE" || status === "CANCELLED") return "red" as const;
  return "slate" as const;
};

const currentMonth = new Date().getMonth() + 1;
const currentYear = new Date().getFullYear();

const calculateAgeFromBirthDate = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  const monthDiff = today.getMonth() - date.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < date.getDate())) {
    age -= 1;
  }
  return age > 0 ? String(age) : "";
};

export default function AbonnementsReception() {
  const [companies, setCompanies] = useState<SubscriptionCompany[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [selectedCompany, setSelectedCompany] = useState<SubscriptionCompany | null>(null);
  const [admissibleEmployees, setAdmissibleEmployees] = useState<SubscriptionEmployee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [coverageChoice, setCoverageChoice] = useState(false);
  const [creditLimitChoice, setCreditLimitChoice] = useState("");
  const companyPagination = useClientPagination(companies, 10);
  const [companyForm, setCompanyForm] = useState({ name: "", legalName: "", contractNumber: "", phone: "", email: "", contactName: "", billingDay: "30", coversAllServices: false, creditLimit: "" });
  const [employeeForm, setEmployeeForm] = useState({ firstName: "", lastName: "", middleName: "", gender: "", profession: "", dateOfBirth: "", age: "", policyNumber: "", employeeNumber: "", phone: "", email: "" });
  const [admissionForm, setAdmissionForm] = useState({ consultationKind: "CONSULTATION_GENERALE", gender: "", dateOfBirth: "", phone: "", email: "", address: "", nationality: "", priority: "normal" });
  const [invoicePeriod, setInvoicePeriod] = useState({ month: String(currentMonth), year: String(currentYear) });

  const selectedEmployee = useMemo(
    () => admissibleEmployees.find((employee) => employee.id === selectedEmployeeId) || null,
    [admissibleEmployees, selectedEmployeeId],
  );

  const load = async (companyId = selectedCompanyId) => {
    const data = await fetchSubscriptionCompanies();
    setCompanies(data);
    const nextCompanyId = companyId || data[0]?.id || "";
    setSelectedCompanyId(nextCompanyId);
    if (nextCompanyId) {
      const details = await fetchSubscriptionCompany(nextCompanyId);
      setSelectedCompany(details);
      setCoverageChoice(details.coversAllServices === true);
      setCreditLimitChoice(details.creditLimit == null ? "" : String(details.creditLimit));
      const employees = await fetchAdmissibleSubscriptionEmployees(nextCompanyId);
      setAdmissibleEmployees(employees);
      setSelectedEmployeeId((current) => current || employees[0]?.id || "");
    } else {
      setSelectedCompany(null);
      setAdmissibleEmployees([]);
    }
  };

  useEffect(() => {
    load().catch((error) => setMessage(error instanceof Error ? error.message : "Impossible de charger les abonnements."));
  }, []);

  const saveCompany = async () => {
    setMessage(null);
    const created = await createSubscriptionCompany(companyForm);
    setCompanyForm({ name: "", legalName: "", contractNumber: "", phone: "", email: "", contactName: "", billingDay: "30", coversAllServices: false, creditLimit: "" });
    setMessage("Entreprise abonnée enregistrée.");
    await load(created.id);
  };

  const saveCoverage = async () => {
    if (!selectedCompanyId) return;
    setMessage(null);
    try {
      await updateSubscriptionCompany(selectedCompanyId, {
        coversAllServices: coverageChoice,
        creditLimit: creditLimitChoice.trim() || null,
      });
      await load(selectedCompanyId);
      setMessage("Politique de couverture enregistrée pour cette entreprise.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La politique de couverture n'a pas été enregistrée.");
    }
  };

  const saveEmployee = async () => {
    if (!selectedCompanyId) return;
    setMessage(null);
    await createSubscriptionEmployee(selectedCompanyId, { ...employeeForm, age: employeeForm.age ? Number(employeeForm.age) : undefined });
    setEmployeeForm({ firstName: "", lastName: "", middleName: "", gender: "", profession: "", dateOfBirth: "", age: "", policyNumber: "", employeeNumber: "", phone: "", email: "" });
    setMessage("Employé abonné ajouté à l'entreprise.");
    await load(selectedCompanyId);
  };

  const handleEmployeeDobChange = (value: string) => {
    const age = calculateAgeFromBirthDate(value);
    setEmployeeForm((current) => ({ ...current, dateOfBirth: value, age }));
  };

  const handleEmployeeAgeChange = (value: string) => {
    const digits = value.replace(/\D/g, "");
    setEmployeeForm((current) => ({ ...current, age: digits }));
  };

  const prepareEmployeeAdmission = (employee: SubscriptionEmployee) => {
    setSelectedEmployeeId(employee.id);
    setAdmissionForm((current) => ({
      ...current,
      gender: employee.gender || current.gender,
      dateOfBirth: employee.dateOfBirth ? employee.dateOfBirth.slice(0, 10) : current.dateOfBirth,
      phone: employee.phone || current.phone,
      email: employee.email || current.email,
    }));
  };

  const admitEmployee = async () => {
    if (!selectedEmployeeId) return;
    setMessage(null);
    await admitSubscriptionEmployee(selectedEmployeeId, admissionForm);
    setMessage("Admission abonnée créée. Le patient est orienté sans paiement immédiat et la dépense est ajoutée au relevé mensuel.");
    setAdmissionForm({ consultationKind: "CONSULTATION_GENERALE", gender: "", dateOfBirth: "", phone: "", email: "", address: "", nationality: "", priority: "normal" });
    await load(selectedCompanyId);
  };

  const generateInvoice = async () => {
    if (!selectedCompanyId) return;
    setMessage(null);
    await generateMonthlySubscriptionInvoice(selectedCompanyId, { month: Number(invoicePeriod.month), year: Number(invoicePeriod.year) });
    setMessage("Facture mensuelle générée et envoyée dans la facturation caisse.");
    await load(selectedCompanyId);
  };

  const metrics = useMemo(() => {
    const employees = companies.reduce((sum, company) => sum + (company.employees?.length || 0), 0);
    const active = companies.filter((company) => company.status === "ACTIVE").length;
    const pendingCharges = selectedCompany?.charges?.filter((charge) => charge.status === "PENDING_MONTHLY_INVOICE") || [];
    return {
      companies: companies.length,
      active,
      employees,
      pendingAmount: pendingCharges.reduce((sum, charge) => sum + Number(charge.amount || 0), 0),
    };
  }, [companies, selectedCompany]);

  return (
    <div>
      <PageMeta title={tx("Abonnements entreprises | Aulia Care")} description={tx("Gestion des entreprises abonnées, employés et factures mensuelles.")} />
      <PageBreadcrumb pageTitle={tx("Abonnements entreprises")} />
      <AdminPageShell
        title={tx("Abonnements entreprises")}
        subtitle={tx("Enregistrez les sociétés abonnées, leurs employés couverts, les admissions sans paiement immédiat et les factures mensuelles consolidées.")}
        actions={<button onClick={() => load()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"><RefreshCw size={16} /> {tx("Actualiser")}</button>}
      >
        {message && <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">{txn(message)}</div>}

        <div className="grid gap-4 md:grid-cols-4">
          <StatCard icon={<Building2 size={18} />} label={tx("Entreprises")} value={metrics.companies} tone="blue" />
          <StatCard icon={<ShieldCheck size={18} />} label={tx("Actives")} value={metrics.active} tone="green" />
          <StatCard icon={<Users size={18} />} label={tx("Employés")} value={metrics.employees} tone="slate" />
          <StatCard icon={<FileText size={18} />} label={tx("À facturer")} value={formatMoney(metrics.pendingAmount)} tone="amber" />
        </div>

        <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
          <div className="space-y-6">
            <Panel title={tx("Nouvelle entreprise")} subtitle={tx("Contrat, contact et paramètres de facturation mensuelle.")}>
              <div className="grid gap-3">
                <Input label={tx("Nom commercial")} value={companyForm.name} onChange={(value) => setCompanyForm((current) => ({ ...current, name: value }))} />
                <Input label={tx("Raison sociale")} value={companyForm.legalName} onChange={(value) => setCompanyForm((current) => ({ ...current, legalName: value }))} />
                <Input label={tx("N° contrat")} value={companyForm.contractNumber} onChange={(value) => setCompanyForm((current) => ({ ...current, contractNumber: value }))} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label={tx("Téléphone")} value={companyForm.phone} onChange={(value) => setCompanyForm((current) => ({ ...current, phone: value }))} />
                  <Input label={tx("Email")} value={companyForm.email} onChange={(value) => setCompanyForm((current) => ({ ...current, email: value }))} />
                </div>
                <Input label={tx("Contact responsable")} value={companyForm.contactName} onChange={(value) => setCompanyForm((current) => ({ ...current, contactName: value }))} />
                <Input label={tx("Délai de paiement (jours)")} type="number" value={companyForm.billingDay} onChange={(value) => setCompanyForm((current) => ({ ...current, billingDay: value }))} />
                <Input label={tx("Plafond de crédit CDF (vide = sans plafond)")} type="number" value={companyForm.creditLimit} onChange={(value) => setCompanyForm((current) => ({ ...current, creditLimit: value }))} />
                <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={companyForm.coversAllServices} onChange={(event) => setCompanyForm((current) => ({ ...current, coversAllServices: event.target.checked }))} />
                  {tx("Le contrat couvre toutes les prestations Core. Sinon, chaque prestation suit le circuit de paiement particulier.")}
                </label>
                <button onClick={saveCompany} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white"><Plus size={16} /> {tx("Enregistrer l'entreprise")}</button>
              </div>
            </Panel>

            <Panel title={tx("Entreprises enregistrées")}>
              <div className="space-y-2">
                {companyPagination.pageItems.map((company) => (
                  <button key={company.id} onClick={() => load(company.id)} className={`w-full rounded-lg border p-3 text-left transition ${selectedCompanyId === company.id ? "border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30" : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950"}`}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{txn(company.name)}</p>
                      <StatusBadge label={txn(company.status)} tone={statusTone(company.status)} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{txn(company.contractNumber) || tx("Contrat non renseigné")} - {company.employees?.length || 0} {tx("employé(s)")}</p>
                  </button>
                ))}
              </div>
              <ClientPagination
                page={companyPagination.page}
                totalItems={companies.length}
                totalPages={companyPagination.totalPages}
                onPageChange={companyPagination.setPage}
                label={tx("entreprises")}
              />
            </Panel>
          </div>

          <div className="space-y-6">
            {selectedCompany && <Panel title={tx("Couverture du contrat")} subtitle={tx("La prise en charge directe nécessite une autorisation explicite ; les anciens contrats restent non couverts jusqu'à validation.")}>
              <div className="grid gap-3">
                <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={coverageChoice} onChange={(event) => setCoverageChoice(event.target.checked)} />
                  {tx("Couverture globale des prestations Core de cette entreprise")}
                </label>
                <Input label={tx("Plafond de crédit CDF (vide = sans plafond)")} type="number" value={creditLimitChoice} onChange={setCreditLimitChoice} />
                <button onClick={saveCoverage} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">{tx("Enregistrer la politique de couverture")}</button>
              </div>
            </Panel>}
            {selectedCompany && <RosterImportPanel key={selectedCompany.id} companyId={selectedCompany.id} companyName={selectedCompany.name} lastPeriod={selectedCompany.rosterPeriod} onApplied={() => void load(selectedCompany.id)} />}
            <Panel title={tx("Employés de l'entreprise")} subtitle={tx("Pré-enregistrez les agents couverts avant leur première admission.")}>
              <div className="mb-5 grid gap-3 lg:grid-cols-4">
                <Input label={tx("Prénom")} value={employeeForm.firstName} onChange={(value) => setEmployeeForm((current) => ({ ...current, firstName: value }))} />
                <Input label={tx("Nom")} value={employeeForm.lastName} onChange={(value) => setEmployeeForm((current) => ({ ...current, lastName: value }))} />
                <Input label={tx("Postnom")} value={employeeForm.middleName} onChange={(value) => setEmployeeForm((current) => ({ ...current, middleName: value }))} />
                <Select label={tx("Sexe")} value={employeeForm.gender} onChange={(value) => setEmployeeForm((current) => ({ ...current, gender: value }))} options={[["", "À compléter"], ["M", "Masculin"], ["F", "Féminin"]]} />
                <Input label={tx("Date de naissance")} type="date" value={employeeForm.dateOfBirth} onChange={handleEmployeeDobChange} />
                <Input label={tx("Âge")} type="text" value={employeeForm.age ? `${employeeForm.age} ans` : ""} onChange={handleEmployeeAgeChange} />
                <Input label={tx("Profession")} value={employeeForm.profession} onChange={(value) => setEmployeeForm((current) => ({ ...current, profession: value }))} />
                <Input label={tx("N° police")} value={employeeForm.policyNumber} onChange={(value) => setEmployeeForm((current) => ({ ...current, policyNumber: value }))} />
                <Input label={tx("Matricule")} value={employeeForm.employeeNumber} onChange={(value) => setEmployeeForm((current) => ({ ...current, employeeNumber: value }))} />
                <Input label={tx("Téléphone")} value={employeeForm.phone} onChange={(value) => setEmployeeForm((current) => ({ ...current, phone: value }))} />
                <Input label={tx("Email")} value={employeeForm.email} onChange={(value) => setEmployeeForm((current) => ({ ...current, email: value }))} />
                <button onClick={saveEmployee} className="self-end rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white">{tx("Ajouter l'employé")}</button>
              </div>

              <DataTable
                headers={["Employé", "Police", "Profession", "Statut", "Action"]}
                rows={(selectedCompany?.employees || []).map((employee) => [
                  `${employee.firstName} ${employee.lastName}`,
                  employee.policyNumber,
                  employee.profession || "-",
                  <StatusBadge label={employee.patientId ? tx("Fiche créée") : txn(employee.status)} tone={employee.patientId ? "blue" : statusTone(employee.status)} />,
                  employee.patientId ? "Déjà admis" : <button onClick={() => prepareEmployeeAdmission(employee)} className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700">{tx("Préparer admission")}</button>,
                ])}
              />
            </Panel>

            <Panel title={tx("Admission d'un abonné")} subtitle={tx("Seuls les employés sans fiche patient sont admissibles. Les données déjà connues sont reprises automatiquement.")}>
              <div className="grid gap-3 lg:grid-cols-3">
                <Select label={tx("Employé admissible")} value={selectedEmployeeId} onChange={setSelectedEmployeeId} options={admissibleEmployees.map((employee) => [employee.id, `${employee.firstName} ${employee.lastName} - ${employee.policyNumber}`])} />
                <Select label={tx("Type de consultation")} value={admissionForm.consultationKind} onChange={(value) => setAdmissionForm((current) => ({ ...current, consultationKind: value }))} options={[["CONSULTATION_GENERALE", "Consultation générale"], ["CONSULTATION_SPECIALISTE", "Consultation spécialiste"]]} />
                <Select label={tx("Priorité")} value={admissionForm.priority} onChange={(value) => setAdmissionForm((current) => ({ ...current, priority: value }))} options={[["normal", "Normale"], ["prioritaire", "Prioritaire"], ["urgent", "Urgente"]]} />
                <Input label={tx("Sexe")} value={admissionForm.gender || selectedEmployee?.gender || ""} onChange={(value) => setAdmissionForm((current) => ({ ...current, gender: value }))} />
                <Input label={tx("Date de naissance")} type="date" value={admissionForm.dateOfBirth || selectedEmployee?.dateOfBirth?.slice(0, 10) || ""} onChange={(value) => setAdmissionForm((current) => ({ ...current, dateOfBirth: value }))} />
                <Input label={tx("Téléphone")} value={admissionForm.phone || selectedEmployee?.phone || ""} onChange={(value) => setAdmissionForm((current) => ({ ...current, phone: value }))} />
                <Input label={tx("Email")} value={admissionForm.email || selectedEmployee?.email || ""} onChange={(value) => setAdmissionForm((current) => ({ ...current, email: value }))} />
                <Input label={tx("Adresse")} value={admissionForm.address} onChange={(value) => setAdmissionForm((current) => ({ ...current, address: value }))} />
                <Input label={tx("Nationalité")} value={admissionForm.nationality} onChange={(value) => setAdmissionForm((current) => ({ ...current, nationality: value }))} />
              </div>
              <button onClick={admitEmployee} disabled={!selectedEmployeeId} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:bg-slate-300">
                {tx("Créer l'admission abonnée")}
              </button>
            </Panel>

            <Panel title={tx("Dépenses et facture mensuelle")} subtitle={tx("Toutes les dépenses du mois sont consolidées dans une facture entreprise.")}>
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <Input label={tx("Mois")} type="number" value={invoicePeriod.month} onChange={(value) => setInvoicePeriod((current) => ({ ...current, month: value }))} />
                <Input label={tx("Année")} type="number" value={invoicePeriod.year} onChange={(value) => setInvoicePeriod((current) => ({ ...current, year: value }))} />
                <button onClick={generateInvoice} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">{tx("Générer la facture")}</button>
              </div>
              <DataTable
                headers={["Date", "Employé", "Service", "Montant", "Statut"]}
                rows={(selectedCompany?.charges || []).map((charge) => [
                  formatDate(charge.serviceDate),
                  charge.employee ? `${charge.employee.firstName} ${charge.employee.lastName}` : charge.patient ? `${charge.patient.firstName || ""} ${charge.patient.lastName || ""}` : "-",
                  charge.label,
                  formatMoney(charge.amount),
                  <StatusBadge label={txn(charge.status)} tone={charge.status === "INVOICED" ? "green" : "amber"} />,
                ])}
              />
            </Panel>
          </div>
        </div>
      </AdminPageShell>
    </div>
  );
}

function Input({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{txn(label)}</span>
      <input value={value} type={type} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
    </label>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{txn(label)}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
        <option value="">{tx("Sélectionner")}</option>
        {options.map(([key, label]) => <option key={key} value={key}>{txn(label)}</option>)}
      </select>
    </label>
  );
}

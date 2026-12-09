import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { createPatientAdmission, findPatientByEmail, findPatientByPhone, searchPatients, fetchServices, fetchPatientsFromDatabase } from "../../api/reception";
import { admitSubscriptionEmployee, fetchAdmissibleSubscriptionEmployees, fetchSubscriptionCompanies, SubscriptionCompany, SubscriptionEmployee } from "../../api/subscriptions";
import { showActionFeedback } from "../../components/common/ActionFeedbackProvider";
import { apiFetch } from "../../config/api";
import { tx, txn } from "../../i18n";

type ModalStep = null | "success";

const relationOptions = [
  "parent",
  "enfant",
  "frère",
  "sœur",
  "ami(e)",
  "tante",
  "oncle",
  "grand-parent",
  "époux",
  "épouse",
  "collègue",
];

// Les types de consultation et tarifs sont récupérés depuis les services/tarifs en base

const EMAIL_DOMAINS = ["@gmail.com", "@outlook.com", "@hotmail.com", "@yahoo.com"];

const dateTimeLocalValue = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

const normalizeEmailLocalPart = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "");

const normalizeServiceName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const getActiveServicePrice = (service: any) => {
  if (!service?.tarifs || !Array.isArray(service.tarifs)) return 0;
  const activeTarif = service.tarifs.find((tarif: any) => tarif?.actif !== false) || service.tarifs[0];
  return Number(activeTarif?.prix || 0);
};

const isReceptionAdmissionFee = (service: any) => {
  const name = normalizeServiceName(service?.name || "");
  return name.includes("consultation generale - reception") || name.includes("consultation specialiste - reception");
};

const consultationKindFromFee = (service: any) =>
  normalizeServiceName(service?.name || "").includes("special") ? "CONSULTATION_SPECIALISTE" : "CONSULTATION_GENERALE";

const isAdministrativeService = (service: any) => {
  if (isReceptionAdmissionFee(service)) return false;
  const normalizedName = normalizeServiceName(service.name || "");
  const normalizedDepartment = normalizeServiceName(service.department?.name || "");
  return [
    "reception",
    "réception",
    "caisse",
    "cashier",
    "administration",
    "secretariat",
    "secrétariat",
    "comptabilité",
    "gestion",
  ].some((keyword) => normalizedName.includes(keyword) || normalizedDepartment.includes(keyword));
};

const LABORATORY_KEYWORD_REGEX = /laboratoire|laboratory|labo|biologie|radiologie|imagerie|echographie|scanner|irm|mammographie|analyse|analyse de laboratoire|examen de laboratoire|examens de laboratoire|biochimie/;

const isLaboratoryService = (service: any) => {
  const normalizedName = normalizeServiceName(service.name || "");
  const normalizedDepartment = normalizeServiceName(service.department?.name || "");
  return LABORATORY_KEYWORD_REGEX.test(normalizedName) || LABORATORY_KEYWORD_REGEX.test(normalizedDepartment);
};

const findLaboratoryResponsibleService = (services: any[]) => {
  const normalized = (value: string) => normalizeServiceName(value || "");
  const candidateByName = services.find((service: any) => service.responsables?.length && /laboratoire/.test(normalized(service.name)));
  if (candidateByName) return candidateByName;
  const candidateByDepartment = services.find((service: any) => service.responsables?.length && /laboratoire/.test(normalized(service.department?.name)));
  if (candidateByDepartment) return candidateByDepartment;
  return services.find((service: any) => service.responsables?.length && isLaboratoryService(service));
};

const latestNurseOrientation = (patient: any) => {
  const details = patient?.medicalHistories?.[0]?.details;
  try {
    const parsed = typeof details === "string" ? JSON.parse(details) : details;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const Admission: React.FC = () => {
  const navigate = useNavigate();
  const [emailDomain, setEmailDomain] = useState("@gmail.com");
  
  // Type de consultation choisi (stocke l'id du service de consultation)
  const [consultationType, setConsultationType] = useState<string>("");
  // Services with nobody on duty are never proposed as a destination.
  const [serviceStaffing, setServiceStaffing] = useState<Record<string, { available: boolean; reason: string | null; address?: string | null }>>({});
  const [consultationTypes, setConsultationTypes] = useState<Array<{ id: string; label: string; price: number }>>([]);

  const [form, setForm] = useState<any>({
    admissionMode: "ORDINARY",
    category: "P",
    name: "",
    gender: "F",
    dob: "",
    phone: "",
    email: "",
    address: "",
    profession: "",
    nationality: "Congolaise",
    dossierNumber: `D-${Date.now().toString().slice(-6)}`,
    admissionType: "Consultation",
    arrival: dateTimeLocalValue(),
    receptionist: "",
    serviceId: "",
    doctor: "",
    priority: "Normal",
    insurance: { company: "", policy: "", coverageType: "", coveragePct: 0, photo: null, pdf: null },
    contacts: [] as any[],
    allergies: [] as string[],
    documents: [] as any[],
    amountDue: 0, // Tarif initial en CDF, sera mis à jour depuis la base
    paymentRequestId: "",
    voucherNumber: "",
    voucherIssuer: "",
    voucherNotes: "",
  });

  const [existingPatient, setExistingPatient] = useState<any>(null);
  const { currentUser } = useAuth();
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [professionSuggestions, setProfessionSuggestions] = useState<string[]>([]);
  const [phoneMatchPatient, setPhoneMatchPatient] = useState<any>(null);
  const [emailMatchPatient, setEmailMatchPatient] = useState<any>(null);
  const [servicesList, setServicesList] = useState<any[]>([]);
  const [modalStep, setModalStep] = useState<ModalStep>(null);
  const [subscriptionCompanies, setSubscriptionCompanies] = useState<SubscriptionCompany[]>([]);
  const [admissibleEmployees, setAdmissibleEmployees] = useState<SubscriptionEmployee[]>([]);
  const [subscriptionCompanyId, setSubscriptionCompanyId] = useState("");
  const [subscriptionEmployeeId, setSubscriptionEmployeeId] = useState("");

  // Met à jour le tarif de la consultation sélectionnée dans le formulaire
  useEffect(() => {
    if (!consultationType) return;
    const sel = consultationTypes.find((c) => c.id === consultationType);
    if (sel) {
      setForm((f: any) => ({ ...f, amountDue: Number(sel.price || 0) }));
    }
  }, [consultationType, consultationTypes]);

  const selectedService = useMemo(() => servicesList.find((s) => s.id === form.serviceId), [servicesList, form.serviceId]);
  const selectedSubscriptionCompany = useMemo(() => subscriptionCompanies.find((company) => company.id === subscriptionCompanyId) || null, [subscriptionCompanies, subscriptionCompanyId]);
  const selectedSubscriptionEmployee = useMemo(
    () => admissibleEmployees.find((employee) => employee.id === subscriptionEmployeeId) || null,
    [admissibleEmployees, subscriptionEmployeeId],
  );
  const subscriberIdentityIsSelected = form.category === "S" && Boolean(selectedSubscriptionEmployee);
  const selectedServicePrice = useMemo(() => getActiveServicePrice(selectedService), [selectedService]);
  const effectiveAmountDue = useMemo(() => {
    if (form.admissionMode === "PARAMEDICAL_VOUCHER") {
      return selectedServicePrice > 0 ? selectedServicePrice : Number(form.amountDue || 0);
    }
    const selectedConsultation = consultationTypes.find((c) => c.id === consultationType);
    if (selectedConsultation && Number(selectedConsultation.price || 0) > 0) {
      return Number(selectedConsultation.price || 0);
    }
    if (selectedServicePrice > 0) {
      return selectedServicePrice;
    }
    return Number(form.amountDue || 0);
  }, [form.admissionMode, consultationType, consultationTypes, selectedServicePrice, form.amountDue]);
  const admissionServices = useMemo(() => servicesList.filter((service) => !isAdministrativeService(service)), [servicesList]);
  const paramedicalAdmissionServices = useMemo(
    () => admissionServices.filter((service: any) => service.isParamedical === true),
    [admissionServices],
  );
  const labServiceResponsables = useMemo(() => {
    const labService = findLaboratoryResponsibleService(servicesList);
    return labService?.responsables || [];
  }, [servicesList]);
  const orientationResponsables = useMemo(() => {
    const svc = servicesList.find((s) => s.id === form.serviceId);
    if (!svc) return [];
    if (isLaboratoryService(svc)) {
      return labServiceResponsables.length ? labServiceResponsables : svc?.responsables || [];
    }
    return svc?.responsables || [];
  }, [form.serviceId, servicesList, labServiceResponsables]);

  const age = useMemo(() => {
    if (!form.dob) return "";
    const diff = Date.now() - new Date(form.dob).getTime();
    return Math.floor(diff / (1000 * 60 * 60 * 24 * 365));
  }, [form.dob]);

  useEffect(() => {
    (async () => {
      try {
        if (currentUser) {
          const name = currentUser.firstName ? `${currentUser.firstName} ${currentUser.lastName || ""}`.trim() : currentUser.displayName || currentUser.username || "Réceptionniste";
          setForm((f: any) => ({ ...f, receptionist: name }));

          try {
            const patients = await fetchPatientsFromDatabase();
            const position = (patients?.length || 0) + 1;
            const year = new Date().getFullYear();
            const firstInitial = (currentUser.firstName || name || "R")[0] || "R";
            const dossier = `AU-${firstInitial}${position}${year}`;
            setForm((f: any) => ({ ...f, dossierNumber: dossier }));
          } catch (e) {
            // fallback
          }
        }
      } catch (e) {}
    })();

    const timeout = setTimeout(async () => {
      const nameSearch = form.name.trim();
      if (nameSearch.length >= 2) {
        const founds = await searchPatients(form.name);
        setSuggestions(founds || []);
      } else {
        setSuggestions([]);
      }

      if (form.phone && form.phone.trim().length >= 6) {
        const foundPhone = await findPatientByPhone(form.phone);
        setPhoneMatchPatient(foundPhone || null);
      } else {
        setPhoneMatchPatient(null);
      }

      if (form.email && form.email.trim().length >= 5) {
        const foundEmail = await findPatientByEmail(form.email);
        setEmailMatchPatient(foundEmail || null);
      } else {
        setEmailMatchPatient(null);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [form.name, form.phone, form.email]);

  const PROFESSIONS = [
    'Infirmier', 'Médecin', 'Secrétaire', 'Enseignant', 'Ingénieur', 'Étudiant', 'Commerçant', 'Retraité', 'Artisan', 'Conducteur',
    'Agriculteur', 'Cadre', 'Technicien', 'Pharmacien', 'Laborantin', 'Infirmière', 'Sage-femme', 'Architecte', 'Banquier', 'Avocat',
    'Informaticien', 'Elève', 'Etudiant', 'Babysitter', 'Fonctionnaire de l\'Etat', 'Chauffeur', 'Journaliste', 'Photographe', 'Artiste',
    'Musicien', 'Danseur', 'Athlète', 'Coach sportif', 'Directeur', 'retraité', 'Chef d\'entreprise', 'Entrepreneur', 'Consultant',
    'Conseiller', 'Psychologue', 'Sociologue', 'Chercheur', 'Professeur', 'boulanger', 'boucher', 'pâtissier', 'coiffeur', 
    'esthéticienne', 'plombier', 'électricien', 'menuisier', 'peintre', 'chauffagiste', 'artiste', 'sculpteur', 'peintre en bâtiment',
    'designer', 'graphiste', 'web designer', 'développeur web', 'développeur mobile', 'freelance', 'consultant en informatique', 
    'consultant en marketing', 'consultant en communication', 'consultant en ressources humaines', 'consultant en finance', 
    'consultant en stratégie', 'consultant en management', 'consultant en organisation', 'Soldier', 'Militaire', 'Policier',
    'Gendarme', 'Pompier', 'Agent de sécurité', 'Agent de police', 'Officier de police',
  ];

  useEffect(() => {
    const q = (form.profession || '').trim();
    if (q.length >= 2) {
      const found = PROFESSIONS.filter((p) => p.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
      setProfessionSuggestions(found);
    } else {
      setProfessionSuggestions([]);
    }
  }, [form.profession]);

  useEffect(() => {
    fetchSubscriptionCompanies()
      .then((companies) => setSubscriptionCompanies(companies.filter((company) => company.status === "ACTIVE")))
      .catch(() => setSubscriptionCompanies([]));
  }, []);

  useEffect(() => {
    if (form.category !== "S" || !subscriptionCompanyId) {
      setAdmissibleEmployees([]);
      setSubscriptionEmployeeId("");
      return;
    }
    fetchAdmissibleSubscriptionEmployees(subscriptionCompanyId)
      .then((employees) => {
        setAdmissibleEmployees(employees);
        // An admission is a deliberate choice: never silently admit the first
        // employee returned by the API.
        setSubscriptionEmployeeId("");
      })
      .catch(() => { setAdmissibleEmployees([]); setSubscriptionEmployeeId(""); });
  }, [form.category, subscriptionCompanyId]);

  useEffect(() => {
    if (form.category !== "S" || !selectedSubscriptionEmployee) return;

    const employee = selectedSubscriptionEmployee;
    const fullName = [employee.lastName, employee.middleName, employee.firstName]
      .filter(Boolean)
      .join(" ");

    // The selected subscription employee is the source displayed to the
    // receptionist. The backend still resolves this employee itself from its
    // tenant-scoped id when the admission is saved.
    setForm((current: any) => ({
      ...current,
      name: fullName,
      gender: employee.gender || current.gender,
      dob: employee.dateOfBirth ? employee.dateOfBirth.slice(0, 10) : current.dob,
      phone: employee.phone || current.phone,
      email: employee.email || current.email,
      address: employee.address || current.address,
      profession: employee.profession || current.profession,
      nationality: employee.nationality || current.nationality,
      insurance: {
        ...current.insurance,
        company: selectedSubscriptionCompany?.name || current.insurance.company,
        policy: employee.policyNumber || current.insurance.policy,
      },
    }));
  }, [form.category, selectedSubscriptionCompany?.name, selectedSubscriptionEmployee]);

  useEffect(() => {
    (async () => {
      try {
        const svcs = await fetchServices();
        apiFetch<Array<{ id: string; available: boolean; reason: string | null; address?: string | null }>>("/staffing/services")
          .then((rows) => setServiceStaffing(Object.fromEntries(rows.map((row) => [row.id, { available: row.available, reason: row.reason, address: row.address }]))))
          .catch(() => setServiceStaffing({}));
        const patientServices = (svcs || []).filter((service: any) => !isAdministrativeService(service));
        setServicesList(patientServices);
        if (patientServices.length > 0 && !form.serviceId) {
          setForm((f: any) => ({ ...f, serviceId: patientServices[0].id }));
        }

        // Only the two reception-configured admission fees are eligible here.
        // Clinical/paramedical services are selected exclusively for vouchers.
        try {
          const consultations = (patientServices || [])
            .filter((s: any) => isReceptionAdmissionFee(s))
            .map((s: any) => ({ id: s.id, label: s.name, price: getActiveServicePrice(s) }));
          setConsultationTypes(consultations);
          if (consultations.length > 0 && !consultationType) {
            setConsultationType(consultations[0].id);
            setForm((f: any) => ({ ...f, amountDue: Number(consultations[0].price || 0) }));
          } else if (!consultationType && patientServices.length > 0) {
            const defaultServicePrice = getActiveServicePrice(patientServices[0]);
            if (defaultServicePrice > 0) {
              setForm((f: any) => ({ ...f, amountDue: defaultServicePrice }));
            }
          }
        } catch (e) {
          // ignore
        }
      } catch (e) {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    if (form.admissionMode === "PARAMEDICAL_VOUCHER") return;
    const selectedConsultation = consultationTypes.find((c) => c.id === consultationType);
    const targetPrice = selectedConsultation ? Number(selectedConsultation.price || 0) : selectedServicePrice;

    if (targetPrice > 0 && targetPrice !== form.amountDue) {
      setForm((f: any) => ({ ...f, amountDue: targetPrice }));
    }
  }, [form.admissionMode, consultationType, consultationTypes, selectedServicePrice, form.amountDue]);

  useEffect(() => {
    if (form.admissionMode !== "PARAMEDICAL_VOUCHER") return;
    if (!form.serviceId) return;
    if (selectedServicePrice > 0 && selectedServicePrice !== form.amountDue) {
      setForm((f: any) => ({ ...f, amountDue: selectedServicePrice }));
    }
  }, [form.admissionMode, form.serviceId, selectedServicePrice, form.amountDue]);

  const updateContact = (i: number, key: string, value: any) => {
    setForm((f: any) => ({ ...f, contacts: (f.contacts || []).map((c: any, idx: number) => (idx === i ? { ...c, [key]: value } : c)) }));
  };

  const addContact = () => {
    setForm((f: any) => ({
      ...f,
      contacts: [
        ...(f.contacts || []),
        { name: "", relation: "", phone: "", address: "" },
      ],
    }));
  };

  const resetForm = () => {
    setExistingPatient(null);
    setPhoneMatchPatient(null);
    setEmailMatchPatient(null);
    setModalStep(null);
    setSubscriptionCompanyId("");
    setSubscriptionEmployeeId("");
    setAdmissibleEmployees([]);
    setConsultationType(consultationTypes[0]?.id || "");
    setForm({
      admissionMode: "ORDINARY",
      category: "P",
      name: "",
      gender: "F",
      dob: "",
      phone: "",
      email: "",
      address: "",
      profession: "",
      nationality: "Congolaise",
      dossierNumber: `D-${Date.now().toString().slice(-6)}`,
      admissionType: "Consultation",
      arrival: dateTimeLocalValue(),
      receptionist: currentUser?.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : currentUser?.displayName || currentUser?.username || "Réceptionniste",
      serviceId: admissionServices[0]?.id || servicesList[0]?.id || '',
      doctor: '',
      priority: "Normal",
      insurance: { company: "", policy: "", coverageType: "", coveragePct: 0, photo: null, pdf: null },
      contacts: [],
      allergies: [],
      documents: [],
      amountDue: consultationTypes[0]?.price || 0,
      voucherNumber: "",
      voucherIssuer: "",
      voucherNotes: "",
    });
  };

  const conflictPatient = existingPatient || phoneMatchPatient || emailMatchPatient;
  const contactMatchPatient = phoneMatchPatient || emailMatchPatient;

  const splitFullName = (value: string) => {
    const parts = value.trim().split(/\s+/).filter(Boolean);
    return {
      firstName: parts[0] || '',
      lastName: parts.length > 1 ? parts.slice(-1).join(' ') : parts[0] || '',
    };
  };

  const emailLocalPart = useMemo(() => {
    const currentEmail = form.email || "";
    const atIndex = currentEmail.indexOf("@");
    return atIndex >= 0 ? currentEmail.slice(0, atIndex) : currentEmail;
  }, [form.email]);

  const updateEmailFromParts = (localPart: string, domain = emailDomain) => {
    const cleanLocal = normalizeEmailLocalPart(localPart);
    setForm((current: any) => ({
      ...current,
      email: cleanLocal ? `${cleanLocal}${domain}` : "",
    }));
  };

  const handleSaveClick = async () => {
    const isVoucherAdmission = form.admissionMode === "PARAMEDICAL_VOUCHER";
    if (form.category === "S") {
      if (!subscriptionCompanies.length) {
        showActionFeedback({ kind: "warning", title: "Aucune entreprise disponible", message: "Créez d’abord une entreprise abonnée puis ajoutez ses employés dans Abonnements entreprises." });
        return;
      }
      if (!subscriptionCompanyId || !admissibleEmployees.length || !subscriptionEmployeeId) {
        showActionFeedback({ kind: "warning", title: "Employé abonné requis", message: selectedSubscriptionCompany ? "Ajoutez ou sélectionnez d’abord un employé actif de cette entreprise avant son admission." : "Choisissez d’abord une entreprise abonnée." });
        return;
      }
      try {
        await admitSubscriptionEmployee(subscriptionEmployeeId, {
          consultationKind: consultationKindFromFee(consultationTypes.find((item) => item.id === consultationType)),
          gender: form.gender,
          dateOfBirth: form.dob,
          phone: form.phone,
          email: form.email,
          address: form.address,
          nationality: form.nationality,
          priority: form.priority,
        });
        setModalStep('success');
        return;
      } catch (error) {
        showActionFeedback({ kind: "error", title: "Admission abonnée non enregistrée", message: error instanceof Error ? error.message : "Le serveur a refusé l’admission de l’employé abonné." });
        return;
      }
    }
    if (!isVoucherAdmission && !consultationType) {
      window.alert(tx("Configurez puis choisissez un tarif de fiche d’admission généraliste ou spécialiste avant de poursuivre."));
      return;
    }
    if (isVoucherAdmission && !paramedicalAdmissionServices.some((service) => service.id === form.serviceId)) {
      window.alert(tx("Choisissez le service paramédical actif indiqué sur le bon avant d'enregistrer l'admission."));
      return;
    }
    if (!isVoucherAdmission && !existingPatient && conflictPatient) {
      window.alert(tx(`Un patient existe déjà avec le même nom, téléphone ou email. Vérifiez son dossier avant de créer une admission.`));
      return;
    }

    try {
      const { firstName, lastName } = splitFullName(form.name);
      const safeFirstName = firstName || "Patient";
      const safeLastName = lastName || form.voucherNumber || "Externe";
      const finalEmail = form.email?.trim() || undefined;
      const familyContacts = (form.contacts || []).filter((contact: any) =>
        contact && (contact.name || contact.relation || contact.phone || contact.address)
      );

      const result = await createPatientAdmission({
        existingPatientId: existingPatient?.id || undefined,
        firstName: safeFirstName,
        lastName: safeLastName,
        gender: form.gender || "O",
        dateOfBirth: form.dob || "1900-01-01",
        profession: form.profession,
        familyContacts,
        phone: form.phone,
        email: finalEmail,
        address: form.address,
        nationality: form.nationality,
        insuranceProvider: form.insurance.company,
        insuranceNumber: form.insurance.policy,
        admissionType: isVoucherAdmission ? "BON_PARAMEDICAL" : form.admissionType,
        serviceId: isVoucherAdmission ? form.serviceId : undefined,
        billingServiceId: isVoucherAdmission ? undefined : consultationType,
        consultationKind: isVoucherAdmission ? undefined : consultationKindFromFee(consultationTypes.find((item) => item.id === consultationType)),
        priority: form.priority,
        voucherNumber: form.voucherNumber,
        voucherIssuer: form.voucherIssuer,
        voucherNotes: form.voucherNotes,
      } as any);

      setModalStep('success');
      console.log('Admission enregistrée', result);
    } catch (error: any) {
      window.alert(txn(error?.message) || tx('Une erreur est survenue lors de l’enregistrement de l’admission.'));
    }
  };

  const renderPatientDetails = () => {
    const subscription = existingPatient?.subscriptionEmployees?.[0];
    const isSubscriber = Boolean(subscription?.company?.name || existingPatient?.admissionType === "ABONNEMENT_ENTREPRISE");
    const orientation: any = latestNurseOrientation(existingPatient);
    const serviceName = typeof existingPatient?.service === "string" ? existingPatient.service : existingPatient?.service?.name;
    return (
    <div className="bg-white dark:bg-slate-900 p-5 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700">
      <h3 className="text-lg font-semibold mb-3 text-gray-900 dark:text-white">{tx("Patient déjà enregistré")}</h3>
      <div className="grid grid-cols-1 gap-3 text-sm text-gray-700 dark:text-gray-300">
        <div><span className="font-medium">{tx("Nom:")}</span> {existingPatient.firstName ? `${existingPatient.firstName} ${existingPatient.lastName}` : txn(existingPatient.name)}</div>
        <div><span className="font-medium">{tx("Catégorie:")}</span> {isSubscriber ? tx("Abonné") : tx("Particulier")}</div>
        {isSubscriber ? <div><span className="font-medium">{tx("Entreprise:")}</span> {txn(subscription?.company?.name) || txn(existingPatient.insuranceProvider) || "—"}</div> : null}
        <div><span className="font-medium">{tx("Téléphone:")}</span> {txn(existingPatient.phone)}</div>
        <div><span className="font-medium">{tx("Email:")}</span> {txn(existingPatient.email)}</div>
        <div><span className="font-medium">{tx("Adresse:")}</span> {txn(existingPatient.address)}</div>
        <div><span className="font-medium">{tx("Service:")}</span> {txn(orientation.serviceName) || txn(serviceName) || '—'}</div>
        <div><span className="font-medium">{tx("Médecin:")}</span> {txn(orientation.physicianName) || txn(existingPatient.doctor) || '—'}</div>
        <div><span className="font-medium">{tx("Priorité:")}</span> {txn(existingPatient.priority) || '—'}</div>
        <div><span className="font-medium">{tx("Allergies:")}</span> {txn((existingPatient.allergies || []).join(", ")) || tx("Aucune")}</div>
      </div>
      <div className="mt-4 flex flex-col sm:flex-row gap-2">
        <button onClick={resetForm} className="w-full sm:w-auto rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-2 text-sm font-medium">{tx("Nouvelle admission")}</button>
        <button onClick={() => navigate("/reception/patients", { state: { patientId: existingPatient.id } })} className="w-full sm:w-auto rounded border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 px-3 py-2 text-sm font-medium">{tx("Ouvrir dossier")}</button>
        <button onClick={() => void handleSaveClick()} className="w-full sm:w-auto rounded border border-blue-300 text-blue-700 px-3 py-2 text-sm font-medium">{tx("Enregistrer une nouvelle visite")}</button>
      </div>
    </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 bg-gray-50 dark:bg-slate-950 min-h-screen">
      <h2 className="text-2xl font-semibold mb-4 text-gray-900 dark:text-white">{tx("Nouvelle admission")}</h2>
      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => setForm((current: any) => ({ ...current, admissionMode: "ORDINARY" }))}
          className={`rounded-lg border p-4 text-left transition ${
            form.admissionMode === "ORDINARY"
              ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-100"
              : "border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-300"
          }`}
        >
          <p className="font-semibold">{tx("Admission classique")}</p>
          <p className="mt-1 text-sm opacity-80">{tx("Patient reçu avec fiche complète, paiement de fiche puis infirmerie.")}</p>
        </button>
        <button
          type="button"
          onClick={() => setForm((current: any) => ({
            ...current,
            admissionMode: "PARAMEDICAL_VOUCHER",
            admissionType: "BON_PARAMEDICAL",
            serviceId: paramedicalAdmissionServices.some((service) => service.id === current.serviceId)
              ? current.serviceId
              : (paramedicalAdmissionServices[0]?.id || ""),
          }))}
          className={`rounded-lg border p-4 text-left transition ${
            form.admissionMode === "PARAMEDICAL_VOUCHER"
              ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100"
              : "border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-300"
          }`}
        >
          <p className="font-semibold">{tx("Bon paramédical externe")}</p>
          <p className="mt-1 text-sm opacity-80">{tx("Patient orienté directement vers un service paramédical, avec paiement et traçabilité.")}</p>
        </button>
      </div>
      <div className="grid grid-cols-12 gap-4 sm:gap-6">
        <div className="col-span-12 lg:col-span-8">
          {existingPatient ? (
            renderPatientDetails()
          ) : (
            <>
              <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700">
                <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("1. Informations personnelles")}</h3>
                {contactMatchPatient && !existingPatient ? (
                  <div className="mb-3 rounded-lg border border-red-200 dark:border-red-700 bg-red-50 dark:bg-red-900/40 p-3 text-sm text-red-800 dark:text-red-100">
                    {tx("Ce contact correspond déjà à un patient existant :")} <strong>{txn(contactMatchPatient.name)}</strong>{tx(". Vous pouvez confirmer la relation avant de continuer.")}
                  </div>
                ) : null}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                  <select value={form.category} onChange={(event) => { setSubscriptionCompanyId(""); setSubscriptionEmployeeId(""); setAdmissibleEmployees([]); setForm((current: any) => ({ ...current, category: event.target.value, insurance: event.target.value === "S" ? current.insurance : { ...current.insurance, company: "", policy: "" } })); }} className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-200">
                    <option value="P">{tx("Particulier")}</option>
                    <option value="S">{tx("Abonné entreprise")}</option>
                  </select>
                  <input placeholder={tx("Nom complet")} value={form.name} readOnly={subscriberIdentityIsSelected} onChange={(e) => setForm({ ...form, name: e.target.value })} className="sm:col-span-2 lg:col-span-2 rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                  {suggestions.length > 0 && (
                    <div className="absolute bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded mt-1 max-h-48 overflow-auto z-50 w-full">
                      {suggestions.slice(0, 8).map((s) => (
                        <div key={s.id} onClick={() => { setExistingPatient(s); setForm((f:any) => ({ ...f, name: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ") || s.name || f.name, phone: s.phone || f.phone, email: s.email || f.email, gender: s.gender || f.gender, dob: s.dateOfBirth ? String(s.dateOfBirth).slice(0, 10) : f.dob, address: s.address || f.address, profession: s.profession || f.profession, nationality: s.nationality || f.nationality })); setSuggestions([]); }} className="px-3 py-2 hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer text-sm">
                          <div className="font-medium text-gray-900 dark:text-white">{txn(s.firstName)} {txn(s.lastName)}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{txn(s.phone) || txn(s.email) || ''}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <select value={form.gender} disabled={Boolean(selectedSubscriptionEmployee?.gender)} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 dark:disabled:bg-slate-700">
                    <option value="F">{tx("Femme")}</option>
                    <option value="M">{tx("Homme")}</option>
                    <option value="O">{tx("Autre")}</option>
                  </select>
                  <input type="date" value={form.dob} readOnly={Boolean(selectedSubscriptionEmployee?.dateOfBirth)} onChange={(e) => setForm({ ...form, dob: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                  <div className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm">{tx("Âge:")} {txn(age)}</div>
                  <div className="space-y-1">
                    <input placeholder={tx("Téléphone")} value={form.phone} readOnly={Boolean(selectedSubscriptionEmployee?.phone)} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                    {phoneMatchPatient && !existingPatient ? (
                      <p className="text-xs text-red-600 dark:text-red-400">{tx("Ce téléphone correspond déjà à :")} {txn(phoneMatchPatient.name)}</p>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    <div className="flex overflow-hidden rounded-md border border-gray-300 bg-white dark:border-slate-600 dark:bg-slate-800">
                      <input
                        placeholder={tx("email patient")}
                        value={emailLocalPart}
                        readOnly={Boolean(selectedSubscriptionEmployee?.email)}
                        onChange={(e) => updateEmailFromParts(e.target.value)}
                        className="min-w-0 flex-1 px-3 py-2 text-gray-900 outline-none placeholder-gray-500 dark:bg-slate-800 dark:text-white dark:placeholder-gray-400"
                      />
                      <select
                        value={emailDomain}
                        disabled={Boolean(selectedSubscriptionEmployee?.email)}
                        onChange={(e) => {
                          setEmailDomain(e.target.value);
                          updateEmailFromParts(emailLocalPart, e.target.value);
                        }}
                        className="border-l border-gray-300 bg-gray-50 px-2 text-sm text-gray-700 outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-gray-200"
                      >
                        {EMAIL_DOMAINS.map((domain) => (
                          <option key={domain} value={domain}>{txn(domain)}</option>
                        ))}
                      </select>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{tx("Vide: l'email sera genere en prenomnom@gmail.com.")}</p>
                    {emailMatchPatient && !existingPatient ? (
                      <p className="text-xs text-red-600 dark:text-red-400">{tx("Cet email correspond déjà à :")} {txn(emailMatchPatient.name)}</p>
                    ) : null}
                  </div>
                  <input placeholder={tx("Adresse")} value={form.address} readOnly={Boolean(selectedSubscriptionEmployee?.address)} onChange={(e) => setForm({ ...form, address: e.target.value })} className="col-span-1 sm:col-span-2 lg:col-span-2 rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                  <div className="relative">
                    <input placeholder={tx("Profession")} value={form.profession} readOnly={Boolean(selectedSubscriptionEmployee?.profession)} onChange={(e) => setForm({ ...form, profession: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 w-full read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                    {professionSuggestions.length > 0 && (
                      <div className="absolute z-50 left-0 right-0 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded mt-1 max-h-40 overflow-auto">
                        {professionSuggestions.map((p) => (
                          <div key={p} onClick={() => setForm((f:any) => ({ ...f, profession: p }))} className="px-3 py-2 hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer text-sm">
                            {txn(p)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <input placeholder={tx("Nationalité")} value={form.nationality} readOnly={Boolean(selectedSubscriptionEmployee?.nationality)} onChange={(e) => setForm({ ...form, nationality: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 dark:read-only:bg-slate-700" />
                  {form.category === "S" ? (
                    <>
                      <select value={subscriptionCompanyId} onChange={(event) => { setSubscriptionEmployeeId(""); setSubscriptionCompanyId(event.target.value); }} className="rounded-md border border-gray-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
                        <option value="">{tx("Choisir une entreprise")}</option>
                        {subscriptionCompanies.map((company) => <option key={company.id} value={company.id}>{txn(company.name)}</option>)}
                      </select>
                      <select value={subscriptionEmployeeId} disabled={!subscriptionCompanyId || !admissibleEmployees.length} onChange={(event) => setSubscriptionEmployeeId(event.target.value)} className="rounded-md border border-gray-300 px-3 py-2 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
                        <option value="">{subscriptionCompanyId && !admissibleEmployees.length ? tx("Aucun employé admissible") : tx("Choisir l’employé")}</option>
                        {admissibleEmployees.map((employee) => <option key={employee.id} value={employee.id}>{txn(employee.firstName)} {txn(employee.lastName)} — {txn(employee.policyNumber)}</option>)}
                      </select>
                      {!subscriptionCompanies.length ? <p className="sm:col-span-2 text-sm text-amber-700">{tx("Créez d’abord une entreprise et ses employés dans Abonnements entreprises.")}</p> : null}
                      {subscriptionCompanyId && !admissibleEmployees.length ? <p className="sm:col-span-2 text-sm text-amber-700">{tx("Ajoutez d’abord un employé actif à cette entreprise avant son admission.")}</p> : null}
                      {subscriptionCompanyId && admissibleEmployees.length && !subscriptionEmployeeId ? <p className="sm:col-span-2 text-sm text-amber-700">{tx("Choisissez obligatoirement l’employé à admettre. Ses informations seront ensuite chargées automatiquement.")}</p> : null}
                    </>
                  ) : (
                    <div className="sm:col-span-2 lg:col-span-2 rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm">{tx("Particulier : aucune entreprise exigée.")}</div>
                  )}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700 mt-4">
                <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("2. Informations administratives")}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                  <div className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white text-sm">{tx("N° dossier:")} {txn(form.dossierNumber)}</div>
                  <input type="hidden" value={form.admissionType} />
                  <input type="datetime-local" value={form.arrival} onChange={(e) => setForm({ ...form, arrival: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  <input placeholder={tx("Réceptionniste")} value={form.receptionist} readOnly className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
              </div>

              {/* NOUVEAU : Sélection du Type de Consultation et du Tarif (Fiche) */}
              {form.admissionMode !== "PARAMEDICAL_VOUCHER" && (
                <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-blue-200 dark:border-slate-700 mt-4">
                  <h3 className="font-medium mb-3 text-blue-900 dark:text-blue-400 text-sm sm:text-base">{tx("3. Type de Consultation & Tarif Fiche")}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col">
                      <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">{tx("Sélectionner la consultation")}</label>
                      <select
                        value={consultationType}
                        onChange={(e) => setConsultationType(e.target.value)}
                        className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {consultationTypes.length > 0 ? (
                          consultationTypes.map((ct) => (
                            <option key={ct.id} value={ct.id}>{txn(ct.label)} — {txn(Number(ct.price || 0).toLocaleString())} {tx("CDF")}</option>
                          ))
                        ) : (
                          <option value="">{tx("Chargement...")}</option>
                        )}
                      </select>
                    </div>
                    <div className="flex flex-col justify-end">
                      <div className="rounded-md border border-blue-300 dark:border-slate-600 px-3 py-2 bg-blue-50 dark:bg-slate-800 text-blue-900 dark:text-white text-base font-bold">
                        {tx("Tarif appliqué :")} {txn(form.amountDue.toLocaleString())} {tx("CDF")}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {form.admissionMode === "PARAMEDICAL_VOUCHER" ? (
                <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-emerald-200 dark:border-emerald-800 mt-4">
                  <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("3. Bon paramédical")}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                    <input placeholder={tx("Numero du bon")} value={form.voucherNumber} onChange={(e) => setForm({ ...form, voucherNumber: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                    <input placeholder={tx("Institution / medecin emetteur")} value={form.voucherIssuer} onChange={(e) => setForm({ ...form, voucherIssuer: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                    <textarea placeholder={tx("Besoin inscrit sur le bon / notes")} value={form.voucherNotes} onChange={(e) => setForm({ ...form, voucherNotes: e.target.value })} rows={3} className="sm:col-span-2 lg:col-span-3 rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                  </div>
                </div>
              ) : null}

              {form.admissionMode === "PARAMEDICAL_VOUCHER" ? (
                <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700 mt-4">
                  <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("4. Orientation médicale")}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                    <select value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })} className="sm:col-span-2 lg:col-span-2 rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                      <option value="">{tx("Choisir le service indiqué sur le bon")}</option>
                      {paramedicalAdmissionServices.map((s) => (<option key={s.id} value={s.id} disabled={serviceStaffing[s.id]?.available === false}>{txn(s.name)}{serviceStaffing[s.id]?.available === false ? ` — ${serviceStaffing[s.id]?.reason}` : ""}</option>))}
                    </select>
                    {form.serviceId && serviceStaffing[form.serviceId]?.address ? <p className="sm:col-span-2 lg:col-span-3 text-xs text-slate-600 dark:text-slate-300"><span className="font-semibold">{tx("Où envoyer le patient :")}</span> {txn(serviceStaffing[form.serviceId]?.address)}</p> : null}
                    <select value={form.doctor} onChange={(e) => setForm({ ...form, doctor: e.target.value })} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                      {orientationResponsables.map((r: any) => (<option key={r.id} value={r.user?.displayName || r.user?.username}>{txn(r.user?.displayName) || txn(r.user?.username)}</option>))}
                    </select>
                  </div>
                </div>
              ) : null}

              <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700 mt-4">
                <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("5. Niveau priorité")}</h3>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button onClick={() => setForm({ ...form, priority: "Normal" })} className={`px-3 py-1 rounded-full text-sm font-medium transition ${form.priority === "Normal" ? "bg-green-100 dark:bg-green-900 text-green-900 dark:text-green-100" : "border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-800"}`}>{tx("🟢 Normal")}</button>
                  <button onClick={() => setForm({ ...form, priority: "Prioritaire" })} className={`px-3 py-1 rounded-full text-sm font-medium transition ${form.priority === "Prioritaire" ? "bg-yellow-100 dark:bg-yellow-900 text-yellow-900 dark:text-yellow-100" : "border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-800"}`}>{tx("🟡 Prioritaire")}</button>
                  <button onClick={() => setForm({ ...form, priority: "Urgence" })} className={`px-3 py-1 rounded-full text-sm font-medium transition ${form.priority === "Urgence" ? "bg-red-100 dark:bg-red-900 text-red-900 dark:text-red-100" : "border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-800"}`}>{tx("🔴 Urgence critique")}</button>
                </div>
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{form.priority === "Urgence" ? tx("Orienté vers l’infirmerie des urgences.") : tx("Orienté vers l’infirmerie générale (les CPN vont à la maternité par leur propre parcours).")}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700 mt-4">
                <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("7. Contacts famille / urgence")}</h3>
                {form.contacts.map((c: any, i: number) => (
                  <div key={i} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-2">
                    <input placeholder={tx("Nom")} value={c.name} onChange={(e) => updateContact(i, "name", e.target.value)} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    <select value={c.relation} onChange={(e) => updateContact(i, "relation", e.target.value)} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                      <option value="">{tx("Sélectionner relation")}</option>
                      {relationOptions.map((opt) => (<option key={opt} value={opt}>{txn(opt)}</option>))}
                    </select>
                    <input placeholder={tx("Téléphone")} value={c.phone} onChange={(e) => updateContact(i, "phone", e.target.value)} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    <input placeholder={tx("Adresse")} value={c.address} onChange={(e) => updateContact(i, "address", e.target.value)} className="rounded-md border border-gray-300 dark:border-slate-600 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                ))}
                <button onClick={addContact} className="px-3 py-1 rounded bg-gray-100 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-600 hover:bg-gray-200 dark:hover:bg-slate-700 text-sm font-medium">{tx("+ Ajouter contact")}</button>
              </div>

            </>
          )}
        </div>

        <aside className="col-span-12 lg:col-span-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700">
            <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("Résumé admission")}</h3>
            <div className="mt-3 text-sm space-y-2">
              <div className="text-gray-700 dark:text-gray-300"><span className="font-medium">{tx("Patient:")}</span> {txn(form.name) || (existingPatient ? txn(existingPatient.name) : '—')}</div>
              <div className="text-gray-700 dark:text-gray-300"><span className="font-medium">{tx("Service:")}</span> {existingPatient ? (txn(existingPatient.service) || (existingPatient.serviceId ? txn(servicesList.find((s)=>s.id===existingPatient.serviceId)?.name) : '—')) : (txn(selectedService?.name) || txn(servicesList.find((s)=>s.id===form.serviceId)?.name) || '—')}</div>
              
              {/* Affichage mis à jour en CDF */}
              <div className="text-gray-700 dark:text-gray-300">
                <span className="font-medium">{tx("Frais de fiche:")}</span> {txn(effectiveAmountDue.toLocaleString())} {tx("CDF")}
              </div>
              
              <div className="text-gray-700 dark:text-gray-300"><span className="font-medium">{tx("Priorité:")}</span> {existingPatient ? txn(existingPatient.priority) : txn(form.priority)}</div>
            </div>

            <div className="mt-4 space-y-2">
              <button
                onClick={handleSaveClick}
                className="w-full rounded bg-aulia-teal px-3 py-2 font-medium text-sm text-white transition hover:bg-aulia-teal/90 focus:outline-none focus:ring-2 focus:ring-aulia-teal focus:ring-offset-2 dark:focus:ring-offset-slate-900"
              >
                {existingPatient ? tx("Enregistrer la réadmission") : tx("Enregistrer & Envoyer")}
              </button>
              <button onClick={resetForm} className="w-full rounded border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 px-3 py-2 font-medium hover:bg-gray-50 dark:hover:bg-slate-800 transition text-sm">{tx("Annuler")}</button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow dark:shadow-lg border border-gray-200 dark:border-slate-700 mt-4">
            <h3 className="font-medium mb-3 text-gray-900 dark:text-white text-sm sm:text-base">{tx("Détection auto")}</h3>
            {existingPatient ? (
              <div className="p-3 border border-gray-300 dark:border-slate-600 rounded bg-blue-50 dark:bg-slate-800">
                <div className="font-medium text-gray-900 dark:text-white">{txn(existingPatient.name)}</div>
                <div className="text-xs text-gray-600 dark:text-gray-400">{txn(existingPatient.phone)}</div>
                <div className="mt-3 text-sm text-gray-700 dark:text-gray-300">{tx("Patient trouvé. Tous les champs sont remplacés par ses détails.")}</div>
                <div className="mt-3 flex flex-col sm:flex-row gap-2">
                  <button onClick={resetForm} className="px-2 py-1 rounded border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 text-xs font-medium">{tx("Nouvelle admission")}</button>
                  <button onClick={() => void handleSaveClick()} className="px-2 py-1 rounded border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 text-xs font-medium">{tx("Enregistrer une nouvelle visite")}</button>
                </div>
              </div>
            ) : (
              <div className="text-sm text-gray-500 dark:text-gray-400">{tx("Tapez le nom complet (casse non sensible) ou le téléphone pour détecter un patient existant.")}</div>
            )}
          </div>
        </aside>
      </div>

      {modalStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 p-6 shadow-xl border border-gray-200 dark:border-slate-700">
            {modalStep === "success" && (
              <>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{tx("Admission enregistrée")}</h3>
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{tx("La fiche de")} {txn(form.name) || tx('ce patient')} {tx("a été enregistrée. Une notification de paiement a été envoyée au caissier.")}</p>
                <div className="mt-4 flex gap-3">
                  <button onClick={() => { setModalStep(null); resetForm(); }} className="rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-sm">{tx("Fermer")}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Admission;

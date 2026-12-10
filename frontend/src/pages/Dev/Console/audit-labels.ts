const ACTION_LABELS: Record<string, string> = {
  CLINIC_CREATED: "Établissement créé",
  DIRECTOR_ASSIGNED: "Directeur général affecté",
  DIRECTOR_REVOKED: "Affectation du directeur général retirée",
  PERMISSIONS_CHANGED: "Autorisations modifiées",
  ACCOUNT_SUSPENDED: "Compte suspendu",
  ACCOUNT_REACTIVATED: "Compte réactivé",
  GROUP_CHANGED: "Groupe hospitalier modifié",
  PLAN_CHANGED: "Offre modifiée",
  PLAN_DELETED: "Offre supprimée",
  LICENCE_ACTIVATED: "Licence attribuée",
  LICENCE_RENEWED: "Licence renouvelée",
  LICENCE_SUSPENDED: "Licence suspendue",
  LICENCE_REACTIVATED: "Licence réactivée",
  LICENCE_CANCELLED: "Licence résiliée",
  INVOICE_ISSUED: "Facture émise",
  INVOICE_CANCELLED: "Facture annulée",
  PAYMENT_RECORDED: "Paiement enregistré",
  REFUND_RECORDED: "Remboursement enregistré",
  INSTALLATION_REGISTERED: "Installation enregistrée",
  RELEASE_CREATED: "Version préparée",
  UPDATE_PUBLISHED: "Mise à jour publiée",
  UPDATE_ROLLED_BACK: "Mise à jour retirée",
  SECURITY_SETTING_CHANGED: "Paramètres de sécurité modifiés",
  SECURITY_EVENT: "Événement de sécurité",
  MEDICAL_ACCESS_REQUESTED: "Accès médical exceptionnel demandé",
  MEDICAL_ACCESS_DECIDED: "Demande d’accès médical traitée",
  TECHNICAL_INTERVENTION: "Intervention technique",
  SUPPORT_TICKET: "Ticket d’assistance",
  PROVISIONING_CREATE: "Établissement créé",
  PROVISIONING_UPDATE: "Configuration de l’établissement modifiée",
  PROVISIONING_DELETE: "Élément de configuration supprimé",
};

const DETAILS: Record<string, string> = {
  CLINIC: "Établissement",
  Clinic: "Établissement",
  ClinicModuleConfiguration: "Modules de l’établissement",
  PlatformLayerConfiguration: "Couches de la plateforme",
  CREATE: "création",
  UPDATE: "modification",
  DELETE: "suppression",
  ACTIVE: "actif",
  SUSPENDED: "suspendu",
  CRITICAL: "critique",
  HIGH: "élevé",
  MEDIUM: "modéré",
  LOW: "faible",
  ONLINE: "en ligne",
  DEGRADED: "dégradé",
  OFFLINE: "hors ligne",
  NEVER_SEEN: "jamais connecté",
  APPROVED: "autorisé",
  REJECTED: "refusé",
  CASH: "espèces",
  BANK_TRANSFER: "virement bancaire",
  MOBILE_MONEY: "argent mobile",
  CARD: "carte bancaire",
  CHEQUE: "chèque",
  OTHER: "autre moyen",
};

export function auditActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  if (action.startsWith("PROVISIONING_")) return ACTION_LABELS[action] ?? "Configuration de l’établissement modifiée";
  return action.toLowerCase().split("_").filter(Boolean).join(" ");
}

export function auditDetail(summary: string): string {
  return summary.replace(/\b[A-Z][A-Z_]{2,}\b|\bClinicModuleConfiguration\b|\bPlatformLayerConfiguration\b|\bClinic\b/g, (token) => DETAILS[token] ?? token.toLowerCase().replace(/_/g, " "));
}

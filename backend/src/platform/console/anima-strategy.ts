/**
 * ANIMA — strategic analysis of the platform.
 *
 * ANIMA reasons only on technical metadata and aggregates (heartbeats,
 * versions, licences, invoices, tickets, security events, login counts).
 * It never receives clinical content, so it cannot become a back door to
 * medical records: the snapshot type below has no field that could carry one.
 */
import { compareVersions, daysUntil, installationHealth, trendPercent, DAY_MS } from './console-rules';

export type AnimaSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface AnimaSnapshot {
  now: Date;
  clinics: Array<{ id: string; name: string; status: string }>;
  installations: Array<{ clinicId: string; name: string; lastHeartbeatAt: Date | null; lastBackupAt: Date | null; lastBackupOk: boolean | null; diskPercent: number | null; errorCount24h: number; version: string | null }>;
  licences: Array<{ clinicId: string; status: string; endsAt: Date; autoRenew: boolean; planName: string }>;
  unpaid: Array<{ clinicId: string; remaining: number; daysLate: number; currency: string }>;
  deployments: Array<{ clinicId: string; version: string; status: string; errorCount: number }>;
  tickets: Array<{ clinicId: string | null; priority: string; status: string; overdue: boolean }>;
  securityEvents: Array<{ clinicId: string | null; severity: string; kind: string }>;
  logins: Array<{ clinicId: string; current: number; previous: number }>;
  latestVersion: string | null;
}

export interface AnimaFinding {
  kind: string;
  severity: AnimaSeverity;
  clinicId: string | null;
  clinicName: string | null;
  title: string;
  detail: string;
  recommendation: string;
}

const SEVERITY_RANK: Record<AnimaSeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export function animaFindings(snapshot: AnimaSnapshot): AnimaFinding[] {
  const { now } = snapshot;
  const names = new Map(snapshot.clinics.map((clinic) => [clinic.id, clinic.name]));
  const nameOf = (clinicId: string | null) => (clinicId ? names.get(clinicId) ?? 'Établissement' : null);
  const findings: AnimaFinding[] = [];
  const add = (finding: Omit<AnimaFinding, 'clinicName'>) => findings.push({ ...finding, clinicName: nameOf(finding.clinicId) });

  for (const installation of snapshot.installations) {
    const health = installationHealth(installation.lastHeartbeatAt, now);
    if (health === 'OFFLINE' || health === 'NEVER_SEEN') {
      add({ kind: 'INSTALLATION_OFFLINE', severity: 'CRITICAL', clinicId: installation.clinicId, title: `${installation.name} ne répond plus`, detail: health === 'NEVER_SEEN' ? 'Aucun signal reçu depuis l’enregistrement.' : `Dernier signal il y a ${Math.round((now.getTime() - (installation.lastHeartbeatAt?.getTime() ?? now.getTime())) / 3_600_000)} h.`, recommendation: 'Contacter le référent technique de l’établissement : alimentation, réseau, service Aulia Care.' });
    } else if (health === 'DEGRADED') {
      add({ kind: 'INSTALLATION_DEGRADED', severity: 'HIGH', clinicId: installation.clinicId, title: `${installation.name} : signal irrégulier`, detail: 'Plus de 15 minutes sans signal.', recommendation: 'Surveiller la connexion ; ouvrir un ticket si cela persiste une heure.' });
    }
    if (!installation.lastBackupAt || now.getTime() - installation.lastBackupAt.getTime() > 2 * DAY_MS || installation.lastBackupOk === false) {
      add({ kind: 'BACKUP_STALE', severity: 'HIGH', clinicId: installation.clinicId, title: `Sauvegarde à vérifier sur ${installation.name}`, detail: installation.lastBackupOk === false ? 'La dernière sauvegarde a échoué.' : 'Aucune sauvegarde réussie depuis plus de 48 h.', recommendation: 'Vérifier le disque de sauvegarde et relancer une sauvegarde chiffrée.' });
    }
    if ((installation.diskPercent ?? 0) >= 90) {
      add({ kind: 'DISK_FULL', severity: 'HIGH', clinicId: installation.clinicId, title: `Disque presque plein sur ${installation.name}`, detail: `${Math.round(installation.diskPercent ?? 0)} % utilisés.`, recommendation: 'Libérer de l’espace ou étendre le stockage avant l’arrêt des sauvegardes.' });
    }
    if (installation.errorCount24h >= 20) {
      add({ kind: 'ERROR_SPIKE', severity: 'MEDIUM', clinicId: installation.clinicId, title: `Erreurs techniques répétées sur ${installation.name}`, detail: `${installation.errorCount24h} erreurs en 24 h.`, recommendation: 'Examiner les journaux techniques et planifier une intervention.' });
    }
    if (snapshot.latestVersion && installation.version && compareVersions(installation.version, snapshot.latestVersion) < 0) {
      add({ kind: 'OUTDATED_VERSION', severity: 'LOW', clinicId: installation.clinicId, title: `${installation.name} en version ${installation.version}`, detail: `Version stable publiée : ${snapshot.latestVersion}.`, recommendation: 'Programmer la mise à jour dans une fenêtre calme.' });
    }
  }

  for (const deployment of snapshot.deployments) {
    if (deployment.status === 'FAILED' || deployment.errorCount > 0) {
      add({ kind: 'DEPLOYMENT_ERRORS', severity: deployment.status === 'FAILED' ? 'CRITICAL' : 'MEDIUM', clinicId: deployment.clinicId, title: `Mise à jour ${deployment.version} en difficulté`, detail: `${deployment.errorCount} erreur(s) après déploiement, statut ${deployment.status}.`, recommendation: 'Envisager un retour à la version stable précédente.' });
    }
  }

  const unpaidByClinic = new Map(snapshot.unpaid.map((row) => [row.clinicId, row]));
  for (const licence of snapshot.licences) {
    const days = daysUntil(licence.endsAt, now);
    if (licence.status !== 'ACTIVE' && licence.status !== 'TRIAL') continue;
    const unpaid = unpaidByClinic.get(licence.clinicId);
    if (days <= 30 && (!licence.autoRenew || unpaid)) {
      add({ kind: 'RENEWAL_RISK', severity: days <= 7 ? 'HIGH' : 'MEDIUM', clinicId: licence.clinicId, title: `Renouvellement à risque (${licence.planName})`, detail: `Fin dans ${days} jour(s)${unpaid ? `, ${unpaid.remaining} ${unpaid.currency} impayés` : ''}${licence.autoRenew ? '' : ', renouvellement automatique désactivé'}.`, recommendation: 'Appeler la direction de l’établissement avant l’échéance.' });
    }
  }
  for (const unpaid of snapshot.unpaid) {
    if (unpaid.daysLate > 0) {
      add({ kind: 'UNPAID', severity: unpaid.daysLate > 30 ? 'HIGH' : 'MEDIUM', clinicId: unpaid.clinicId, title: 'Créance en retard', detail: `${unpaid.remaining} ${unpaid.currency} en retard de ${unpaid.daysLate} jour(s).`, recommendation: 'Relancer selon le contrat ; la suspension reste une décision du propriétaire.' });
    }
  }

  for (const login of snapshot.logins) {
    const trend = trendPercent(login.current, login.previous);
    if (trend !== null && trend <= -40 && login.previous >= 20) {
      add({ kind: 'USAGE_DROP', severity: 'MEDIUM', clinicId: login.clinicId, title: 'Utilisation en forte baisse', detail: `Connexions sur 7 jours : ${login.current} contre ${login.previous} la semaine précédente (${trend} %).`, recommendation: 'Vérifier une panne non signalée ou un besoin de formation.' });
    }
  }

  const criticalTickets = new Map<string, number>();
  for (const ticket of snapshot.tickets) {
    if (ticket.overdue) {
      const key = ticket.clinicId ?? '';
      criticalTickets.set(key, (criticalTickets.get(key) ?? 0) + 1);
    }
  }
  for (const [clinicId, count] of criticalTickets) {
    add({ kind: 'SUPPORT_OVERDUE', severity: 'HIGH', clinicId: clinicId || null, title: `${count} ticket(s) hors délai`, detail: 'Le délai de résolution cible est dépassé.', recommendation: 'Réaffecter ou escalader les tickets concernés.' });
  }
  for (const event of snapshot.securityEvents) {
    if (event.severity === 'CRITICAL' || event.severity === 'HIGH') {
      add({ kind: 'SECURITY', severity: event.severity as AnimaSeverity, clinicId: event.clinicId, title: `Événement de sécurité ouvert (${event.kind})`, detail: 'Un incident de sécurité attend une décision.', recommendation: 'Traiter l’incident dans l’onglet Sécurité et conformité.' });
    }
  }

  return findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (a.clinicName ?? '').localeCompare(b.clinicName ?? ''));
}

/** Establishments ranked by the weight of their findings (intervention priority). */
export function animaPriorities(findings: AnimaFinding[]): Array<{ clinicId: string; clinicName: string; score: number; findings: number }> {
  const weight: Record<AnimaSeverity, number> = { CRITICAL: 10, HIGH: 5, MEDIUM: 2, LOW: 1 };
  const byClinic = new Map<string, { clinicId: string; clinicName: string; score: number; findings: number }>();
  for (const finding of findings) {
    if (!finding.clinicId) continue;
    const row = byClinic.get(finding.clinicId) ?? { clinicId: finding.clinicId, clinicName: finding.clinicName ?? '', score: 0, findings: 0 };
    row.score += weight[finding.severity];
    row.findings += 1;
    byClinic.set(finding.clinicId, row);
  }
  return [...byClinic.values()].sort((a, b) => b.score - a.score);
}

const QUESTION_TOPICS: Array<{ words: RegExp; kinds: string[]; label: string }> = [
  { words: /panne|hors ligne|serveur|install|dysfonction|technique|disque|erreur/i, kinds: ['INSTALLATION_OFFLINE', 'INSTALLATION_DEGRADED', 'DISK_FULL', 'ERROR_SPIKE', 'DEPLOYMENT_ERRORS'], label: 'dysfonctionnements techniques' },
  { words: /sauvegard|backup/i, kinds: ['BACKUP_STALE'], label: 'sauvegardes' },
  { words: /renouvel|licence|abonnement|expir|risque/i, kinds: ['RENEWAL_RISK'], label: 'risques de renouvellement' },
  { words: /impay|paiement|factur|créance|argent|revenu/i, kinds: ['UNPAID', 'RENEWAL_RISK'], label: 'créances et paiements' },
  { words: /usage|utilis|tendance|connexion|activité/i, kinds: ['USAGE_DROP'], label: 'tendances d’utilisation' },
  { words: /version|mise à jour|update|déploi/i, kinds: ['OUTDATED_VERSION', 'DEPLOYMENT_ERRORS'], label: 'versions et mises à jour' },
  { words: /sécurit|incident|attaque|compromis/i, kinds: ['SECURITY'], label: 'sécurité' },
  { words: /support|ticket|assistance/i, kinds: ['SUPPORT_OVERDUE'], label: 'support' },
];

/** Questions touching clinical content are refused: ANIMA works on metadata only. */
const CLINICAL_WORDS = /patient|dossier m[ée]dical|diagnostic d|ordonnance|prescription|r[ée]sultat d|consultation de|ant[ée]c[ée]dent|traitement de/i;

export function animaAnswer(question: string, findings: AnimaFinding[]): { refused: boolean; answer: string; findings: AnimaFinding[] } {
  const text = question.trim();
  if (CLINICAL_WORDS.test(text)) {
    return { refused: true, answer: 'Je ne travaille que sur les métadonnées techniques, les statistiques agrégées et les événements autorisés. L’accès à un contenu médical passe par une demande d’accès exceptionnel, justifiée, autorisée par l’établissement et auditée (onglet Sécurité et conformité).', findings: [] };
  }
  const topics = QUESTION_TOPICS.filter((topic) => topic.words.test(text));
  const selected = topics.length ? findings.filter((finding) => topics.some((topic) => topic.kinds.includes(finding.kind))) : findings;
  const scope = topics.length ? topics.map((topic) => topic.label).join(', ') : 'l’ensemble de la plateforme';
  if (!selected.length) return { refused: false, answer: `Rien à signaler sur ${scope} pour le moment.`, findings: [] };
  const priorities = animaPriorities(selected).slice(0, 3).map((row) => row.clinicName).filter(Boolean);
  const critical = selected.filter((finding) => finding.severity === 'CRITICAL').length;
  return {
    refused: false,
    answer: `${selected.length} constat(s) sur ${scope}${critical ? `, dont ${critical} critique(s)` : ''}.${priorities.length ? ` Priorité d’intervention : ${priorities.join(', ')}.` : ''} Première action recommandée : ${selected[0].recommendation}`,
    findings: selected.slice(0, 20),
  };
}

import { Armchair, BedDouble, BriefcaseBusiness, ConciergeBell, FlaskConical, HeartPulse, Stethoscope, Wallet, type LucideIcon } from "lucide-react";

export type RoomKind = "HOSPITALIZATION" | "CONSULTATION" | "NURSING_STATION" | "PARAMEDICAL" | "WAITING_ROOM" | "RECEPTION" | "CASHIER" | "ADMINISTRATIVE_OFFICE";

export type RoomKindMeta = { kind: RoomKind; label: string; plural: string; description: string; icon: LucideIcon; tone: string; beds?: boolean };

/** What a room of the establishment is used for (same list as the server). */
export const ROOM_KINDS: RoomKindMeta[] = [
  { kind: "HOSPITALIZATION", label: "Chambre d’hospitalisation", plural: "Chambres d’hospitalisation", description: "Reçoit des lits et des patients hospitalisés.", icon: BedDouble, tone: "bg-sky-50 text-sky-700 ring-sky-100 dark:bg-sky-500/10 dark:text-sky-200 dark:ring-sky-500/20", beds: true },
  { kind: "CONSULTATION", label: "Cabinet de consultation", plural: "Cabinets de consultation", description: "Bureau où le médecin reçoit ses patients.", icon: Stethoscope, tone: "bg-teal-50 text-teal-700 ring-teal-100 dark:bg-teal-500/10 dark:text-teal-200 dark:ring-teal-500/20" },
  { kind: "NURSING_STATION", label: "Infirmerie", plural: "Infirmeries", description: "Tri, constantes et soins infirmiers (maternité, urgences…).", icon: HeartPulse, tone: "bg-rose-50 text-rose-700 ring-rose-100 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-rose-500/20" },
  { kind: "PARAMEDICAL", label: "Salle paramédicale", plural: "Salles paramédicales", description: "Laboratoire, imagerie, kinésithérapie… liée à son service.", icon: FlaskConical, tone: "bg-violet-50 text-violet-700 ring-violet-100 dark:bg-violet-500/10 dark:text-violet-200 dark:ring-violet-500/20" },
  { kind: "WAITING_ROOM", label: "Salle d’attente", plural: "Salles d’attente", description: "Où les patients attendent d’être appelés.", icon: Armchair, tone: "bg-amber-50 text-amber-700 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/20" },
  { kind: "RECEPTION", label: "Réception", plural: "Réceptions", description: "Accueil et enregistrement des patients.", icon: ConciergeBell, tone: "bg-emerald-50 text-emerald-700 ring-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/20" },
  { kind: "CASHIER", label: "Caisse", plural: "Caisses", description: "Paiement des actes et des examens.", icon: Wallet, tone: "bg-lime-50 text-lime-700 ring-lime-100 dark:bg-lime-500/10 dark:text-lime-200 dark:ring-lime-500/20" },
  { kind: "ADMINISTRATIVE_OFFICE", label: "Bureau administratif", plural: "Bureaux administratifs", description: "Direction, secrétariat, finances, ressources humaines.", icon: BriefcaseBusiness, tone: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-500/10 dark:text-slate-200 dark:ring-slate-500/20" },
];

export const roomKindMeta = (kind?: string | null) => ROOM_KINDS.find((item) => item.kind === kind) ?? ROOM_KINDS[0];

import {
  Activity, Award, BadgeCheck, Baby, Bandage, BedDouble, BriefcaseMedical, Brain, Bug, Cable, Calculator, CalendarClock,
  ClipboardCheck, Crown, DoorOpen, Droplet, Flame, FlaskConical, Flower2, Gauge, GlassWater, Hand, HandHeart, HeartHandshake,
  HeartPulse, Hospital, ListOrdered, MessagesSquare, MonitorDot, Pill, Ribbon, Ruler, Scale, Scissors, ShieldAlert, ShieldCheck,
  ShieldPlus, Siren, Spline, SprayCan, Sprout, Stethoscope, Syringe, Thermometer, Timer, TriangleAlert, UserCog, Waves, Wind, Wrench,
  ArrowRightLeft, TestTube,
  type LucideIcon,
} from "lucide-react";
import type { ActDefinition, ActValue, NursingActView, NursingCatalogue, NursingFamilyCode } from "../../../api/nursing";
import { appLocale } from "../../../i18n";

/** Icons named by the nursing catalogue (server side). */
const ICONS: Record<string, LucideIcon> = {
  Activity, Award, BadgeCheck, Baby, Bandage, BedDouble, BriefcaseMedical, Brain, Bug, Cable, Calculator, CalendarClock,
  ClipboardCheck, Crown, DoorOpen, Droplet, Flame, FlaskConical, Flower2, Gauge, GlassWater, Hand, HandHeart, HeartHandshake,
  HeartPulse, Hospital, ListOrdered, MessagesSquare, MonitorDot, Pill, Ribbon, Ruler, Scale, Scissors, ShieldAlert, ShieldCheck,
  ShieldPlus, Siren, Spline, SprayCan, Sprout, Stethoscope, Syringe, Thermometer, Timer, TriangleAlert, UserCog, Waves, Wind, Wrench,
  ArrowRightLeft, TestTube,
};

export const iconFor = (name?: string | null): LucideIcon => (name && ICONS[name]) || Stethoscope;

export type FamilyTheme = {
  /** Banner background. */
  banner: string;
  /** Soft surface (cards, chips). */
  soft: string;
  /** Text and icon accent on light surfaces. */
  accent: string;
  /** Solid accent (buttons, active marks). */
  solid: string;
  ring: string;
  dot: string;
};

/* One colour family per group of services, all derived from the Aulia
   palette (deep navy, teal) so the application stays one identity. */
export const FAMILY_THEME: Record<NursingFamilyCode, FamilyTheme> = {
  HOSPITALIZATION: {
    banner: "from-[#0a1d3a] via-[#0b4f5c] to-[#0d9488]",
    soft: "bg-teal-50 text-teal-800 ring-teal-100 dark:bg-teal-500/10 dark:text-teal-200 dark:ring-teal-500/20",
    accent: "text-teal-700 dark:text-teal-300",
    solid: "bg-teal-600 hover:bg-teal-700 text-white",
    ring: "focus-visible:ring-teal-500",
    dot: "bg-teal-500",
  },
  CRITICAL_CARE: {
    banner: "from-[#0a1d3a] via-[#5b1530] to-[#e11d48]",
    soft: "bg-rose-50 text-rose-800 ring-rose-100 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-rose-500/20",
    accent: "text-rose-700 dark:text-rose-300",
    solid: "bg-rose-600 hover:bg-rose-700 text-white",
    ring: "focus-visible:ring-rose-500",
    dot: "bg-rose-500",
  },
  TECHNICAL: {
    banner: "from-[#0a1d3a] via-[#352a7a] to-[#7c3aed]",
    soft: "bg-violet-50 text-violet-800 ring-violet-100 dark:bg-violet-500/10 dark:text-violet-200 dark:ring-violet-500/20",
    accent: "text-violet-700 dark:text-violet-300",
    solid: "bg-violet-600 hover:bg-violet-700 text-white",
    ring: "focus-visible:ring-violet-500",
    dot: "bg-violet-500",
  },
  OUTPATIENT_CARE: {
    banner: "from-[#0a1d3a] via-[#0c4a6e] to-[#0284c7]",
    soft: "bg-sky-50 text-sky-800 ring-sky-100 dark:bg-sky-500/10 dark:text-sky-200 dark:ring-sky-500/20",
    accent: "text-sky-700 dark:text-sky-300",
    solid: "bg-sky-600 hover:bg-sky-700 text-white",
    ring: "focus-visible:ring-sky-500",
    dot: "bg-sky-500",
  },
  MANAGEMENT: {
    banner: "from-[#0a1d3a] via-[#4a3410] to-[#d97706]",
    soft: "bg-amber-50 text-amber-800 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/20",
    accent: "text-amber-700 dark:text-amber-300",
    solid: "bg-amber-600 hover:bg-amber-700 text-white",
    ring: "focus-visible:ring-amber-500",
    dot: "bg-amber-500",
  },
};

export const formatDateTime = (value?: string | null) =>
  value ? new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";

export const formatDay = (value?: string | null) =>
  value ? new Intl.DateTimeFormat(appLocale(), { day: "numeric", month: "long" }).format(new Date(value)) : "—";

export const timeAgo = (value: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return formatDateTime(value);
};

export const initials = (name?: string | null) =>
  (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

/** Readable value of one field of a recorded gesture. */
export function displayValue(act: ActDefinition | undefined, key: string, value: ActValue): string {
  const field = act?.fields.find((item) => item.key === key);
  if (!field) return Array.isArray(value) ? value.join(", ") : String(value);
  if (field.type === "select") return field.options.find((option) => option.value === value)?.label ?? String(value);
  if (field.type === "checklist") {
    const list = Array.isArray(value) ? value : [];
    return list.length ? field.items.filter((item) => list.includes(item.value)).map((item) => item.label).join(", ") : "—";
  }
  if (field.type === "boolean") return value === true ? "Oui" : "Non";
  if (field.type === "number") return `${value}${field.unit ? ` ${field.unit}` : ""}`;
  return String(value);
}

export const actResolver = (catalogue: NursingCatalogue) => (entry: NursingActView): ActDefinition | undefined =>
  catalogue.services.find((service) => service.code === entry.service)?.acts.find((act) => act.code === entry.actCode);

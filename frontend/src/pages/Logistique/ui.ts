import { apiFetch } from "../../config/api";
import { appLocale } from "../../i18n";

export const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
export const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
export const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
export const post = <T,>(path: string, body: unknown = {}, method = "POST") => apiFetch<T>(path, { method, body: JSON.stringify(body) });
export const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }) : "—");
export const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(appLocale()) : "—");
export const fc = (value: number | string | null | undefined) => `${Math.round(Number(value ?? 0)).toLocaleString(appLocale())} FC`;
export const errorText = (caught: unknown, fallback: string) => (caught instanceof Error ? caught.message : fallback);
export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

import { apiFetch } from "./api";

/**
 * Productivity journal: measures one workflow (time, clicks, typed fields)
 * without recording anything clinical. Best effort: a measure that cannot be
 * sent is dropped, never queued and never shown to the user.
 */
type Active = { workflow: string; startedAt: number; clicks: number; fields: Set<string> };
let active: Active | null = null;

const onClick = () => { if (active) active.clicks += 1; };
const onInput = (event: Event) => {
  if (!active) return;
  const target = event.target as HTMLElement | null;
  const key = target?.getAttribute("name") || target?.getAttribute("aria-label") || target?.id || (target ? `${target.tagName}:${Array.from(target.parentElement?.children ?? []).indexOf(target)}` : "");
  if (key) active.fields.add(key);
};
const listen = (on: boolean) => {
  if (typeof document === "undefined") return;
  const method = on ? "addEventListener" : "removeEventListener";
  document[method]("click", onClick, true);
  document[method]("input", onInput, true);
};

/** Starts measuring (a workflow already running is abandoned). */
export function startWorkflow(workflow: string) {
  if (active) finishWorkflow("CANCELLED");
  active = { workflow, startedAt: Date.now(), clicks: 0, fields: new Set() };
  listen(true);
}

/** Ends the measure: SAVED when the work was recorded, CANCELLED otherwise. */
export function finishWorkflow(outcome: "SAVED" | "CANCELLED", workflow?: string) {
  if (!active || (workflow && active.workflow !== workflow)) return;
  const measure = active;
  active = null;
  listen(false);
  const durationMs = Date.now() - measure.startedAt;
  if (durationMs < 1000) return;
  void apiFetch("/workflow-metrics", {
    method: "POST",
    body: JSON.stringify({ workflow: measure.workflow, outcome, durationMs: Math.min(durationMs, 14_400_000), clicks: measure.clicks, fieldsTyped: measure.fields.size, startedAt: new Date(measure.startedAt).toISOString() }),
  }, 10_000, true).catch(() => undefined);
}

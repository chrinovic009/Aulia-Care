export const draftKey = (id: string) => `aulia:server-draft:${id}`;

export function canPersistDraft(id: string, restoredKey: string | null, blocked: boolean) {
  return !blocked && (!id || restoredKey === draftKey(id));
}

export function draftDiagnosis(principal: string, hypotheses: string, description: string) {
  return { principal, hypotheses: hypotheses.split('\n').map(value => value.trim()).filter(Boolean), description };
}
import { useEffect, useRef } from 'react';

const RECOVERY_PREFIX = 'aulia:consultation-draft:';
const RECOVERY_TTL_MS = 72 * 3_600_000;

/**
 * Local recovery copy of a consultation being written. It survives a power
 * cut or a closed browser (localStorage, not the session), is keyed by the
 * physician and the consultation, expires after 72 h, and is removed after a
 * successful server save, a validation or a logout.
 */
export const draftRecovery = {
  getItem(key: string): string | null {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const capturedAt = Date.parse(String((JSON.parse(raw) as { capturedAt?: string }).capturedAt || ''));
      if (Number.isFinite(capturedAt) && Date.now() - capturedAt > RECOVERY_TTL_MS) {
        window.localStorage.removeItem(key);
        return null;
      }
      return raw;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* storage full or disabled: the server draft remains */ }
  },
  removeItem(key: string) {
    try { window.localStorage.removeItem(key); } catch { /* nothing to remove */ }
  },
};

/** Removes every local consultation copy of this browser (logout). */
export function purgeDraftRecoveries() {
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(RECOVERY_PREFIX)) window.localStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}

/**
 * Saves the draft on the server in the background when its content changed,
 * every `intervalMs` while online. Offline, the local copy keeps the work and
 * the next save goes out when the connection is back.
 */
export function useAutosave(enabled: boolean, snapshot: string, save: () => void, intervalMs = 45_000) {
  const latest = useRef({ snapshot, save });
  latest.current = { snapshot, save };
  const saved = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled) { saved.current = null; return; }
    if (saved.current === null) saved.current = latest.current.snapshot;
    const timer = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (latest.current.snapshot === saved.current) return;
      saved.current = latest.current.snapshot;
      latest.current.save();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, intervalMs]);
}

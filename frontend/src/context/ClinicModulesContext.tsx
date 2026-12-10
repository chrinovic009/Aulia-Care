import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../config/api";
import { useAuth } from "./AuthContext";
import { moduleForPath } from "../config/clinicModules";

type Snapshot = { configured: boolean; preset: string | null; enabledModules: string[] };
type Value = { modules: Snapshot; loaded: boolean; isModuleEnabled: (key: string) => boolean; isPathEnabled: (path: string) => boolean; refresh: () => Promise<void> };

const ClinicModulesContext = createContext<Value | undefined>(undefined);

/**
 * Modules enabled for the user's establishment (set by the platform DEV
 * according to its size). Until the answer arrives nothing is hidden, so a
 * slow network never makes a screen disappear; the API refuses what is off.
 */
export function ClinicModulesProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, sessionSecurityState } = useAuth();
  const [modules, setModules] = useState<Snapshot>({ configured: false, preset: null, enabledModules: [] });
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    if (!currentUser || sessionSecurityState !== "UNLOCKED" || currentUser.primaryRole === "DEV") { setLoaded(false); return; }
    try { setModules(await apiFetch<Snapshot>("/platform/modules")); setLoaded(true); } catch { setLoaded(false); }
  }, [currentUser?.id, currentUser?.primaryRole, sessionSecurityState]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void refresh(); }, [refresh]);
  const value = useMemo<Value>(() => {
    const isModuleEnabled = (key: string) => !loaded || modules.enabledModules.includes(key);
    return { modules, loaded, refresh, isModuleEnabled, isPathEnabled: (path: string) => { const key = moduleForPath(path); return !key || isModuleEnabled(key); } };
  }, [modules, loaded, refresh]);
  return <ClinicModulesContext.Provider value={value}>{children}</ClinicModulesContext.Provider>;
}

export function useClinicModules() {
  const value = useContext(ClinicModulesContext);
  if (!value) return { modules: { configured: false, preset: null, enabledModules: [] }, loaded: false, isModuleEnabled: () => true, isPathEnabled: () => true, refresh: async () => undefined } as Value;
  return value;
}

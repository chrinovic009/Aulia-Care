import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, errorText, ghost, input, post } from "../Logistique/ui";
import { appLocale, tr, tx, txn } from "../../i18n";

/** Double authentification du compte : application d'authentification (Google/Microsoft Authenticator, FreeOTP). */
export default function SecuriteCompte() {
  const { currentUser } = useAuth();
  const admin = ["ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [status, setStatus] = useState<{ enabled: boolean; enabledAt: string | null } | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [account, setAccount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => { try { setStatus(await apiFetch("/auth/two-factor")); } catch (caught) { setError(errorText(caught, "Chargement impossible.")); } }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); setCode(""); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); return false; } };

  return (
    <AdminPageShell title={tx("Sécurité de mon compte")} subtitle={tx("La double authentification protège les dossiers des patients même si votre mot de passe est découvert : à chaque connexion, un code à 6 chiffres de votre téléphone est demandé.")}>
      <PageMeta title={tx("Sécurité du compte")} description={tx("Double authentification")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <Panel title={tx("Double authentification")}>
        {status?.enabled ? (
          <div className="space-y-3 text-sm">
            <p className="flex items-center gap-2 text-emerald-700"><ShieldCheck size={18} /> {tx("Active depuis le")} {status.enabledAt ? txn(new Date(status.enabledAt).toLocaleDateString(appLocale())) : "—"}.</p>
            <div className="flex flex-wrap gap-2"><input className={`${input} w-48`} placeholder={tx("Code actuel (6 chiffres)")} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /><button className={ghost} disabled={code.length !== 6} onClick={() => void act(() => post("/auth/two-factor/disable", { code }), "Double authentification désactivée.")}>{tx("Désactiver")}</button></div>
          </div>
        ) : setup ? (
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            <li>{tx("Installez une application d’authentification (Google Authenticator, Microsoft Authenticator ou FreeOTP).")}</li>
            <li>{tx("Dans l’application, choisissez « Saisir une clé » et entrez :")} <span className="rounded bg-slate-100 px-2 py-1 font-mono text-base dark:bg-slate-800">{txn(setup.secret)}</span> {/Android|iPhone/i.test(navigator.userAgent) && <a className="underline" href={setup.uri}>{tx("ouvrir directement dans l’application")}</a>}</li>
            <li>{tx("Tapez le code à 6 chiffres affiché :")} <span className="inline-flex gap-2"><input className={`${input} w-32`} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /><button className={btn} disabled={code.length !== 6} onClick={() => void act(() => post("/auth/two-factor/enable", { code }), "Double authentification activée. Elle sera demandée à votre prochaine connexion.").then((ok) => ok && setSetup(null))}>{tx("Activer")}</button></span></li>
            <li className="text-slate-500">{tx("Gardez cette clé secrète. En cas de perte du téléphone, l’administration peut retirer la double authentification de votre compte.")}</li>
          </ol>
        ) : (
          <button className={btn} onClick={() => void apiFetch<{ secret: string; uri: string }>("/auth/two-factor/setup", { method: "POST" }).then(setSetup).catch((e) => setError(errorText(e, "Configuration impossible.")))}><KeyRound size={16} /> {tx("Configurer la double authentification")}</button>
        )}
      </Panel>
      {admin && (
        <Panel title={tx("Téléphone perdu d’un collègue")} subtitle={tx("Retire la double authentification d’un compte de l’établissement ; l’action est tracée.")}>
          <div className="flex flex-wrap gap-2"><input className={`${input} w-72`} placeholder={tx("Nom d’utilisateur ou e-mail du compte")} value={account} onChange={(e) => setAccount(e.target.value)} /><button className={ghost} disabled={!account.trim()} onClick={() => { if (window.confirm(tr("Retirer la double authentification de {0} ?", account))) void act(() => post(`/auth/two-factor/reset/${encodeURIComponent(account.trim())}`), "Double authentification retirée : la personne peut la reconfigurer."); }}>{tx("Retirer")}</button></div>
        </Panel>
      )}
    </AdminPageShell>
  );
}

import { useEffect, useState } from "react";
import { Save, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { ChangePasswordForm } from "../../components/auth/PasswordChangeGate";
import { AdminPageShell, Panel, StatCard, StatusBadge, formatDate } from "./adminUi";
import { tx, txn } from "../../i18n";

const editableFields = [
  ["firstName", "Prenom"],
  ["lastName", "Nom"],
  ["displayName", "Nom affiche"],
  ["username", "Nom utilisateur"],
  ["email", "Email"],
  ["phone", "Telephone"],
  ["nationality", "Nationalite"],
  ["addressCountry", "Pays"],
  ["addressProvince", "Province"],
  ["addressCity", "Ville"],
  ["addressNeighborhood", "Quartier"],
  ["addressStreet", "Adresse"],
] as const;

export default function ProfileAdmin() {
  const { currentUser, updateProfile, isLoading, error } = useAuth();
  const [form, setForm] = useState<Record<string, string>>({});
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setForm(Object.fromEntries(editableFields.map(([key]) => [key, String((currentUser as any)[key] || "")])));
  }, [currentUser]);

  const save = async () => {
    const payload: any = { ...form };
    const updated = await updateProfile(payload);
    if (updated) {
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    }
  };

  if (!currentUser) {
    return (
      <AdminPageShell title={tx("Profil admin")} subtitle={tx("Chargement du profil connecte.")}>
        <Panel title={tx("Profil")}>{tx("Aucun utilisateur connecte.")}</Panel>
      </AdminPageShell>
    );
  }

  return (
    <AdminPageShell
      title={tx("Profil admin")}
      subtitle={tx("Chaque utilisateur connecte peut modifier les donnees auxquelles il a acces.")}
      actions={
        <button onClick={save} disabled={isLoading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
          <Save size={17} /> {tx("Enregistrer")}
        </button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<UserRound size={20} />} label={tx("Utilisateur")} value={currentUser.displayName || currentUser.username} />
        <StatCard icon={<ShieldCheck size={20} />} label={tx("Role")} value="Administrateur" tone="blue" />
        <StatCard icon={<ShieldCheck size={20} />} label={tx("Statut")} value={currentUser.status || "ACTIVE"} tone={currentUser.status === "ACTIVE" ? "green" : "amber"} />
        <StatCard icon={<UserRound size={20} />} label={tx("Compte cree")} value={formatDate(currentUser.createdAt)} tone="slate" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <Panel title={tx("Informations modifiables")} subtitle={tx("Ces donnees sont sauvegardees dans la table User.")}>
          <div className="grid gap-4 md:grid-cols-2">
            {editableFields.map(([key, label]) => (
              <label key={key} className="text-sm">
                <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{txn(label)}</span>
                <input
                  value={form[key] || ""}
                  onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
                  className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
                />
              </label>
            ))}
            <label className="text-sm md:col-span-2">
              <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{tx("Bio")}</span>
              <textarea
                value={form.bio || String(currentUser.bio || "")}
                onChange={(event) => setForm((current) => ({ ...current, bio: event.target.value }))}
                className="min-h-28 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>
          {error ? <p className="mt-4 text-sm font-medium text-red-600">{txn(error)}</p> : null}
          {saved ? <p className="mt-4 text-sm font-medium text-emerald-600">{tx("Profil mis a jour.")}</p> : null}
        </Panel>

        <Panel title={tx("Acces et securite")}>
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="mb-3 font-semibold text-slate-700 dark:text-slate-200">{tx("Changer mon mot de passe")}</p>
              <ChangePasswordForm onDone={() => { setPasswordSaved(true); window.setTimeout(() => setPasswordSaved(false), 3000); }} />
              {passwordSaved ? <p className="mt-2 text-sm font-medium text-emerald-600">{tx("Mot de passe changé. Vos autres sessions ont été fermées.")}</p> : null}
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">{tx("Role principal")}</span>
              <StatusBadge label={txn(currentUser.primaryRole)} tone="blue" />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">{tx("Statut")}</span>
              <StatusBadge label={txn(currentUser.status) || tx("ACTIVE")} tone={currentUser.status === "ACTIVE" ? "green" : "amber"} />
            </div>
            <p className="text-slate-500">{tx("Les changements de role, statut et permissions restent reserves a l'administration autorisee.")}</p>
          </div>
        </Panel>
      </div>
    </AdminPageShell>
  );
}

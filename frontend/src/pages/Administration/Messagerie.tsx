import { useCallback, useEffect, useState } from "react";
import { MessageSquare, RefreshCw, Send } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "./adminUi";
import { apiFetch } from "../../config/api";
import { btn, errorText, ghost, input, post, when } from "../Logistique/ui";

type Settings = { enabled: boolean; channel: string; reminderHoursBefore: number; senderName: string | null; reminderTemplate: string; gatewayConfigured: boolean; last30Days: Record<string, number> };
type Message = { id: string; channel: string; to: string; body: string; purpose: string; status: string; attempts: number; lastError: string | null; createdAt: string; sentAt: string | null; patient: { firstName: string; lastName: string } | null };
const STATUS: Record<string, string> = { QUEUED: "En attente", SENT: "Envoyé", FAILED: "Échec" };

/** Rappels de rendez-vous par SMS ou WhatsApp : réglages, message de test, journal d'envoi. */
export default function Messagerie() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [outbox, setOutbox] = useState<Message[]>([]);
  const [testTo, setTestTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => { try { const [s, o] = await Promise.all([apiFetch<Settings>("/messaging/settings"), apiFetch<Message[]>("/messaging/outbox")]); setSettings(s); setOutbox(o); setError(null); } catch (caught) { setError(errorText(caught, "Chargement impossible.")); } }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); await load(); } catch (caught) { setError(errorText(caught, "Action impossible.")); } };

  return (
    <AdminPageShell title="Messagerie patients (SMS / WhatsApp)" subtitle="Rappel automatique des rendez-vous, une seule fois par rendez-vous, avec deux nouvelles tentatives en cas d’échec. Les patients qui ont demandé à ne plus recevoir de message sont exclus." actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title="Messagerie patients" description="Rappels SMS et WhatsApp" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      {settings && (
        <>
          {!settings.gatewayConfigured && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">La passerelle d’envoi n’est pas encore configurée sur le serveur (variables MESSAGING_GATEWAY_URL et MESSAGING_GATEWAY_TOKEN, fournies par votre opérateur ou agrégateur SMS). Les messages restent en file et seront marqués en échec tant qu’elle manque.</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard icon={<MessageSquare size={18} />} tone="green" label="Envoyés (30 j)" value={settings.last30Days.SENT ?? 0} />
            <StatCard icon={<MessageSquare size={18} />} tone="amber" label="En attente" value={settings.last30Days.QUEUED ?? 0} />
            <StatCard icon={<MessageSquare size={18} />} tone="red" label="Échecs" value={settings.last30Days.FAILED ?? 0} />
          </div>
          <Panel title="Réglages">
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} /> Rappels activés</label>
              <label className="text-sm">Canal<select className={input} value={settings.channel} onChange={(e) => setSettings({ ...settings, channel: e.target.value })}><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option></select></label>
              <label className="text-sm">Heures avant le rendez-vous<input className={input} type="number" value={settings.reminderHoursBefore} onChange={(e) => setSettings({ ...settings, reminderHoursBefore: Number(e.target.value) })} /></label>
              <label className="text-sm">Expéditeur (11 caractères)<input className={input} value={settings.senderName ?? ""} onChange={(e) => setSettings({ ...settings, senderName: e.target.value })} /></label>
            </div>
            <label className="mt-3 block text-sm">Message (variables : {"{prenom} {etablissement} {date} {heure}"})<textarea className={`${input} h-24`} value={settings.reminderTemplate} onChange={(e) => setSettings({ ...settings, reminderTemplate: e.target.value })} /></label>
            <button className={`${btn} mt-2`} onClick={() => void act(() => post("/messaging/settings", settings, "PUT"), "Réglages enregistrés.")}>Enregistrer</button>
          </Panel>
          <Panel title="Message de test">
            <div className="flex flex-wrap gap-2"><input className={`${input} w-60`} placeholder="Numéro (ex. 0991234567)" value={testTo} onChange={(e) => setTestTo(e.target.value)} /><button className={ghost} disabled={!testTo} onClick={() => void act(() => post("/messaging/test", { to: testTo }), "Message de test traité : voir le journal ci-dessous.")}><Send size={16} /> Envoyer</button></div>
          </Panel>
        </>
      )}
      <Panel title="Journal d’envoi">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Date</th><th>Destinataire</th><th>Objet</th><th>Statut</th><th>Message</th></tr></thead>
          <tbody>{outbox.map((row) => <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1">{when(row.createdAt)}</td><td>{row.patient ? `${row.patient.lastName} ${row.patient.firstName} · ` : ""}{row.to}</td><td>{row.purpose === "RAPPEL_RDV" ? "Rappel de rendez-vous" : row.purpose === "TEST" ? "Test" : row.purpose}</td><td className={row.status === "FAILED" ? "text-red-600" : ""}>{STATUS[row.status] ?? row.status}{row.lastError ? ` (${row.lastError})` : ""}</td><td className="max-w-md truncate">{row.body}</td></tr>)}</tbody></table>
      </Panel>
    </AdminPageShell>
  );
}

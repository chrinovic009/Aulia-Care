import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Receipt, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, errorText, fc, ghost, input, post, when } from "./ui";
import { tr, tx, txn } from "../../i18n";

type Point = { lat: number; lng: number; recordedAt: string };
type Mission = { id: string; stage: string | null; status: string; reason: string | null; createdAt: string; endedAt: string | null; patient: { firstName: string; lastName: string }; lastPosition: Point | null; billed: boolean };

/** Suivi GPS des missions d'ambulance (carte OpenStreetMap) et facturation du transport au kilomètre. */
export default function SuiviAmbulance() {
  const { currentUser } = useAuth();
  const crew = ["PARAMEDIC", "NURSE", "PHYSICIAN"].includes(currentUser?.primaryRole ?? "");
  const [missions, setMissions] = useState<Mission[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [track, setTrack] = useState<{ points: Point[]; km: number; last: Point | null } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [km, setKm] = useState("");
  const [night, setNight] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const watch = useRef<number | null>(null);
  const lastSent = useRef(0);

  const load = useCallback(async () => {
    try {
      setMissions(await apiFetch<Mission[]>("/operations/ambulance/missions"));
      if (selected) setTrack(await apiFetch(`/operations/ambulance/${selected}/track`));
      setError(null);
    } catch (caught) { setError(errorText(caught, "Chargement impossible.")); }
  }, [selected]);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 20000); return () => window.clearInterval(timer); }, [load]);
  useEffect(() => () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); }, []);

  const toggleSharing = () => {
    if (!selected) return;
    if (sharing && watch.current !== null) { navigator.geolocation.clearWatch(watch.current); watch.current = null; setSharing(false); return; }
    if (!("geolocation" in navigator)) { setError("Ce terminal ne fournit pas la position GPS."); return; }
    watch.current = navigator.geolocation.watchPosition((position) => {
      if (Date.now() - lastSent.current < 20000) return;
      lastSent.current = Date.now();
      void post(`/operations/ambulance/${selected}/positions`, { lat: position.coords.latitude, lng: position.coords.longitude, accuracyM: position.coords.accuracy }).catch(() => undefined);
    }, (failure) => setError(`GPS indisponible : ${failure.message}`), { enableHighAccuracy: true, maximumAge: 10000 });
    setSharing(true);
  };
  const last = track?.last;
  const delta = 0.01;
  const map = last ? `https://www.openstreetmap.org/export/embed.html?bbox=${last.lng - delta},${last.lat - delta},${last.lng + delta},${last.lat + delta}&layer=mapnik&marker=${last.lat},${last.lng}` : null;

  return (
    <AdminPageShell title={tx("Suivi des ambulances")} subtitle={tx("Position GPS transmise par l’équipage pendant la mission, trajet parcouru et facturation du transport selon le tarif de l’établissement.")} actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Suivi des ambulances")} description={tx("GPS et facturation du transport")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={tx("Missions")}>
          {missions.map((mission) => (
            <button key={mission.id} onClick={() => { setSelected(mission.id); setTrack(null); }} className={`mb-2 w-full rounded-lg border p-2 text-left text-sm ${selected === mission.id ? "border-aulia-teal" : "border-slate-200 dark:border-slate-700"}`}>
              <b>{txn(mission.patient.lastName)} {txn(mission.patient.firstName)}</b> · {txn(mission.stage) ?? txn(mission.status)}<br />
              <span className="text-xs text-slate-500">{txn(mission.reason) ?? ""} · {txn(when(mission.createdAt))} · {mission.lastPosition ? tr("position {0}", when(mission.lastPosition.recordedAt)) : tx("sans position")}{mission.billed ? tx(" · facturée") : ""}</span>
            </button>
          ))}
          {!missions.length && <p className="text-sm text-slate-500">{tx("Aucune mission en cours.")}</p>}
        </Panel>
        <div className="space-y-4 lg:col-span-2">
          {selected && (
            <Panel title={tx("Position et trajet")}>
              {crew && <button className={sharing ? btn : ghost} onClick={toggleSharing}><Navigation size={16} /> {sharing ? tx("Transmission GPS active (toutes les 20 s) — arrêter") : tx("Transmettre ma position")}</button>}
              <p className="mt-2 text-sm"><MapPin className="inline" size={14} /> {track?.points.length ?? 0} {tx("point(s) ·")} {txn(track?.km) ?? 0} {tx("km parcourus")}{last ? tr(" · dernière position {0}", when(last.recordedAt)) : ""}</p>
              {map ? <iframe title={tx("Carte")} src={map} className="mt-2 h-80 w-full rounded-lg border" /> : <p className="mt-2 text-sm text-slate-500">{tx("Pas encore de position.")}</p>}
              {last && <a className="text-xs underline" href={`https://www.openstreetmap.org/?mlat=${last.lat}&mlon=${last.lng}#map=15/${last.lat}/${last.lng}`} target="_blank" rel="noreferrer">{tx("Ouvrir la carte complète")}</a>}
            </Panel>
          )}
          {selected && !missions.find((m) => m.id === selected)?.billed && (
            <Panel title={tx("Facturer le transport")}>
              <div className="flex flex-wrap items-end gap-2 text-sm">
                <label>{tx("Distance (km) — vide : distance GPS")}<input className={input} type="number" value={km} onChange={(e) => setKm(e.target.value)} placeholder={txn(String(track?.km ?? ""))} /></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={night} onChange={(e) => setNight(e.target.checked)} /> {tx("Nuit / urgence")}</label>
                <button className={btn} onClick={() => void post<{ amount: number; km: number }>(`/operations/ambulance/${selected}/bill`, { km: km ? Number(km) : undefined, night }).then((r) => { setMessage(`Facture émise : ${r.km} km, ${fc(r.amount)} — à encaisser à la caisse.`); void load(); }).catch((e) => setError(errorText(e, "Facturation impossible.")))}><Receipt size={16} /> {tx("Facturer")}</button>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </AdminPageShell>
  );
}

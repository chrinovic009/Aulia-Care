import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../../config/api";

type Display = { called: Array<{ id: string; label: string; serviceLabel: string; counter: string | null; calledAt: string }>; waiting: Array<{ service: string; label: string; count: number }> };

/** Écran de la salle d'attente : derniers numéros appelés (sans nom de patient), annonce sonore et vocale. */
export default function EcranAppel() {
  const [data, setData] = useState<Display | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    const load = async () => {
      try {
        const next = await apiFetch<Display>("/reception-desk/display");
        const top = next.called[0];
        const key = top ? `${top.id}-${top.calledAt}` : null;
        if (key && last.current && key !== last.current && "speechSynthesis" in window) {
          const voice = new SpeechSynthesisUtterance(`Numéro ${top.label.replace("-", " ")}, ${top.counter ?? ""}`);
          voice.lang = "fr-FR"; window.speechSynthesis.speak(voice);
        }
        last.current = key; setData(next);
      } catch { /* l’écran réessaie au prochain cycle */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, []);
  const top = data?.called[0];
  return (
    <div className="flex min-h-screen flex-col bg-slate-950 p-8 text-white">
      <div className="grid flex-1 gap-8 lg:grid-cols-3">
        <div className="flex flex-col items-center justify-center rounded-3xl bg-aulia-teal p-8 lg:col-span-2">
          {top ? <><p className="text-3xl opacity-80">{top.serviceLabel}</p><p className="text-[10rem] font-bold leading-none">{top.label}</p><p className="text-5xl">→ {top.counter}</p></> : <p className="text-4xl">Bienvenue</p>}
        </div>
        <div className="space-y-3">
          <p className="text-2xl font-semibold">Derniers appels</p>
          {data?.called.slice(1).map((row) => <div key={row.id} className="flex justify-between rounded-xl bg-white/10 px-4 py-3 text-3xl"><span className="font-bold">{row.label}</span><span>{row.counter}</span></div>)}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-4 text-xl">{data?.waiting.filter((row) => row.count).map((row) => <span key={row.service} className="rounded-full bg-white/10 px-4 py-2">{row.label} : {row.count} en attente</span>)}</div>
    </div>
  );
}

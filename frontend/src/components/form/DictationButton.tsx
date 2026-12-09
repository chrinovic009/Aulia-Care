import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { appLocale, tx, txn } from "../../i18n";

/**
 * Dictation into a text field: the transcript is added to the field, where
 * the professional reads and corrects it before saving; nothing dictated is
 * recorded without that review. Without network or browser support, it says
 * so and the keyboard remains (degraded mode).
 */
export default function DictationButton({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const recognition = useRef<AuliaSpeechRecognition | null>(null);
  const base = useRef("");
  useEffect(() => () => recognition.current?.stop(), []);
  const start = () => {
    const Factory = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Factory) { setNotice("Dictée non prise en charge par ce navigateur : saisissez au clavier."); return; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setNotice("Dictée indisponible hors connexion : saisissez au clavier."); return; }
    try {
      const instance = new Factory();
      instance.lang = appLocale();
      instance.continuous = true;
      instance.interimResults = true;
      base.current = value ? `${value.trimEnd()} ` : "";
      instance.onresult = (event) => {
        let words = "";
        for (let index = 0; index < event.results.length; index += 1) words += event.results[index][0].transcript;
        onChange(`${base.current}${words.trim()}`);
      };
      instance.onerror = () => setNotice("Le micro n’a rien transmis : vérifiez l’autorisation ou saisissez au clavier.");
      instance.onend = () => setListening(false);
      recognition.current = instance;
      setNotice(null);
      setListening(true);
      instance.start();
    } catch {
      setListening(false);
      setNotice("Impossible de démarrer le micro sur cet appareil.");
    }
  };
  const stop = () => { recognition.current?.stop(); setListening(false); setNotice("Relisez et corrigez le texte dicté avant d’enregistrer."); };
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" onClick={listening ? stop : start} aria-pressed={listening} title={listening ? tx("Arrêter la dictée") : tx("Dicter")}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ${listening ? "animate-pulse bg-rose-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"}`}>
        {listening ? <MicOff size={13} /> : <Mic size={13} />}{listening ? tx("Arrêter") : tx("Dicter")}
      </button>
      {notice && <span className="mt-0.5 text-[11px] text-slate-500">{txn(notice)}</span>}
    </span>
  );
}

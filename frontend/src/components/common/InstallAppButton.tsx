import { useEffect, useState } from "react";
import { MonitorDown } from "lucide-react";
import { tx } from "../../i18n";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const isInstalled = () =>
  typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: minimal-ui)").matches);

/**
 * "Installer l'application": shown only in the browser when the system offers
 * to install Aulia Care. Once installed, Aulia Care opens in its own window
 * from the desktop or the start menu, never in a browser tab.
 */
export function InstallAppButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if (isInstalled()) return;
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPromptEvent); };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;
  return (
    <button
      type="button"
      onClick={async () => { await prompt.prompt(); await prompt.userChoice.catch(() => undefined); setPrompt(null); }}
      className="hidden h-11 items-center gap-2 rounded-full border border-aulia-teal/30 bg-aulia-mist px-4 text-sm font-semibold text-aulia-navy transition hover:bg-aulia-teal hover:text-white sm:inline-flex dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-100"
      title={tx("Installer Aulia Care comme une application, dans sa propre fenêtre")}
    >
      <MonitorDown size={17} /> {tx("Installer l’application")}
    </button>
  );
}

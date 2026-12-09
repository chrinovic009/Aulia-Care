import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../config/api";
import { LANGUAGES, chooseLanguage, currentLanguage, tx, type Language } from "../../i18n";

/** FR / EN choice. Signed in, the choice is also saved on the account. */
export default function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { currentUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const active = currentLanguage();

  const select = async (language: Language) => {
    if (language === active || busy) return;
    setBusy(true);
    try {
      if (currentUser) {
        await apiFetch("/auth/profile", { method: "PATCH", body: JSON.stringify({ preferredLanguage: language }) });
      }
    } catch {
      /* the choice still applies on this device */
    } finally {
      chooseLanguage(language);
      setBusy(false);
    }
  };

  return (
    <div
      role="group"
      aria-label={tx("Langue de l’interface")}
      className="flex h-11 items-center rounded-full border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      {LANGUAGES.map((language) => (
        <button
          key={language.code}
          type="button"
          title={language.label}
          aria-pressed={language.code === active}
          disabled={busy}
          onClick={() => void select(language.code)}
          className={`h-9 rounded-full px-3 text-xs font-bold transition-colors ${
            language.code === active
              ? "bg-aulia-teal text-white"
              : "text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
          }`}
        >
          {compact ? language.short : `${language.short}`}
        </button>
      ))}
    </div>
  );
}

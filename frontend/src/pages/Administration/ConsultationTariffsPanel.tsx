import { useEffect, useState } from "react";
import { Baby, Check, History, Stethoscope, UserRoundSearch } from "lucide-react";
import type { AntenatalBillingMode } from "../../api/antenatal";
import { fetchConsultationTariffs, money, saveConsultationTariffs, type ConsultationTariffs } from "../../api/careOfferings";
import { appLocale, tx, txn } from "../../i18n";

const field = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const MODES: Array<{ mode: AntenatalBillingMode; label: string; hint: string }> = [
  { mode: "FREE", label: "Gratuite", hint: "Aucune facture" },
  { mode: "PER_VISIT", label: "Par visite", hint: "Chaque passage CPN" },
  { mode: "PER_PREGNANCY", label: "Forfait grossesse", hint: "Payé une fois, visites incluses" },
];
const since = (value: string | null) => (value ? `depuis le ${new Date(value).toLocaleDateString(appLocale())}` : "pas encore fixé");

/**
 * The three consultations of the establishment: general and specialist (the
 * admission form billed by the reception) and the CPN for women, free or
 * paying as the establishment decides. Prices can change at any time.
 */
export default function ConsultationTariffsPanel() {
  const [current, setCurrent] = useState<ConsultationTariffs | null>(null);
  const [general, setGeneral] = useState("");
  const [special, setSpecial] = useState("");
  const [mode, setMode] = useState<AntenatalBillingMode>("FREE");
  const [amount, setAmount] = useState("");
  const [validity, setValidity] = useState("");
  const [discount, setDiscount] = useState("");
  const [state, setState] = useState<{ saving: boolean; message: string | null; error: boolean }>({ saving: false, message: null, error: false });

  const apply = (data: ConsultationTariffs) => {
    setCurrent(data);
    setGeneral(data.general.price ? String(data.general.price) : "");
    setSpecial(data.special.price ? String(data.special.price) : "");
    setMode(data.antenatal.mode);
    setAmount(data.antenatal.amount > 0 ? String(data.antenatal.amount) : "");
    setValidity(data.fiche?.validityDays ? String(data.fiche.validityDays) : "");
    setDiscount(data.fiche?.returningDiscountPercent ? String(data.fiche.returningDiscountPercent) : "");
  };

  useEffect(() => {
    fetchConsultationTariffs().then(apply).catch(() => setState({ saving: false, message: "Tarifs des consultations indisponibles.", error: true }));
  }, []);

  const save = async () => {
    setState({ saving: true, message: null, error: false });
    try {
      const data = await saveConsultationTariffs({
        general: general.trim() ? Number(general) : undefined,
        special: special.trim() ? Number(special) : undefined,
        antenatal: { mode, amount: mode === "FREE" ? 0 : Number(amount) },
        fiche: { validityDays: validity.trim() ? Number(validity) : null, returningDiscountPercent: discount.trim() ? Number(discount) : null },
      });
      apply(data);
      setState({ saving: false, message: "Tarifs enregistrés : ils s’appliquent dès maintenant.", error: false });
    } catch (error) {
      setState({ saving: false, message: error instanceof Error ? error.message : "Enregistrement impossible.", error: true });
    }
  };

  const card = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40";
  return (
    <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-teal-50/50 p-5 shadow-sm dark:border-slate-800 dark:from-white/[0.03] dark:via-white/[0.02] dark:to-teal-500/5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-teal-600">{tx("Tarifs")}</p>
          <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">{tx("Les trois consultations et la fiche")}</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tx("Modifiables à tout moment : chaque facture garde le prix de son jour.")}</p>
        </div>
        <button onClick={() => void save()} disabled={state.saving || !current || (mode !== "FREE" && !(Number(amount) > 0))} className="inline-flex items-center gap-2 rounded-xl bg-aulia-navy px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          <Check size={16} /> {state.saving ? tx("Enregistrement…") : tx("Enregistrer les tarifs")}
        </button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-4">
        <div className={card}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Stethoscope size={16} className="text-teal-600" /> {tx("Consultation générale")}</p>
          <p className="mt-0.5 text-xs text-slate-500">{txn(money(current?.general.price))} · {txn(since(current?.general.since ?? null))}</p>
          <input value={general} onChange={(event) => setGeneral(event.target.value)} inputMode="decimal" placeholder={tx("Prix CDF")} className={`${field} mt-3`} />
        </div>
        <div className={card}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><UserRoundSearch size={16} className="text-indigo-600" /> {tx("Consultation spéciale")}</p>
          <p className="mt-0.5 text-xs text-slate-500">{txn(money(current?.special.price))} · {txn(since(current?.special.since ?? null))}</p>
          <input value={special} onChange={(event) => setSpecial(event.target.value)} inputMode="decimal" placeholder={tx("Prix CDF")} className={`${field} mt-3`} />
        </div>
        <div className={`${card} border-rose-200/70 dark:border-rose-500/20`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Baby size={16} className="text-rose-500" /> {tx("CPN (femmes enceintes)")}</p>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {MODES.map((item) => (
              <button key={item.mode} type="button" onClick={() => setMode(item.mode)} aria-pressed={mode === item.mode} title={txn(item.hint)}
                className={`rounded-xl border px-2 py-2 text-xs font-semibold transition ${mode === item.mode ? "border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-200" : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"}`}>
                {txn(item.label)}
              </button>
            ))}
          </div>
          {mode === "FREE"
            ? <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">{tx("Les CPN ne génèrent aucune facture.")}</p>
            : <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder={mode === "PER_VISIT" ? tx("Prix d’une visite (CDF)") : tx("Forfait de la grossesse (CDF)")} className={`${field} mt-3`} />}
        </div>
        <div className={card}>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><History size={16} className="text-amber-600" /> {tx("Fiche des anciens patients")}</p>
          <p className="mt-0.5 text-xs text-slate-500">{tx("L’une, l’autre, les deux, ou rien (même prix qu’un nouveau patient).")}</p>
          <label className="mt-3 block text-xs text-slate-500">{tx("Fiche encore valable pendant (jours)")}
            <input value={validity} onChange={(event) => setValidity(event.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={tx("Vide : pas de validité")} className={`${field} mt-1`} />
          </label>
          <label className="mt-2 block text-xs text-slate-500">{tx("Sinon, réduction pour un ancien patient (%)")}
            <input value={discount} onChange={(event) => setDiscount(event.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={tx("Vide : pas de réduction")} className={`${field} mt-1`} />
          </label>
        </div>
      </div>
      {state.message && <p className={`mt-3 text-sm ${state.error ? "text-rose-600" : "text-emerald-700 dark:text-emerald-300"}`}>{txn(state.message)}</p>}
    </section>
  );
}

import { MapPin } from "lucide-react";

import { hasAddress, formatAddress, type PlaceAddress } from "./placeAddressFormat";
import { tx, txn } from "../../i18n";

const field =
  "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

/** The four inputs of an address: building and floor required. */
export function AddressFields({ value, onChange, landmarkPlaceholder = "Repère (ex. après la caisse, porte bleue)" }: {
  value: PlaceAddress;
  onChange: (next: PlaceAddress) => void;
  landmarkPlaceholder?: string;
}) {
  const set = (key: keyof PlaceAddress) => (event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: event.target.value });
  const missing = !hasAddress(value);
  return (
    <fieldset className={`rounded-2xl border p-3.5 ${missing ? "border-amber-200 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-500/5" : "border-slate-200 dark:border-slate-800"}`}>
      <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300"><MapPin size={13} /> {tx("Adresse précise")} <span className="text-rose-500">*</span></legend>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <input value={value.building ?? ""} onChange={set("building")} placeholder={tx("Bâtiment * (ex. A, Principal)")} aria-label={tx("Bâtiment")} className={field} />
        <input value={value.floor ?? ""} onChange={set("floor")} placeholder={tx("Niveau * (ex. Rez-de-chaussée, 1)")} aria-label={tx("Niveau")} className={field} />
        <input value={value.wing ?? ""} onChange={set("wing")} placeholder={tx("Aile ou couloir (ex. Aile est)")} aria-label={tx("Aile ou couloir")} className={field} />
        <input value={value.location ?? ""} onChange={set("location")} placeholder={txn(landmarkPlaceholder)} aria-label={tx("Repère")} className={field} />
      </div>
      {missing && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{tx("Le bâtiment et le niveau sont obligatoires : le patient doit pouvoir trouver le lieu.")}</p>}
    </fieldset>
  );
}

/** Address shown in lists: a discreet line, or a warning when it is incomplete. */
export function AddressLine({ address, door }: { address?: PlaceAddress | null; door?: string | null }) {
  if (!hasAddress(address)) {
    return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><MapPin size={11} /> {tx("Adresse à compléter")}</span>;
  }
  return <span className="inline-flex items-start gap-1 text-xs text-slate-500 dark:text-slate-400"><MapPin size={12} className="mt-0.5 shrink-0" />{txn(formatAddress({ ...address, door }))}</span>;
}

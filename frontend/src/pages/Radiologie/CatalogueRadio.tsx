import { formatDuration } from "../../api/hr";
import { FormEvent, useCallback, useEffect, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { apiFetch } from "../../config/api";
import { tx, txn } from "../../i18n";
type Item = {
  id: string;
  code: string;
  name: string;
  modality: string;
  category?: string | null;
  price: string | number;
  turnaroundTimeMinutes?: number | null;
  preparationInstructions?: string | null;
  supportsContrast: boolean;
  active: boolean;
};
type Form = {
  code: string;
  name: string;
  modality: string;
  category: string;
  price: string;
  turnaroundTimeMinutes: string;
  preparationInstructions: string;
  supportsContrast: boolean;
};
const empty: Form = {
  code: "",
  name: "",
  modality: "XRAY",
  category: "",
  price: "",
  turnaroundTimeMinutes: "",
  preparationInstructions: "",
  supportsContrast: false,
};
const modalities = [
  "XRAY",
  "CT",
  "MRI",
  "ULTRASOUND",
  "MAMMOGRAPHY",
  "INTERVENTIONAL",
  "OTHER",
];
const categories = [
  "Radiologie conventionnelle",
  "Échographie & Doppler",
  "Scanner (TDM)",
  "IRM",
  "Mammographie",
  "Médecine nucléaire",
  "Radiologie interventionnelle",
  "Cardiologie diagnostique",
  "Neurophysiologie",
  "Endoscopie",
  "Examen fonctionnel",
  "Autre",
];
const cdf = new Intl.NumberFormat("fr-CD", {
  style: "currency",
  currency: "CDF",
  maximumFractionDigits: 0,
});
export default function CatalogueRadio() {
  const [items, setItems] = useState<Item[]>([]),
    [form, setForm] = useState<Form>(empty),
    [open, setOpen] = useState(false),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setLoading(true);
      setItems(await apiFetch<Item[]>("/imaging/catalogue"));
      setError(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Impossible de charger le catalogue.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const change = (key: keyof Form, value: string | boolean) =>
    setForm((v) => ({ ...v, [key]: value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch("/imaging/catalogue", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          price: Number(form.price),
          turnaroundTimeMinutes: form.turnaroundTimeMinutes
            ? Number(form.turnaroundTimeMinutes)
            : undefined,
        }),
      });
      setForm(empty);
      setOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Création impossible.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta
        title={tx("Radiologie | Catalogue")}
        description={tx("Catalogue et tarification CDF")}
      />
      <PageBreadcrumb pageTitle={tx("Catalogue & tarification")} />
      <section className="rounded-xl bg-slate-900 p-6 text-white">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">
              {tx("Catalogue des examens & tarification")}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              {tx("Le paiement reste géré par Caisse.")}
            </p>
          </div>
          <button
            onClick={() => setOpen((v) => !v)}
            className="rounded-lg border border-slate-500 px-3 py-2 text-sm font-semibold hover:bg-slate-800"
          >
            {open ? tx("Fermer") : tx("+ Ajouter un examen")}
          </button>
        </div>
      </section>
      {open && (
        <form
          onSubmit={submit}
          className="mt-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="font-semibold">{tx("Nouvel examen")}</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Field
              label={tx("Code")}
              value={form.code}
              onChange={(v) => change("code", v)}
              required
            />
            <Field
              label={tx("Examen")}
              value={form.name}
              onChange={(v) => change("name", v)}
              required
            />
            <label className="text-sm">
              {tx("Modalité")}
              <select
                value={form.modality}
                onChange={(e) => change("modality", e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white p-2 dark:bg-slate-950"
              >
                {modalities.map((m) => (
                  <option key={m}>{txn(m)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              {tx("Catégorie")}
              <select
                required
                value={form.category}
                onChange={(e) => change("category", e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white p-2 dark:bg-slate-950"
              >
                <option value="" disabled>
                  {tx("Choisir une catégorie")}
                </option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {txn(c)}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={tx("Tarif (CDF)")}
              type="number"
              value={form.price}
              onChange={(v) => change("price", v)}
              required
            />
            <Field
              label={tx("Délai résultat (minutes)")}
              type="number"
              value={form.turnaroundTimeMinutes}
              onChange={(v) => change("turnaroundTimeMinutes", v)}
            />
            <label className="text-sm md:col-span-2 xl:col-span-3">
              {tx("Instructions de préparation")}
              <textarea
                value={form.preparationInstructions}
                onChange={(e) =>
                  change("preparationInstructions", e.target.value)
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white p-2 dark:bg-slate-950"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.supportsContrast}
                onChange={(e) => change("supportsContrast", e.target.checked)}
              />{" "}
              {tx("Contraste possible")}
            </label>
          </div>
          <button
            disabled={saving}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-400"
          >
            {saving ? tx("Enregistrement…") : tx("Enregistrer")}
          </button>
        </form>
      )}
      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {txn(error)}
        </p>
      )}
      <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <tr>
              <th className="p-3">{tx("Code")}</th>
              <th className="p-3">{tx("Examen")}</th>
              <th className="p-3">{tx("Modalité")}</th>
              <th className="p-3">{tx("Catégorie")}</th>
              <th className="p-3">{tx("Tarif CDF")}</th>
              <th className="p-3">{tx("Délai")}</th>
              <th className="p-3">{tx("Contraste")}</th>
              <th className="p-3">{tx("Statut")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="p-4" colSpan={8}>
                  {tx("Chargement…")}
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td className="p-4" colSpan={8}>
                  {tx("Aucun examen actif dans le catalogue.")}
                </td>
              </tr>
            ) : (
              items.map((i) => (
                <tr
                  key={i.id}
                  className="border-t border-slate-100 dark:border-slate-800"
                >
                  <td className="p-3 font-mono text-xs">{txn(i.code)}</td>
                  <td className="p-3 font-medium">
                    {txn(i.name)}
                    <span className="block text-xs font-normal text-slate-500">
                      {txn(i.preparationInstructions) ||
                        tx("Aucune préparation renseignée")}
                    </span>
                  </td>
                  <td className="p-3">{txn(i.modality)}</td>
                  <td className="p-3">{txn(i.category) || "—"}</td>
                  <td className="p-3 font-semibold">
                    {txn(cdf.format(Number(i.price)))}
                  </td>
                  <td className="p-3">
                    {i.turnaroundTimeMinutes
                      ? txn(formatDuration(i.turnaroundTimeMinutes))
                      : "—"}
                  </td>
                  <td className="p-3">
                    {i.supportsContrast ? tx("Possible") : tx("Non")}
                  </td>
                  <td className="p-3">{i.active ? tx("Actif") : tx("Désactivé")}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="text-sm">
      {txn(label)}
      <input
        required={required}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded border border-slate-300 bg-white p-2 dark:bg-slate-950"
      />
    </label>
  );
}

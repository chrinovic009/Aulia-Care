import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, PackagePlus, Pill, ShoppingCart } from "lucide-react";
import { apiFetch } from "../../config/api";
import { setMedicationSalePrice } from "../../api/pharmacy";
import { AdminPageShell, DataTable, Panel, StatCard, formatDate, formatMoney } from "../Administration/adminUi";
import { tr, tx, txn } from "../../i18n";

type Medication = {
  id: string;
  code: string;
  name: string;
  unit?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  category?: { id: string; name: string; section?: { id: string; name: string } | null } | null;
  salePrices?: Array<{ amount: string | number; currency: "CDF"; updatedAt: string }>;
};

type StockLot = {
  id: string;
  medicationId: string;
  batchNumber?: string | null;
  quantity: number;
  purchasePrice?: string | number | null;
  expiryDate?: string | null;
  receivedAt?: string | null;
  medication?: Medication;
};

type SectionOption = {
  id: string;
  name: string;
  categories?: Array<{ id: string; name: string }>;
};

type StockPayload = {
  medications?: Medication[];
  lots?: StockLot[];
  transactions?: Array<{ id: string; type: string; quantity: number; createdAt: string; reference?: string | null; medication?: Medication; lot?: { batchNumber?: string | null } }>;
  dispenses?: unknown[];
  catalogue?: SectionOption[];
};

const emptyMedication = { code: "", name: "", unit: "", strength: "", manufacturer: "" };
const emptyLot = { medicationId: "", batchNumber: "", quantity: "", purchasePrice: "", expiryDate: "" };

export default function GestionStockPharmacie() {
  const [payload, setPayload] = useState<StockPayload>({});
  const [medicationForm, setMedicationForm] = useState(emptyMedication);
  const [sectionForm, setSectionForm] = useState({ name: "", code: "" });
  const [categoryForm, setCategoryForm] = useState({ name: "", code: "" });
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [lotForm, setLotForm] = useState(emptyLot);
  const [lotSectionId, setLotSectionId] = useState("");
  const [lotCategoryId, setLotCategoryId] = useState("");
  const [lotSearch, setLotSearch] = useState("");
  const [saleForm, setSaleForm] = useState({ clientName: "", medicationId: "", quantity: "1" });
  const [tariffForm, setTariffForm] = useState({ medicationId: "", amount: "" });
  const [isLoading, setIsLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const [stockData, catalogueData] = await Promise.all([
        apiFetch<StockPayload>("/pharmacy/stock"),
        apiFetch<SectionOption[]>("/pharmacy/catalogue").catch(() => []),
      ]);
      setPayload({ ...stockData, catalogue: catalogueData });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const medications = payload.medications || [];
  const lots = payload.lots || [];
  const transactions = payload.transactions || [];
  const sections = payload.catalogue || [];

  const categories = useMemo(() => {
    const currentSection = sections.find((section) => section.id === selectedSectionId);
    return currentSection?.categories || [];
  }, [sections, selectedSectionId]);

  const canCreateCategory = Boolean(selectedSectionId || sectionForm.name.trim());
  const canCreateMedication = Boolean((selectedSectionId || sectionForm.name.trim()) && (selectedCategoryId || categoryForm.name.trim()));

  const lotCategories = useMemo(() => {
    const currentSection = sections.find((section) => section.id === lotSectionId);
    return currentSection?.categories || [];
  }, [sections, lotSectionId]);

  const filteredLotMedications = useMemo(() => {
    const normalized = lotSearch.trim().toLowerCase();
    return medications.filter((medication) => {
      const matchesSection = !lotSectionId || medication.category?.section?.id === lotSectionId;
      const matchesCategory = !lotCategoryId || medication.category?.id === lotCategoryId;
      const matchesSearch = !normalized || `${medication.name} ${medication.strength || ""} ${medication.code}`.toLowerCase().includes(normalized);
      return matchesSection && matchesCategory && matchesSearch;
    });
  }, [lotCategoryId, lotSearch, lotSectionId, medications]);

  const stockByMedication = useMemo(() => {
    const map = new Map<string, number>();
    lots.forEach((lot) => map.set(lot.medicationId, (map.get(lot.medicationId) || 0) + Number(lot.quantity || 0)));
    return map;
  }, [lots]);

  const metrics = {
    medications: medications.length,
    lots: lots.length,
    low: medications.filter((item) => (stockByMedication.get(item.id) || 0) <= 10).length,
    movements: transactions.length,
  };

  const createMedication = async () => {
    setMessage(null);
    if (!medicationForm.code || !medicationForm.name || !medicationForm.unit) {
      setMessage("Le code, le nom et l'unite sont requis.");
      return;
    }

    let sectionIdToUse = selectedSectionId;
    let categoryIdToUse = selectedCategoryId;

    if (!sectionIdToUse && !sectionForm.name) {
      setMessage("Choisis ou crée une section avant d'ajouter un médicament.");
      return;
    }

    if (!sectionIdToUse && sectionForm.name) {
      const section = await apiFetch<{ id: string }>('/pharmacy/catalogue/sections', {
        method: 'POST',
        body: JSON.stringify({ name: sectionForm.name, code: sectionForm.code || sectionForm.name.toUpperCase().replace(/\s+/g, '_') }),
      });
      sectionIdToUse = section.id;
    }

    if (!categoryIdToUse && !categoryForm.name) {
      setMessage("Choisis ou crée une catégorie avant d'ajouter le médicament.");
      return;
    }

    if (!categoryIdToUse && categoryForm.name) {
      const category = await apiFetch<{ id: string }>('/pharmacy/catalogue/categories', {
        method: 'POST',
        body: JSON.stringify({ sectionId: sectionIdToUse, name: categoryForm.name, code: categoryForm.code || categoryForm.name.toUpperCase().replace(/\s+/g, '_') }),
      });
      categoryIdToUse = category.id;
    }

    await apiFetch('/pharmacy/medications', {
      method: 'POST',
      body: JSON.stringify({ ...medicationForm, categoryId: categoryIdToUse }),
    });

    setMedicationForm(emptyMedication);
    setSectionForm({ name: '', code: '' });
    setCategoryForm({ name: '', code: '' });
    setSelectedSectionId('');
    setSelectedCategoryId('');
    setMessage('Médicament ajouté à la catégorie sélectionnée.');
    await load();
  };

  const createCategory = async () => {
    setMessage(null);
    if (!selectedSectionId && !sectionForm.name.trim()) {
      setMessage('Choisis ou crée une section avant d’ajouter une catégorie.');
      return;
    }

    if (!categoryForm.name.trim()) {
      setMessage('Le nom de la catégorie est requis.');
      return;
    }

    let sectionIdToUse = selectedSectionId;

    if (!sectionIdToUse) {
      const section = await apiFetch<{ id: string }>('/pharmacy/catalogue/sections', {
        method: 'POST',
        body: JSON.stringify({ name: sectionForm.name, code: sectionForm.code || sectionForm.name.toUpperCase().replace(/\s+/g, '_') }),
      });
      sectionIdToUse = section.id;
    }

    await apiFetch('/pharmacy/catalogue/categories', {
      method: 'POST',
      body: JSON.stringify({ sectionId: sectionIdToUse, name: categoryForm.name, code: categoryForm.code || categoryForm.name.toUpperCase().replace(/\s+/g, '_') }),
    });

    setCategoryForm({ name: '', code: '' });
    setSelectedCategoryId('');
    setMessage('Catégorie ajoutée à la section sélectionnée.');
    await load();
  };

  const createLot = async () => {
    setMessage(null);
    if (!lotForm.medicationId || !lotForm.batchNumber || !lotForm.quantity) {
      setMessage('Le médicament, le lot et la quantité sont requis.');
      return;
    }
    await apiFetch('/pharmacy/lots', { method: 'POST', body: JSON.stringify(lotForm) });
    setLotForm(emptyLot);
    setMessage('Lot ajouté au stock.');
    await load();
  };

  const sellExternal = async () => {
    setMessage(null);
    if (!saleForm.medicationId || Number(saleForm.quantity || 0) <= 0) {
      setMessage('Choisis un médicament et une quantité valide.');
      return;
    }

    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          clientName: saleForm.clientName || undefined,
          medicationId: saleForm.medicationId,
          quantity: Number(saleForm.quantity),
        }),
      });

      setSaleForm({ clientName: '', medicationId: '', quantity: '1' });
      setMessage('Vente externe enregistrée et stock mis à jour.');
      await load();
    } catch (error: any) {
      console.error(error);
      const errMsg = error?.body?.message || error?.message || 'Erreur lors de la vente';
      setMessage(`Échec de la vente : ${errMsg}`);
    }
  };

  const saveSalePrice = async () => {
    const amount = tariffForm.amount.trim();
    if (!tariffForm.medicationId || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setMessage("Choisis un médicament et un tarif CDF positif avec au plus deux décimales.");
      return;
    }
    try {
      await setMedicationSalePrice(tariffForm.medicationId, amount);
      setMessage("Tarif de vente enregistré pour cet établissement. Il ne modifie jamais le coût d’achat des lots ni les factures existantes.");
      setTariffForm({ medicationId: "", amount: "" });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Le tarif de vente n’a pas pu être enregistré.");
    }
  };

  return (
    <AdminPageShell title={tx("Stock pharmacie")} subtitle={tx("Catalogue, lots, sorties de stock et ventes externes en CDF.")}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<Pill size={20} />} label={tx("Médicaments")} value={metrics.medications} tone="blue" />
        <StatCard icon={<PackagePlus size={20} />} label={tx("Lots")} value={metrics.lots} tone="green" />
        <StatCard icon={<AlertTriangle size={20} />} label={tx("Stock faible")} value={metrics.low} tone={metrics.low ? 'red' : 'green'} />
        <StatCard icon={<ShoppingCart size={20} />} label={tx("Mouvements")} value={metrics.movements} tone="violet" />
      </div>

      {message ? <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{txn(message)}</div> : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title={tx("Nouveau médicament")}>
          <div className="grid gap-3">
            <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
              <p className="mb-2 font-semibold text-slate-800 dark:text-slate-200">{tx("Structure de catalogue")}</p>
              <div className="grid gap-2 md:grid-cols-2">
                <input value={sectionForm.name} onChange={(event) => setSectionForm((current) => ({ ...current, name: event.target.value }))} placeholder={tx("Nouvelle section")} className="h-10 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
                <input value={sectionForm.code} onChange={(event) => setSectionForm((current) => ({ ...current, code: event.target.value }))} placeholder={tx("Code section")} className="h-10 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <input disabled={!canCreateCategory} value={categoryForm.name} onChange={(event) => setCategoryForm((current) => ({ ...current, name: event.target.value }))} placeholder={tx("Nouvelle catégorie")} className="h-10 rounded-lg border border-slate-200 px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900" />
                <input disabled={!canCreateCategory} value={categoryForm.code} onChange={(event) => setCategoryForm((current) => ({ ...current, code: event.target.value }))} placeholder={tx("Code catégorie")} className="h-10 rounded-lg border border-slate-200 px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900" />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>{tx("Pour créer uniquement une catégorie, choisissez une section puis cliquez sur “Ajouter la catégorie”.")}</span>
            </div>
            <select value={selectedSectionId} onChange={(event) => { setSelectedSectionId(event.target.value); setSelectedCategoryId(''); setCategoryForm({ name: '', code: '' }); }} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
              <option value="">{tx("Section existante")}</option>
              {sections.map((section) => <option key={section.id} value={section.id}>{txn(section.name)}</option>)}
            </select>
            <select disabled={!selectedSectionId} value={selectedCategoryId} onChange={(event) => setSelectedCategoryId(event.target.value)} className="h-11 rounded-lg border border-slate-200 px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900">
              <option value="">{tx("Catégorie existante")}</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{txn(category.name)}</option>)}
            </select>
            <input value={medicationForm.code} onChange={(event) => setMedicationForm((current) => ({ ...current, code: event.target.value }))} placeholder={tx("Code")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={medicationForm.name} onChange={(event) => setMedicationForm((current) => ({ ...current, name: event.target.value }))} placeholder={tx("Nom")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={medicationForm.unit} onChange={(event) => setMedicationForm((current) => ({ ...current, unit: event.target.value }))} placeholder={tx("Unité / forme")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={medicationForm.strength} onChange={(event) => setMedicationForm((current) => ({ ...current, strength: event.target.value }))} placeholder={tx("Dosage")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={medicationForm.manufacturer} onChange={(event) => setMedicationForm((current) => ({ ...current, manufacturer: event.target.value }))} placeholder={tx("Fabricant")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <p className="text-xs text-slate-500">{tx("Choisis d’abord une section puis une catégorie pour pouvoir ajouter un médicament.")}</p>
            <div className="flex flex-wrap gap-2">
              <button disabled={!canCreateCategory || !categoryForm.name.trim()} onClick={createCategory} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:disabled:bg-slate-900">{tx("Ajouter la catégorie")}</button>
              <button disabled={!canCreateMedication} onClick={createMedication} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300">{tx("Ajouter le médicament")}</button>
            </div>
          </div>
        </Panel>

        <Panel title={tx("Ajouter un lot")}>
          <div className="grid gap-3">
            <input value={lotSearch} onChange={(event) => setLotSearch(event.target.value)} placeholder={tx("Rechercher un médicament")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <select value={lotSectionId} onChange={(event) => { setLotSectionId(event.target.value); setLotCategoryId(''); setLotForm((current) => ({ ...current, medicationId: '' })); }} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
              <option value="">{tx("Section")}</option>
              {sections.map((section) => <option key={section.id} value={section.id}>{txn(section.name)}</option>)}
            </select>
            <select disabled={!lotSectionId} value={lotCategoryId} onChange={(event) => { setLotCategoryId(event.target.value); setLotForm((current) => ({ ...current, medicationId: '' })); }} className="h-11 rounded-lg border border-slate-200 px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900">
              <option value="">{tx("Catégorie")}</option>
              {lotCategories.map((category) => <option key={category.id} value={category.id}>{txn(category.name)}</option>)}
            </select>
            <select disabled={!lotSectionId || !lotCategoryId} value={lotForm.medicationId} onChange={(event) => setLotForm((current) => ({ ...current, medicationId: event.target.value }))} className="h-11 rounded-lg border border-slate-200 px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900">
              <option value="">{tx("Médicament")}</option>
              {filteredLotMedications.map((medication) => <option key={medication.id} value={medication.id}>{txn(medication.name)} {txn(medication.strength) || ''}</option>)}
            </select>
            <div className="rounded-lg border border-slate-200 p-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
              {lotForm.medicationId ? txn((() => {
                const selectedMedication = medications.find((item) => item.id === lotForm.medicationId);
                return selectedMedication ? `Section : ${selectedMedication.category?.section?.name || '-'} • Catégorie : ${selectedMedication.category?.name || '-'}` : 'Médicament sélectionné';
              })()) : tx('Choisis la section et la catégorie pour afficher les médicaments disponibles.')}
            </div>
            <input value={lotForm.batchNumber} onChange={(event) => setLotForm((current) => ({ ...current, batchNumber: event.target.value }))} placeholder={tx("Numéro de lot")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={lotForm.quantity} onChange={(event) => setLotForm((current) => ({ ...current, quantity: event.target.value }))} type="number" placeholder={tx("Quantité")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={lotForm.purchasePrice} onChange={(event) => setLotForm((current) => ({ ...current, purchasePrice: event.target.value }))} type="number" placeholder={tx("Prix unitaire CDF")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <input value={lotForm.expiryDate} onChange={(event) => setLotForm((current) => ({ ...current, expiryDate: event.target.value }))} type="date" className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <button onClick={createLot} className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white">{tx("Enregistrer le lot")}</button>
          </div>
        </Panel>

        <Panel title={tx("Vente externe")}>
          <div className="grid gap-3">
            <input value={saleForm.clientName} onChange={(event) => setSaleForm((current) => ({ ...current, clientName: event.target.value }))} placeholder={tx("Client externe")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <select value={saleForm.medicationId} onChange={(event) => setSaleForm((current) => ({ ...current, medicationId: event.target.value }))} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
              <option value="">{tx("Médicament")}</option>
              {medications.map((medication) => <option key={medication.id} value={medication.id}>{txn(medication.name)} {tx("- stock")} {txn(stockByMedication.get(medication.id)) || 0}</option>)}
            </select>
            <input value={saleForm.quantity} onChange={(event) => setSaleForm((current) => ({ ...current, quantity: event.target.value }))} type="number" placeholder={tx("Quantité vendue")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <button onClick={sellExternal} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">{tx("Valider la vente")}</button>
          </div>
        </Panel>

        <Panel title={tx("Tarif de vente établissement")}>
          <div className="grid gap-3">
            <p className="text-xs text-slate-500">{tx("Le tarif patient est distinct du coût d’achat d’un lot. Une ordonnance sans tarif de vente valide est refusée.")}</p>
            <select value={tariffForm.medicationId} onChange={(event) => {
              const medication = medications.find((item) => item.id === event.target.value);
              setTariffForm({ medicationId: event.target.value, amount: medication?.salePrices?.[0]?.amount?.toString() || "" });
            }} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
              <option value="">{tx("Médicament")}</option>
              {medications.map((medication) => <option key={medication.id} value={medication.id}>{txn(medication.name)} — {medication.salePrices?.[0] ? tr("{0} CDF", medication.salePrices[0].amount) : tx("tarif manquant")}</option>)}
            </select>
            <input value={tariffForm.amount} onChange={(event) => setTariffForm((current) => ({ ...current, amount: event.target.value }))} type="number" min="0.01" step="0.01" placeholder={tx("Prix de vente CDF")} className="h-11 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
            <button onClick={saveSalePrice} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white">{tx("Enregistrer le tarif")}</button>
          </div>
        </Panel>
      </div>

      {metrics.low > 0 && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 dark:border-red-500/40 dark:bg-red-500/10" role="alert">
          <p className="font-semibold text-red-700 dark:text-red-300">{txn(metrics.low)} {tx("médicament(s) sous le seuil de réapprovisionnement")}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {medications.filter((item) => (stockByMedication.get(item.id) || 0) <= 10).map((item) => (
              <li key={item.id} className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-red-700 ring-1 ring-red-200 dark:bg-red-950 dark:text-red-300 dark:ring-red-500/30">
                {txn(item.name)}{item.strength ? ` ${item.strength}` : ""} · {txn(stockByMedication.get(item.id)) || 0}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Panel title={tx("Lots et disponibilités")}>
        <DataTable
          headers={["Section", "Catégorie", "Médicament", "Lot", "Quantité", "Prix CDF", "Expiration"]}
          empty={isLoading ? 'Chargement du stock...' : 'Aucun lot enregistré.'}
          rows={lots.map((lot) => {
            return [
              lot.medication?.category?.section?.name || '-',
              lot.medication?.category?.name || '-',
              lot.medication ? `${lot.medication.name} ${lot.medication.strength || ''}` : lot.medicationId,
              lot.batchNumber || '-',
              (stockByMedication.get(lot.medicationId) || 0) <= 10
                ? <span key="qty" className="font-bold text-red-600 dark:text-red-400" title={tx("Stock du médicament sous le seuil")}>{txn(lot.quantity)}</span>
                : lot.quantity,
              lot.purchasePrice ? formatMoney(lot.purchasePrice) : '-',
              formatDate(lot.expiryDate),
            ];
          })}
        />
      </Panel>

      <Panel title={tx("Mouvements récents")}>
        <DataTable
          headers={["Date", "Médicament", "Type", "Quantité", "Référence"]}
          empty="Aucun mouvement."
          rows={transactions.slice(0, 30).map((transaction) => [
            formatDate(transaction.createdAt),
            transaction.medication?.name || '-',
            transaction.type,
            transaction.quantity,
            transaction.reference || transaction.lot?.batchNumber || '-',
          ])}
        />
      </Panel>
    </AdminPageShell>
  );
}

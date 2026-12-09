import { useCallback, useEffect, useMemo, useState } from "react";
import { Bed, Check, DoorOpen, Hospital, MapPin, Pencil, Plus, Trash2, Users } from "lucide-react";
import { apiFetch } from "../../config/api";
import { Modal } from "../../components/ui/modal";
import { AddressFields, AddressLine } from "../../components/common/PlaceAddress";
import { hasAddress, type PlaceAddress } from "../../components/common/placeAddressFormat";
import { AdminPageShell, DataTable, Panel, StatCard, StatusBadge } from "./adminUi";
import { ROOM_KINDS, roomKindMeta, type RoomKind } from "./roomKinds";
import { appLocale, tr, tx, txn } from "../../i18n";

type StaffMember = { id: string; firstName?: string | null; lastName?: string | null; displayName?: string | null; primaryRole?: string | null };

type RoomRecord = PlaceAddress & {
  dailyRate?: string | number | null;
  id: string;
  kind: RoomKind;
  number: string;
  name?: string | null;
  status: string;
  paramedicalService?: { id: string; name: string } | null;
  serviceUnit?: { id?: string; name?: string; department?: { name?: string } };
  staffAssignments?: Array<{ user?: StaffMember | null }>;
  beds?: Array<{ id?: string; code: string; status: string; hospitalization?: { patient?: { firstName?: string; lastName?: string } } | null }>;
};

type OperatingRoom = { id: string; name: string; location?: string; capacity: number; active: boolean; surgeries?: Array<{ status?: string; procedureName?: string }> };
type ServiceUnit = PlaceAddress & { id: string; name: string; department?: { name?: string } };
type ServiceCatalog = { id: string; name: string; isParamedical?: boolean; active?: boolean };

type RoomForm = PlaceAddress & { kind: RoomKind | ""; number: string; name: string; serviceUnitId: string; paramedicalServiceId: string; status: string; staffUserIds: string[]; dailyRate: string };

const emptyForm = (): RoomForm => ({ kind: "", number: "", name: "", building: "", floor: "", wing: "", location: "", serviceUnitId: "", paramedicalServiceId: "", status: "AVAILABLE", staffUserIds: [], dailyRate: "" });

const field = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

const personName = (user?: StaffMember | null) => (user ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.displayName || "—" : "—");
const ROOM_STATUS: Record<string, string> = { AVAILABLE: "Disponible", OCCUPIED: "Occupée", MAINTENANCE: "Maintenance" };
const BED_STATUS: Record<string, string> = { FREE: "Libre", OCCUPIED: "Occupé", RESERVED: "Réservé", MAINTENANCE: "Maintenance", CLEANING: "Nettoyage" };

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Action impossible.");

/** The room form: its use first, then its precise address and its team. */
function RoomFormFields({ form, setForm, units, services, staff, editing }: {
  form: RoomForm;
  setForm: (updater: (current: RoomForm) => RoomForm) => void;
  units: ServiceUnit[];
  services: ServiceCatalog[];
  staff: StaffMember[];
  editing: boolean;
}) {
  const paramedical = services.filter((service) => service.isParamedical && service.active !== false);
  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">{tx("À quoi sert cette salle ?")} <span className="text-rose-500">*</span></p>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROOM_KINDS.map((meta) => {
            const active = form.kind === meta.kind;
            return (
              <button key={meta.kind} type="button" onClick={() => setForm((current) => ({ ...current, kind: meta.kind }))} aria-pressed={active}
                className={`flex items-start gap-3 rounded-2xl border p-3 text-left transition ${active ? "border-teal-500 bg-teal-50/60 ring-2 ring-teal-500/20 dark:bg-teal-500/10" : "border-slate-200 hover:border-slate-300 dark:border-slate-700"}`}>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${meta.tone}`}><meta.icon size={17} /></span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">{txn(meta.label)}{active && <Check size={14} className="text-teal-600" />}</span>
                  <span className="block text-xs leading-4 text-slate-500 dark:text-slate-400">{txn(meta.description)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <input value={form.number} onChange={(event) => setForm((current) => ({ ...current, number: event.target.value }))} placeholder={tx("Numéro de porte *")} className={field} />
        <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder={tx("Nom (ex. Cabinet cardiologie) *")} className={field} />
      </div>

      {form.kind === "HOSPITALIZATION" && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">{tx("Prix d’une nuit (CDF)")}</span>
          <input value={form.dailyRate} onChange={(event) => setForm((current) => ({ ...current, dailyRate: event.target.value }))} inputMode="decimal" placeholder={tx("Ex. 25000 (salle commune), 60000 (chambre privée)")} className={field} />
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{tx("Facturé par nuit passée : une facture intermédiaire chaque 7 nuits, le solde à la sortie.")}</span>
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <select value={form.serviceUnitId} onChange={(event) => {
          const unit = units.find((item) => item.id === event.target.value);
          // The address the unit was given before rooms carried it is proposed for its new rooms.
          setForm((current) => ({ ...current, serviceUnitId: event.target.value, ...(!hasAddress(current) && unit && hasAddress(unit) ? { building: unit.building ?? "", floor: unit.floor ?? "", wing: unit.wing ?? "", location: unit.location ?? "" } : {}) }));
        }} className={field}>
          <option value="">{tx("Unité de service *")}</option>
          {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.department?.name ? `${unit.department.name} — ` : ""}{txn(unit.name)}</option>)}
        </select>
        {form.kind === "PARAMEDICAL" ? (
          <select value={form.paramedicalServiceId} onChange={(event) => setForm((current) => ({ ...current, paramedicalServiceId: event.target.value }))} className={field}>
            <option value="">{tx("Service paramédical *")}</option>
            {paramedical.map((service) => <option key={service.id} value={service.id}>{txn(service.name)}</option>)}
          </select>
        ) : editing ? (
          <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))} className={field}>
            {Object.entries(ROOM_STATUS).map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}
          </select>
        ) : <span />}
      </div>

      <div>
        <AddressFields value={form} onChange={(next) => setForm((current) => ({ ...current, ...next }))} />
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{tx("C’est cette adresse qu’on annonce au patient orienté vers la salle et vers son service.")}</p>
      </div>

      <fieldset className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
        <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300"><Users size={13} /> {tx("Personnel de la salle")} <span className="font-normal text-slate-400">{tx("(facultatif)")}</span></legend>
        <div className="grid max-h-40 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
          {staff.map((member) => {
            const checked = form.staffUserIds.includes(member.id);
            return (
              <label key={member.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-900">
                <input type="checkbox" checked={checked} onChange={() => setForm((current) => ({ ...current, staffUserIds: checked ? current.staffUserIds.filter((id) => id !== member.id) : [...current.staffUserIds, member.id] }))} />
                <span className="truncate">{txn(personName(member))} <span className="text-slate-400">· {txn(member.primaryRole) || tx("Personnel")}</span></span>
              </label>
            );
          })}
          {!staff.length && <p className="text-xs text-slate-500">{tx("Aucun personnel actif.")}</p>}
        </div>
      </fieldset>
    </div>
  );
}

const formReady = (form: RoomForm) => Boolean(form.kind && form.number.trim() && form.name.trim() && form.serviceUnitId && hasAddress(form) && (form.kind !== "PARAMEDICAL" || form.paramedicalServiceId));

const payloadOf = (form: RoomForm) => ({
  kind: form.kind,
  number: form.number.trim(),
  name: form.name.trim(),
  building: form.building?.trim(),
  floor: form.floor?.trim(),
  wing: form.wing?.trim() || undefined,
  location: form.location?.trim() || undefined,
  serviceUnitId: form.serviceUnitId,
  paramedicalServiceId: form.kind === "PARAMEDICAL" ? form.paramedicalServiceId : undefined,
  staffUserIds: form.staffUserIds,
  // Price of a night: only for a hospitalization room (empty: no price yet).
  ...(form.kind === "HOSPITALIZATION" ? { dailyRate: form.dailyRate.trim() ? Number(form.dailyRate) : null } : {}),
});

export default function GestionSalleAdmin() {
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [operatingRooms, setOperatingRooms] = useState<OperatingRoom[]>([]);
  const [units, setUnits] = useState<ServiceUnit[]>([]);
  const [services, setServices] = useState<ServiceCatalog[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<RoomKind | "ALL">("ALL");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RoomRecord | null>(null);
  const [form, setForm] = useState<RoomForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bedFor, setBedFor] = useState<RoomRecord | null>(null);
  const [bedCode, setBedCode] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RoomRecord | null>(null);
  const [operatingForm, setOperatingForm] = useState({ name: "", location: "", capacity: "1" });
  const [deleteOperating, setDeleteOperating] = useState<OperatingRoom | null>(null);

  const load = useCallback(async () => {
    const [roomsData, unitsData, servicesData, staffData] = await Promise.all([
      apiFetch<{ rooms?: RoomRecord[]; operatingRooms?: OperatingRoom[] }>("/administration/rooms").catch(() => ({ rooms: [], operatingRooms: [] })),
      apiFetch<ServiceUnit[]>("/administration/service-units").catch(() => []),
      apiFetch<ServiceCatalog[]>("/services").catch(() => []),
      apiFetch<StaffMember[]>("/administration/room-staff").catch(() => []),
    ]);
    setRooms(roomsData.rooms ?? []);
    setOperatingRooms(roomsData.operatingRooms ?? []);
    setUnits(unitsData);
    setServices(servicesData);
    setStaff(staffData);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const onUpdate = () => { void load(); };
    window.addEventListener("aulia:administrationUpdated", onUpdate);
    return () => window.removeEventListener("aulia:administrationUpdated", onUpdate);
  }, [load]);

  const counts = useMemo(() => Object.fromEntries(ROOM_KINDS.map((meta) => [meta.kind, rooms.filter((room) => room.kind === meta.kind).length])) as Record<RoomKind, number>, [rooms]);
  const visible = filter === "ALL" ? rooms : rooms.filter((room) => room.kind === filter);
  const beds = rooms.flatMap((room) => room.beds ?? []);
  const incomplete = rooms.filter((room) => !hasAddress(room)).length;

  const openCreate = () => { setForm(emptyForm()); setError(null); setCreating(true); };
  const openEdit = (room: RoomRecord) => {
    setForm({
      kind: room.kind, number: room.number, name: room.name ?? "", dailyRate: room.dailyRate ? String(Number(room.dailyRate)) : "", building: room.building ?? "", floor: room.floor ?? "", wing: room.wing ?? "", location: room.location ?? "",
      serviceUnitId: room.serviceUnit?.id ?? units.find((unit) => unit.name === room.serviceUnit?.name)?.id ?? "",
      paramedicalServiceId: room.paramedicalService?.id ?? "", status: room.status || "AVAILABLE",
      staffUserIds: (room.staffAssignments ?? []).map((assignment) => assignment.user?.id).filter((id): id is string => Boolean(id)),
    });
    setError(null);
    setEditing(room);
  };
  const closeForm = () => { setCreating(false); setEditing(null); };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (editing) await apiFetch(`/administration/rooms/${editing.id}`, { method: "PATCH", body: JSON.stringify({ ...payloadOf(form), status: form.status, paramedicalServiceId: form.kind === "PARAMEDICAL" ? form.paramedicalServiceId : null }) });
      else await apiFetch("/administration/rooms", { method: "POST", body: JSON.stringify(payloadOf(form)) });
      closeForm();
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const addBed = async () => {
    if (!bedFor || !bedCode.trim()) return;
    try {
      await apiFetch("/administration/beds", { method: "POST", body: JSON.stringify({ roomId: bedFor.id, code: bedCode.trim() }) });
      setBedFor(null);
      setBedCode("");
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const removeRoom = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/administration/rooms/${deleteTarget.id}`, { method: "DELETE" }).catch(() => undefined);
    setDeleteTarget(null);
    await load();
  };

  const createOperatingRoom = async () => {
    if (!operatingForm.name.trim()) return;
    await apiFetch("/administration/operating-rooms", { method: "POST", body: JSON.stringify({ ...operatingForm, capacity: Number(operatingForm.capacity || 1) }) });
    setOperatingForm({ name: "", location: "", capacity: "1" });
    await load();
  };

  const removeOperatingRoom = async () => {
    if (!deleteOperating) return;
    await apiFetch(`/administration/operating-rooms/${deleteOperating.id}`, { method: "DELETE" }).catch(() => undefined);
    setDeleteOperating(null);
    await load();
  };

  return (
    <AdminPageShell title={tx("Salles")} subtitle={tx("Chaque salle a son usage et son adresse précise : chambres, cabinets, infirmeries, salles paramédicales, attente, réception, caisse et bureaux.")}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<DoorOpen size={20} />} label={tx("Salles")} value={rooms.length} />
        <StatCard icon={<Bed size={20} />} label={tx("Lits (libres / total)")} value={`${beds.filter((bed) => bed.status === "FREE").length} / ${beds.length}`} tone="blue" />
        <StatCard icon={<Hospital size={20} />} label={tx("Blocs opératoires")} value={operatingRooms.length} tone="violet" />
        <StatCard icon={<MapPin size={20} />} label={tx("Adresses à compléter")} value={incomplete} tone={incomplete ? "amber" : "green"} />
      </div>

      <Panel title={tx("Salles de l’établissement")} subtitle={tx("Filtrez par usage. Les lits se placent uniquement dans les chambres d’hospitalisation.")}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            <button type="button" onClick={() => setFilter("ALL")} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${filter === "ALL" ? "bg-aulia-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}>{tx("Toutes ·")} {rooms.length}</button>
            {ROOM_KINDS.map((meta) => (
              <button key={meta.kind} type="button" onClick={() => setFilter(meta.kind)} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${filter === meta.kind ? "bg-aulia-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}>
                <meta.icon size={13} />{txn(meta.plural)} · {txn(counts[meta.kind]) ?? 0}
              </button>
            ))}
          </div>
          <button type="button" onClick={openCreate} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-aulia-teal px-4 text-sm font-semibold text-white shadow-sm hover:bg-aulia-teal/90"><Plus size={16} /> {tx("Nouvelle salle")}</button>
        </div>

        {loading ? (
          <div className="mt-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}</div>
        ) : visible.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-700">{tx("Aucune salle de ce type pour le moment.")}</p>
        ) : (
          <ul className="mt-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((room) => {
              const meta = roomKindMeta(room.kind);
              const roomBeds = room.beds ?? [];
              const free = roomBeds.filter((bed) => bed.status === "FREE").length;
              return (
                <li key={room.id} className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-start gap-3">
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${meta.tone}`}><meta.icon size={20} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">{txn(room.name) || txn(meta.label)}</p>
                      <p className="text-xs text-slate-500">{txn(meta.label)} {tx("· Porte")} {txn(room.number)}</p>
                    </div>
                    <StatusBadge label={txn(ROOM_STATUS[room.status]) ?? txn(room.status)} tone={room.status === "AVAILABLE" ? "green" : "amber"} />
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <AddressLine address={room} />
                    {room.kind === "HOSPITALIZATION" && <p className={`text-xs font-semibold ${room.dailyRate ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700"}`}>{room.dailyRate ? tr("{0} CDF la nuit", new Intl.NumberFormat(appLocale()).format(Number(room.dailyRate))) : tx("Prix de la nuit à fixer")}</p>}
                    <p className="text-xs text-slate-500 dark:text-slate-400">{txn([room.serviceUnit?.department?.name, room.serviceUnit?.name].filter(Boolean).join(" — ")) || "—"}</p>
                    {room.paramedicalService && <p className="text-xs font-medium text-violet-700 dark:text-violet-300">{tx("Service :")} {txn(room.paramedicalService.name)}</p>}
                    <p className="text-xs text-slate-500 dark:text-slate-400">{txn((room.staffAssignments ?? []).map((item) => personName(item.user)).join(", ")) || tx("Aucun personnel affecté")}</p>
                  </div>
                  {meta.beds && (
                    <div className="mt-3 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-900">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{txn(free)} {tx("lit")}{free > 1 ? tx("s") : ""} {tx("libre")}{free > 1 ? tx("s") : ""} {tx("sur")} {roomBeds.length}</p>
                      {roomBeds.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {roomBeds.map((bed) => (
                            <span key={bed.code} className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${bed.status === "FREE" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`} title={txn([bed.hospitalization?.patient?.firstName, bed.hospitalization?.patient?.lastName].filter(Boolean).join(" "))}>
                              {txn(bed.code)} · {txn(BED_STATUS[bed.status]) ?? txn(bed.status)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    {meta.beds && <button type="button" onClick={() => { setBedFor(room); setBedCode(""); }} className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-500/30 dark:text-sky-300"><Bed size={14} /> {tx("Ajouter un lit")}</button>}
                    <button type="button" onClick={() => openEdit(room)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"><Pencil size={14} /> {tx("Modifier")}</button>
                    <button type="button" onClick={() => setDeleteTarget(room)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"><Trash2 size={14} /> {tx("Supprimer")}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title={tx("Blocs opératoires")} subtitle={tx("Salles de chirurgie et activité planifiée.")}>
        <DataTable
          headers={["Bloc", "Localisation", "Capacité", "Interventions récentes", "Statut", ""]}
          empty="Aucun bloc opératoire."
          rows={operatingRooms.map((room) => [
            room.name,
            room.location || "—",
            room.capacity,
            room.surgeries?.slice(0, 3).map((surgery) => surgery.procedureName || surgery.status).join(", ") || "—",
            <StatusBadge key="status" label={room.active ? tx("Actif") : tx("Inactif")} tone={room.active ? "green" : "amber"} />,
            <button key="delete" type="button" onClick={() => setDeleteOperating(room)} className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50" title={tx("Supprimer")}><Trash2 size={16} /></button>,
          ])}
        />
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
          <input value={operatingForm.name} onChange={(event) => setOperatingForm((current) => ({ ...current, name: event.target.value }))} placeholder={tx("Nom du bloc")} className={field} />
          <input value={operatingForm.location} onChange={(event) => setOperatingForm((current) => ({ ...current, location: event.target.value }))} placeholder={tx("Localisation (bâtiment, niveau)")} className={field} />
          <input value={operatingForm.capacity} onChange={(event) => setOperatingForm((current) => ({ ...current, capacity: event.target.value }))} type="number" min="1" className={field} aria-label={tx("Capacité")} />
          <button type="button" onClick={createOperatingRoom} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-aulia-navy px-4 text-sm font-semibold text-white"><Plus size={16} /> {tx("Ajouter")}</button>
        </div>
      </Panel>

      <Modal isOpen={creating || Boolean(editing)} onClose={closeForm} className="max-w-2xl p-0">
        <div className="max-h-[90dvh] overflow-y-auto p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{editing ? tx("Modifier la salle") : tx("Nouvelle salle")}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{tx("L’adresse précise permet d’orienter le patient sans qu’il se perde.")}</p>
          <div className="mt-5"><RoomFormFields form={form} setForm={setForm} units={units} services={services} staff={staff} editing={Boolean(editing)} /></div>
          {error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{txn(error)}</p>}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={closeForm} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">{tx("Annuler")}</button>
            <button type="button" onClick={save} disabled={saving || !formReady(form)} className="rounded-xl bg-aulia-teal px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{editing ? tx("Enregistrer") : tx("Créer la salle")}</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={Boolean(bedFor)} onClose={() => setBedFor(null)} className="max-w-md p-0">
        <div className="p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Ajouter un lit")}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{txn(bedFor?.name)} {tx("· Porte")} {txn(bedFor?.number)}</p>
          <input value={bedCode} onChange={(event) => setBedCode(event.target.value)} placeholder={tx("Code du lit (ex. 201-C)")} className={`${field} mt-4`} />
          {error && <p className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{txn(error)}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setBedFor(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">{tx("Annuler")}</button>
            <button type="button" onClick={addBed} disabled={!bedCode.trim()} className="rounded-xl bg-aulia-teal px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{tx("Ajouter")}</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={Boolean(deleteTarget) || Boolean(deleteOperating)} onClose={() => { setDeleteTarget(null); setDeleteOperating(null); }} className="max-w-md p-0">
        <div className="p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Supprimer")} {deleteTarget ? tr("la salle {0}", deleteTarget.name || deleteTarget.number) : tr("le bloc {0}", deleteOperating?.name ?? "")} ?</h3>
          <p className="mt-2 text-sm text-slate-500">{tx("Cette action est définitive. Une salle avec un lit occupé ne peut pas être supprimée.")}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => { setDeleteTarget(null); setDeleteOperating(null); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">{tx("Annuler")}</button>
            <button type="button" onClick={deleteTarget ? removeRoom : removeOperatingRoom} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">{tx("Supprimer")}</button>
          </div>
        </div>
      </Modal>
    </AdminPageShell>
  );
}

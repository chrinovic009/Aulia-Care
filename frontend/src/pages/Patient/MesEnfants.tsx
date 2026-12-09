import { useEffect, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { ChildLink, fetchMyChildren } from "../../api/patient";
import { tx, txn } from "../../i18n";

const dateTime = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("fr-CD", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
const label: Record<string, string> = {
  ACTIVE: "Montre active",
  PENDING_PAYMENT: "Paiement en attente",
  OVERDUE: "Abonnement expiré",
  CANCELLED: "Abonnement annulé",
};

export default function MesEnfants() {
  const [children, setChildren] = useState<ChildLink[]>([]);
  const [error, setError] = useState("");
  const [pairingChild, setPairingChild] = useState<ChildLink["child"] | null>(
    null,
  );
  useEffect(() => {
    const load = async () => {
      try {
        setChildren(await fetchMyChildren());
        setError("");
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Impossible de charger les liens parent-enfant.",
        );
      }
    };
    void load();
    window.addEventListener("aulia:parent-child-link.activated", load);
    window.addEventListener("aulia:wearable.measurement", load);
    return () => {
      window.removeEventListener("aulia:parent-child-link.activated", load);
      window.removeEventListener("aulia:wearable.measurement", load);
    };
  }, []);
  return (
    <div className="space-y-6">
      <PageMeta
        title={tx("Mes enfants | Aulia Care")}
        description={tx("Supervision parent-enfant sécurisée.")}
      />
      <section className="aulia-card p-5 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-wide text-aulia-teal">
          {tx("Supervision familiale sécurisée")}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
          {tx("Mes enfants suivis")}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">
          {tx("Seuls les enfants liés à votre compte par un couplage validé apparaissent ici.")}
        </p>
      </section>
      {error ? (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {txn(error)}
        </div>
      ) : null}
      <section className="grid gap-5 xl:grid-cols-2">
        {children.length ? (
          children.map((link) => {
            const device = link.child.wearableDevices[0];
            const subscription = device?.subscriptions?.[0];
            const days = subscription
              ? Math.max(
                  0,
                  Math.ceil(
                    (new Date(subscription.periodEndAt).getTime() -
                      Date.now()) /
                      86_400_000,
                  ),
                )
              : null;
            return (
              <article key={link.id} className="aulia-card p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                      {txn(link.child.firstName)} {txn(link.child.lastName)}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {tx("Lien validé le")} {txn(dateTime(link.acceptedAt))}
                    </p>
                  </div>
                  <span className="rounded-full bg-aulia-mist px-3 py-1 text-xs font-semibold text-aulia-teal dark:bg-aulia-teal/15">
                    {tx("Accès autorisé")}
                  </span>
                </div>
                {device ? (
                  <div className="mt-5 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                    <p className="font-medium text-slate-900 dark:text-white">
                      {txn(device.displayName) || tx("Montre Aulia de l’enfant")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {tx("Dernière connexion :")} {txn(dateTime(device.lastSeenAt))}
                    </p>
                    <p
                      className={
                        subscription?.status === "ACTIVE"
                          ? "mt-3 text-sm font-semibold text-aulia-teal dark:text-aulia-mist"
                          : "mt-3 text-sm font-semibold text-amber-700 dark:text-amber-300"
                      }
                    >
                      {subscription
                        ? `${label[subscription.status] || "État à vérifier"}${subscription.status === "ACTIVE" ? ` · ${days} jour(s) restant(s)` : ""}`
                        : tx("Abonnement de la montre à vérifier")}
                    </p>
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {device.measurements
                        .slice(0, 4)
                        .map((measurement, index) => (
                          <div
                            key={`${measurement.metric}-${index}`}
                            className="rounded-xl bg-aulia-mist/60 p-3 dark:bg-white/5"
                          >
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                  {txn(measurement.metric.replace(/_/g, " "))}
                            </p>
                            <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                              {txn(measurement.value)} {txn(measurement.unit)}
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 rounded-2xl border border-dashed border-aulia-teal/40 bg-aulia-mist/35 p-4 dark:bg-aulia-teal/10">
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">
                      {tx("Aucune montre Aulia associée")}
                    </p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">
                      {tx("Demandez la connexion à la réception : elle sélectionnera votre enfant dans son dossier et scannera une montre Aulia disponible.")}
                    </p>
                    <button
                      onClick={() => setPairingChild(link.child)}
                      className="mt-3 rounded-xl bg-aulia-navy px-3 py-2 text-sm font-semibold text-white"
                    >
                      {tx("Ajouter une montre pour cet enfant")}
                    </button>
                  </div>
                )}
                <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:bg-amber-950/35 dark:text-amber-200">
                  {tx("Ces indicateurs ne remplacent pas une évaluation médicale. En cas de signe inquiétant, contactez les urgences.")}
                </p>
              </article>
            );
          })
        ) : (
          <article className="aulia-card col-span-full p-6 text-sm leading-6 text-slate-500 dark:text-slate-400">
            {tx("Aucun enfant n’est encore lié à votre compte. Demandez à la réception d’initier le couplage sécurisé.")}
          </article>
        )}
      </section>
      {pairingChild && (
        <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/60 p-4">
          <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wide text-aulia-teal">
              {tx("Connexion à la réception")}
            </p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">
              {tx("Montre pour")} {txn(pairingChild.firstName)} {txn(pairingChild.lastName)}
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
              {tx("Présentez-vous à la réception avec l’enfant et sa montre Aulia. La réceptionniste recherchera son nom dans le dossier, scannerera le code Aulia de la montre et vous confirmera l’abonnement mensuel. Vous n’avez aucun code technique à saisir.")}
            </p>
            <button
              onClick={() => setPairingChild(null)}
              className="mt-5 rounded-xl bg-aulia-navy px-4 py-2 text-sm font-semibold text-white"
            >
              {tx("Compris")}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

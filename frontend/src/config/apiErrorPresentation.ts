/**
 * Turns any failed request into a notice the user understands: what happened
 * (title), why and what to do (message), an icon of the kind of problem, and,
 * for an unexpected server error, the reference written in the server log.
 * Pure logic: no React, no fetch.
 */
export type ErrorIcon =
  | "offline" | "timeout" | "form" | "session" | "forbidden" | "notFound"
  | "duplicate" | "linked" | "tooLarge" | "tooMany" | "database" | "server" | "offDuty";

export type ErrorPresentation = { icon: ErrorIcon; title: string; message: string; hint?: string; reference?: string };

export type FailureInput = {
  /** HTTP status; absent when the request never reached the server. */
  status?: number;
  /** Parsed error body: { message, code, reference, error } from the API. */
  body?: unknown;
  /** Message already known (network error, timeout). */
  message?: string;
  method?: string;
  kind?: "network" | "timeout";
};

/** Default English texts of the frameworks, never shown as is. */
const GENERIC = /^(internal server error|bad request|forbidden( resource)?|unauthorized|not found|conflict|too many requests|service unavailable|bad gateway|gateway timeout|payload too large|request entity too large|unprocessable entity|failed to fetch|network ?error|load failed|thrott?ler ?exception.*|cannot (get|post|put|patch|delete) .*|erreur http \d+|http \d+)$/i;

const FIELD = /^([a-zA-Z0-9_.[\]]+) (must|should|is not|has to|each value)/;

const unsavedSuffix = (method?: string) => (method && method.toUpperCase() !== "GET" ? " Aucune modification n’a été enregistrée." : "");

/** The server's own explanation, when it is a real sentence (not a framework default). */
function serverMessage(body: unknown, fallback?: string): string | null {
  const value = (body ?? {}) as { message?: unknown };
  const raw = Array.isArray(value.message)
    ? value.message.map((item) => {
        const text = String(item);
        const match = FIELD.exec(text);
        // class-validator messages are in English: name the field in plain French.
        return match ? `Le champ « ${match[1]} » est absent ou invalide.` : text;
      }).filter((text, index, all) => all.indexOf(text) === index).join(" ")
    : typeof value.message === "string" ? value.message : fallback ?? "";
  const text = raw.trim();
  if (!text || GENERIC.test(text)) return null;
  return text;
}

export function presentApiFailure(input: FailureInput): ErrorPresentation {
  const body = (input.body ?? {}) as { code?: unknown; reference?: unknown };
  const code = typeof body.code === "string" ? body.code : "";
  const reference = typeof body.reference === "string" ? body.reference : undefined;
  const said = serverMessage(input.body, input.message);
  const status = input.status ?? 0;
  const unsaved = unsavedSuffix(input.method);

  if (input.kind === "timeout") {
    return { icon: "timeout", title: "Le serveur met trop de temps à répondre", message: `La demande a été abandonnée après 10 secondes.${unsaved}`, hint: "Le serveur est peut-être en train de démarrer ou très occupé : patientez un instant puis recommencez." };
  }
  if (input.kind === "network" || status === 0) {
    return { icon: "offline", title: "Connexion au serveur impossible", message: `Le serveur Aulia Care n’a pas pu être joint.${unsaved}`, hint: "Vérifiez le câble ou le Wi-Fi de ce poste, puis que le serveur de la clinique est allumé." };
  }
  if (status === 401) {
    return { icon: "session", title: "Session expirée", message: "Votre session n’est plus valide.", hint: "Reconnectez-vous puis recommencez l’action." };
  }
  if (code === "OFF_DUTY" || /hors poste|départ validé/i.test(said ?? "")) {
    return { icon: "offDuty", title: "Vous n’êtes plus en poste", message: said ?? "Votre départ est validé : la session est en lecture seule.", hint: "Pointez votre arrivée au prochain poste pour modifier à nouveau." };
  }
  if (status === 403 || code === "ACCESS_DENIED") {
    return { icon: "forbidden", title: "Accès refusé", message: said ?? `Votre rôle ne permet pas cette action.${unsaved}`, hint: "Si vous devriez y avoir accès, demandez à l’administrateur de vérifier votre rôle." };
  }
  if (status === 404 || code === "NOT_FOUND") {
    return { icon: "notFound", title: "Élément introuvable", message: said ?? "Ce que vous cherchez n’existe plus ou a été déplacé.", hint: "Actualisez la page : il a peut-être été supprimé ou modifié entre-temps." };
  }
  if (code === "DUPLICATE") {
    return { icon: "duplicate", title: "Cet élément existe déjà", message: said ?? "Un élément identique existe déjà.", hint: "Modifiez l’élément existant ou choisissez une autre valeur." };
  }
  if (code === "LINKED_DATA") {
    return { icon: "linked", title: "Élément lié à d’autres données", message: said ?? "Cet élément est utilisé ailleurs et ne peut pas être supprimé ainsi.", hint: "Désactivez-le plutôt que de le supprimer." };
  }
  if (status === 409) {
    return { icon: "duplicate", title: "Action en conflit", message: said ?? `Les données ont changé entre-temps.${unsaved}`, hint: "Actualisez la page puis recommencez." };
  }
  if (status === 413) {
    return { icon: "tooLarge", title: "Fichier trop volumineux", message: said ?? `Le fichier envoyé dépasse la taille autorisée.${unsaved}`, hint: "Réduisez la taille du fichier (photo moins lourde, PDF compressé) puis recommencez." };
  }
  if (status === 429) {
    return { icon: "tooMany", title: "Trop de tentatives", message: said ?? "Trop de demandes en peu de temps.", hint: "Patientez une minute puis recommencez." };
  }
  if (status === 400 || status === 422 || code === "INVALID_DATA" || code === "VALUE_TOO_LONG") {
    return { icon: "form", title: "Informations à corriger", message: `${said ?? "Une information est manquante ou invalide."}${unsaved}`, hint: "Corrigez le formulaire puis recommencez." };
  }
  if (code.startsWith("DATABASE_") || status === 503) {
    return { icon: "database", title: code === "DATABASE_OUTDATED" ? "Base de données à mettre à jour" : "Base de données indisponible", message: said ?? `La base de données ne répond pas pour le moment.${unsaved}`, hint: code === "DATABASE_OUTDATED" ? "Prévenez l’administrateur technique." : "Patientez une minute puis recommencez.", reference };
  }
  if (status === 502 || status === 504) {
    return { icon: "server", title: "Serveur injoignable", message: `Le serveur d’Aulia Care ne répond pas : il redémarre peut-être.${unsaved}`, hint: "Patientez une minute puis recommencez." };
  }
  if (status >= 500) {
    return { icon: "server", title: "Erreur du serveur", message: said ?? `Le serveur a rencontré une erreur inattendue.${unsaved}`, hint: reference ? "Si cela se reproduit, signalez-le avec la référence ci-dessous." : "Si cela se reproduit, signalez-le à l’équipe Aulia Care.", reference };
  }
  return { icon: "form", title: "Action non effectuée", message: `${said ?? "La demande n’a pas abouti."}${unsaved}` };
}

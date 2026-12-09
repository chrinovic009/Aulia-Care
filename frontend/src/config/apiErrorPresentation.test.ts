import assert from "node:assert/strict";
import test from "node:test";
import { presentApiFailure } from "./apiErrorPresentation";

test("Une erreur serveur n’affiche jamais « Internal server error » mais une explication et la référence", () => {
  const notice = presentApiFailure({ status: 500, method: "POST", body: { statusCode: 500, message: "Internal server error" } });
  assert.equal(notice.icon, "server");
  assert.equal(notice.title, "Erreur du serveur");
  assert.doesNotMatch(`${notice.title} ${notice.message}`, /internal server error/i);
  const traced = presentApiFailure({ status: 500, body: { code: "INTERNAL", message: "Le serveur a rencontré une erreur inattendue.", reference: "A1B2C3D4" } });
  assert.equal(traced.reference, "A1B2C3D4");
});

test("Chaque type d’erreur a son titre et son icône", () => {
  assert.equal(presentApiFailure({ status: 409, body: { code: "DUPLICATE", message: "Un élément identique existe déjà (même nom)." } }).icon, "duplicate");
  assert.equal(presentApiFailure({ status: 403, body: { message: "Forbidden resource" } }).message, "Votre rôle ne permet pas cette action.");
  assert.equal(presentApiFailure({ status: 404, body: { message: "Cannot GET /api/inconnu" } }).title, "Élément introuvable");
  assert.equal(presentApiFailure({ kind: "timeout" }).icon, "timeout");
  assert.equal(presentApiFailure({ kind: "network", message: "Failed to fetch" }).title, "Connexion au serveur impossible");
  assert.equal(presentApiFailure({ status: 503, body: { code: "DATABASE_OUTDATED", message: "La base n’est pas à jour." } }).title, "Base de données à mettre à jour");
});

test("Les messages de validation en anglais nomment le champ en français", () => {
  const notice = presentApiFailure({ status: 400, method: "POST", body: { message: ["name must be a string", "price must not be less than 0"] } });
  assert.equal(notice.title, "Informations à corriger");
  assert.match(notice.message, /Le champ « name » est absent ou invalide\. Le champ « price » est absent ou invalide\./);
  assert.match(notice.message, /Aucune modification n’a été enregistrée/);
});

test("Le message métier du serveur est gardé tel quel", () => {
  const notice = presentApiFailure({ status: 400, method: "POST", body: { message: "La consultation prénatale concerne uniquement les femmes." } });
  assert.match(notice.message, /^La consultation prénatale concerne uniquement les femmes\./);
});

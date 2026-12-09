import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { __setDictionaryForTests, appLocale, tr, tx, txn } from "./index";

const dictionary = {
  Patients: "Patients",
  "Nouvelle consultation": "New consultation",
  "{0} patients en attente": "{0} waiting patients",
  "Rendez-vous le {0} : {1}.": "Appointment on {0}: {1}.",
  "Motif : {0}": "Reason: {0}",
  "{0} SA": "{0} wks",
  Urgent: "Urgent",
};

test("French is returned untouched", () => {
  __setDictionaryForTests("fr", dictionary);
  assert.equal(tx("Nouvelle consultation"), "Nouvelle consultation");
  assert.equal(tr("{0} patients en attente", 3), "3 patients en attente");
  assert.equal(appLocale(), "fr-FR");
});

test("English uses the dictionary and keeps surrounding spaces", () => {
  __setDictionaryForTests("en", dictionary);
  assert.equal(tx("Nouvelle consultation"), "New consultation");
  assert.equal(tx("  Nouvelle consultation "), "  New consultation ");
  assert.equal(appLocale(), "en-GB");
});

test("an unknown text falls back to the French original", () => {
  __setDictionaryForTests("en", dictionary);
  assert.equal(tx("Texte absent du dictionnaire"), "Texte absent du dictionnaire");
});

test("templates fill their slots, including reordered or rendered text", () => {
  __setDictionaryForTests("en", dictionary);
  assert.equal(tr("{0} patients en attente", 4), "4 waiting patients");
  assert.equal(tr("Rendez-vous le {0} : {1}.", "12/03", "10:00"), "Appointment on 12/03: 10:00.");
  // Already-rendered French text (e.g. a server message) is matched against the templates.
  assert.equal(tx("Motif : Urgent"), "Reason: Urgent");
});

test("templates made almost only of slots never rewrite ordinary names", () => {
  __setDictionaryForTests("en", dictionary);
  assert.equal(tx("32 SA"), "32 wks");
  assert.equal(tx("Pharmacie Centrale SA"), "Pharmacie Centrale SA");
});

test("txn only translates strings", () => {
  __setDictionaryForTests("en", dictionary);
  assert.equal(txn("Patients"), "Patients");
  assert.equal(txn(42), 42);
  assert.equal(txn(null), null);
});

test("every English template keeps the slots of its French key", () => {
  const en = JSON.parse(readFileSync(new URL("./en.json", import.meta.url), "utf8")) as Record<string, string>;
  const slots = (value: string) => (value.match(/\{\d+\}/g) ?? []).sort().join(",");
  const broken = Object.entries(en).filter(([fr, english]) => slots(fr) !== slots(english));
  assert.deepEqual(broken, []);
});

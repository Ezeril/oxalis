// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { codeUrl, describe, isFound, shelf, type PluginView, type SharedPlugin } from "../src/library.ts";
import { pluginsChanged } from "../src/settings.ts";

const shared = (id: string, version = "1.0.0"): SharedPlugin => ({
  id, name: id.toUpperCase(), version, descriptions: { fr: "Bonjour", en: "Hello", zh: "你好" }, authors: [], permissions: ["styles"],
});

const view = (id: string, change: Partial<PluginView> = {}): PluginView => ({
  id, name: id, description: "Local", authors: [], version: "1.0.0", permissions: [], settings: [], required: false, enabled: false,
  state: "stopped", error: null, personal: true, library: true, broken: false, ...change,
});

test("la description suit la langue, puis l'anglais, puis le français", () => {
  assert.equal(describe(shared("a"), "fr"), "Bonjour");
  assert.equal(describe(shared("a"), "zh-TW"), "你好");
  assert.equal(describe(shared("a"), "de"), "Hello");
  assert.equal(describe({ ...shared("a"), descriptions: { fr: "Bonjour" } }, "de"), "Bonjour");
});

test("la recherche ignore les accents, la casse et l'ordre des mots", () => {
  const about = "Réglages d'été\nFloute les images\nrideau\nDJEDJE";
  for (const query of ["", "  ", "REGLAGES", "réglages", "images floute", "djed", "ride"]) assert.equal(isFound(query, about), true, query);
  for (const query of ["musique", "images musique"]) assert.equal(isFound(query, about), false, query);
  assert.equal(isFound("プラグ", "プラグイン"), true);
});

test("le lien vers le code reste sur le site d'Oxalis, dans une langue traduite", () => {
  const site = "https://oxalis.officiel-dev.workers.dev/";
  assert.equal(codeUrl("rideau", "fr"), `${site}plugins#rideau`);
  assert.equal(codeUrl("rideau", "zh-CN"), `${site}zh/plugins#rideau`);
  assert.equal(codeUrl("rideau", "de"), `${site}en/plugins#rideau`);
  const rust = readFileSync(new URL("../../apps/oxalis-desktop/src/library.rs", import.meta.url), "utf8");
  assert.ok(rust.includes(`"${site}catalogue"`));
});

test("la bibliothèque réunit les plugins installés et ceux à installer", () => {
  const items = shelf([view("double-click", { personal: false, library: false }), view("b"), view("mien", { library: false })],
    [shared("c"), shared("b", "1.1.0"), shared("mien")], "fr");
  assert.deepEqual(items.map(({ folder, installed, outdated }) => [folder, installed, outdated]), [["b", true, true], ["c", false, false]]);
  assert.equal(items[0]?.plugin.version, "1.0.0");
  assert.equal(items[0]?.plugin.description, "Bonjour");
});

test("sans connexion, les plugins installés restent affichés", () => {
  const [item, ...rest] = shelf([view("b", { enabled: true })], [], "fr");
  assert.equal(rest.length, 0);
  assert.equal(item?.plugin.enabled, true);
  assert.equal(item?.plugin.description, "Local");
  assert.deepEqual([item?.installed, item?.outdated, item?.shared], [true, false, false]);
});

test("un plugin de la bibliothèque en panne garde son dossier et peut être mis à jour", () => {
  const [item] = shelf([view("!b", { broken: true, version: "", state: "failed" })], [shared("b")], "fr");
  assert.deepEqual([item?.folder, item?.installed, item?.outdated], ["b", true, true]);
});

test("installer ou supprimer un plugin éteint ne demande pas de redémarrer", () => {
  assert.equal(pluginsChanged({}, { b: false }), false);
  assert.equal(pluginsChanged({ b: false }, {}), false);
  assert.equal(pluginsChanged({}, { b: true }), true);
  assert.equal(pluginsChanged({ b: true }, {}), true);
});

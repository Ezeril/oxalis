// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startPluginAssets } from "../src/plugin-assets.ts";
import { changeSetting, onSetting, readSetting, scopeStyle, settingsCss, startPluginSettings, type SettingState } from "../src/plugin-settings.ts";
import { changePlugin } from "../src/settings.ts";

const SETTINGS: readonly SettingState[] = [
  { id: "couleur", type: "color", value: "#a78bfa" },
  { id: "gras", type: "toggle", value: true },
  { id: "mot", type: "text", value: "Salut" },
];

const unexpected = (error: unknown): never => assert.fail(String(error));

function fakePage(t: TestContext) {
  const styles: { textContent: string }[] = [];
  const document = {
    readyState: "complete",
    adoptedStyleSheets: [] as { css: string }[],
    createElement: () => ({ textContent: "", setAttribute() {} }),
    documentElement: { append: (style: { textContent: string }) => styles.push(style) },
  };
  const ran: unknown[] = [];
  class CSSStyleSheet {
    css = "";
    replaceSync(css: string): void {
      this.css = css;
    }
  }
  for (const [name, value] of Object.entries({ document, CSSStyleSheet, ran })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  t.mock.method(console, "info", () => {});
  const warnings = t.mock.method(console, "warn", () => {});
  return { styles, ran, sheets: document.adoptedStyleSheets, page: document, warnings };
}

test("un réglage change la feuille de style et prévient le script", async (t) => {
  const { page } = fakePage(t);
  startPluginSettings("vif", SETTINGS);
  const css = (): string => page.adoptedStyleSheets[0]!.css;
  assert.equal(css(), ':root{--oxalis-vif--couleur:#a78bfa;--oxalis-vif--gras:1;--oxalis-vif--mot:"Salut"}');

  const seen: unknown[] = [];
  const stop = onSetting("vif", "couleur", (value) => seen.push(value), unexpected);
  changeSetting("vif", "couleur", "#00ccff");
  changeSetting("vif", "couleur", "#00ccff");
  changeSetting("vif", "gras", false);
  assert.deepEqual(seen, ["#a78bfa", "#00ccff"]);
  assert.equal(readSetting("vif", "couleur"), "#00ccff");
  assert.match(css(), /couleur:#00ccff;--oxalis-vif--gras:0;/);

  stop();
  changeSetting("vif", "couleur", "#ffffff");
  assert.equal(seen.length, 2);
  assert.equal(SETTINGS[0]!.value, "#a78bfa", "les valeurs reçues ne sont pas modifiées");
});

test("un plugin arrêté ou un réglage inconnu est ignoré", (t) => {
  fakePage(t);
  startPluginSettings("connu", SETTINGS);
  assert.doesNotThrow(() => changeSetting("absent", "couleur", "#ffffff"));
  assert.doesNotThrow(() => changeSetting("connu", "taille", "#ffffff"));
  assert.throws(() => readSetting("connu", "taille"), /réglage « taille » absent de plugin.toml/);
});

test("une erreur dans une fonction n'empêche pas les autres", async (t) => {
  fakePage(t);
  startPluginSettings("fragile", SETTINGS);
  const problems: unknown[] = [], seen: unknown[] = [];
  onSetting("fragile", "gras", () => { throw new Error("x"); }, (error) => problems.push(error));
  onSetting("fragile", "gras", (value) => seen.push(value), unexpected);
  changeSetting("fragile", "gras", false);
  await Promise.resolve();
  assert.deepEqual([problems.length, seen], [2, [true, false]]);
});

test("un texte ne peut pas sortir de sa valeur dans la feuille de style", () => {
  const css = settingsCss("a", [{ id: "mot", type: "text", value: '"}\\body{\n' }]);
  assert.equal(css, ':root{--oxalis-a--mot:"\\22 }\\5c body{\\a "}');
});

test("chaque plugin garde ses propres variables", () => {
  assert.equal(scopeStyle("a", "b{color:var(--oxalis-couleur);--x--oxalis-non:1}"), "b{color:var(--oxalis-a--couleur);--x--oxalis-non:1}");
});

test("le script et le style d'un plugin lisent ses réglages", (t) => {
  const { styles, ran, warnings } = fakePage(t);
  const script = "ran.push(oxalis.setting('mot')); oxalis.onSetting('couleur', (value) => ran.push(value)); oxalis.setting('absent');";
  startPluginAssets([
    { id: "double", style: "b{color:var(--oxalis-couleur)}", script, settings: [...SETTINGS] },
    { id: "simple", style: "b{color:var(--oxalis-couleur)}", script: null, settings: [] },
  ]);
  changeSetting("double", "couleur", "#00ccff");
  assert.deepEqual(ran, ["Salut", "#a78bfa", "#00ccff"]);
  assert.deepEqual(styles.map(({ textContent }) => textContent), ["b{color:var(--oxalis-double--couleur)}", "b{color:var(--oxalis-couleur)}"]);
  assert.equal(warnings.mock.callCount(), 1);
});

test("un réglage enregistré ne change ni les autres ni l'activation", () => {
  const saved = { enabled: true, settings: { mot: "Salut", couleur: "#a78bfa" } };
  assert.deepEqual(changePlugin(saved, { id: "a", settings: { couleur: "#00ccff" } }), { enabled: true, settings: { mot: "Salut", couleur: "#00ccff" } });
  assert.deepEqual(changePlugin(saved, { id: "a", enabled: false }), { enabled: false, settings: saved.settings });
  assert.deepEqual(changePlugin(undefined, { id: "a", settings: { gras: true } }, true), { enabled: true, settings: { gras: true } });
});

test("les types de réglage sont les mêmes dans la page et en Rust", () => {
  const rust = readFileSync(new URL("../../crates/oxalis-plugin-api/src/lib.rs", import.meta.url), "utf8");
  const kinds = /pub enum SettingKind \{([^}]*)\}/.exec(rust)?.[1] ?? "";
  assert.deepEqual(Array.from(kinds.matchAll(/(\w+),/g), (match) => match[1]!.toLowerCase()), SETTINGS.map(({ type }) => type));
});

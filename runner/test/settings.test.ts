// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { LANGUAGES, PLUGIN_TEXTS } from "../src/i18n.ts";
import {
  clientChoices, CREATORS, engineVersion, INTERNAL_PLUGIN, isSettingsShortcut, matchesSearch, needsRestart, PAGES, profileUrl, SECTIONS,
} from "../src/settings.ts";

const CTRL_COMMA = {
  key: ",",
  ctrlKey: true,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
};

test("Ctrl+, est reconnu seul", () => {
  assert.equal(isSettingsShortcut(CTRL_COMMA), true);
});

test("une virgule tapée ou une autre combinaison n'ouvre pas les réglages", () => {
  for (const change of [
    { ctrlKey: false },
    { altKey: true },
    { shiftKey: true },
    { metaKey: true },
    { repeat: true },
    { isComposing: true },
    { defaultPrevented: true },
    { key: "k" },
  ]) {
    assert.equal(isSettingsShortcut({ ...CTRL_COMMA, ...change }), false, JSON.stringify(change));
  }
});

test("les entrées Oxalis suivent la recherche des réglages", () => {
  for (const query of ["", "  ", "oxa", "OXALIS", "propos"]) assert.equal(matchesSearch(query, "À propos"), true, query);
  for (const query of ["langue", "oxalis x", "plugins"]) assert.equal(matchesSearch(query, "À propos"), false, query);
});

test("la catégorie contient les paramètres, l'à propos et les plugins", () => {
  assert.deepEqual(PAGES.map(({ id }) => id), ["settings", "about", "plugins"]);
});

test("la version du moteur d'affichage est lue dans la page", () => {
  assert.equal(engineVersion("Mozilla/5.0 Chrome/154.0.0.0 Safari/537.36 Edg/154.0.0.0"), "WebView2 154");
  assert.equal(engineVersion("inconnu"), "WebView2");
});

test("chaque option de la configuration Rust est proposée dans la page Oxalis", () => {
  const source = readFileSync(new URL("../../crates/oxalis-config/src/lib.rs", import.meta.url), "utf8");
  const general = /pub struct GeneralConfig \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
  const options = Array.from(general.matchAll(/pub (\w+): bool,/g), (match) => match[1]);
  assert.ok(options.length > 0, "structure GeneralConfig introuvable");
  assert.deepEqual(SECTIONS.flatMap((section) => section.options).sort(), options.sort());
});

test("les créateurs sont les mêmes dans la page et côté Rust", () => {
  const source = readFileSync(new URL("../../apps/oxalis-desktop/src/plugins.rs", import.meta.url), "utf8");
  const list = source.slice(source.indexOf("fn creators()"), source.indexOf("struct "));
  const creators = Array.from(list.matchAll(/Author::new\("(\w+)"\)\.discord\("(\d+)"\)/g), ([, name, discord]) => ({ name, discord }));
  assert.deepEqual(creators, CREATORS);
});

test("un profil ne s'ouvre qu'avec un vrai identifiant Discord", () => {
  for (const { discord } of CREATORS) assert.equal(profileUrl(discord), `https://discord.com/users/${discord}`);
  for (const bad of [null, "", "123", "../../login", "638010023087177729/x"]) assert.equal(profileUrl(bad), null, String(bad));
});

test("chaque plugin intégré est traduit, sauf la vérification interne", () => {
  const source = readFileSync(new URL("../../apps/oxalis-desktop/src/plugins.rs", import.meta.url), "utf8");
  const ids = Array.from(source.matchAll(/PluginManifest::new\(\s*"([\w-]+)"/g), (match) => match[1]);
  assert.deepEqual(ids.sort(), [INTERNAL_PLUGIN, ...Object.keys(PLUGIN_TEXTS)].sort());
});

test("la liste des versions garde une adresse personnalisée", () => {
  const text = LANGUAGES.en();
  assert.deepEqual(clientChoices("https://discord.com/app", text).map(({ url }) => url), [
    "https://discord.com/app", "https://ptb.discord.com/app", "https://canary.discord.com/app",
  ]);
  const custom = "https://discord.com/channels/@me";
  assert.deepEqual(clientChoices(custom, text).at(-1), { url: custom, label: custom });
});

test("le redémarrage n'est demandé que si un réglage diffère du démarrage", () => {
  const started = {
    client_url: "https://discord.com/app", safe_mode: false, start_minimized: false, custom_titlebar: true,
    screen_share_picker: true, taskbar_badge: true, taskbar_flash: true,
    always_on_top: false, blur_inactive: false, night_filter: false, title_clock: false,
  };
  assert.equal(needsRestart(started, { ...started }), false);
  assert.equal(needsRestart(started, { ...started, taskbar_flash: false }), true);
  assert.equal(needsRestart(started, { ...started, always_on_top: true, blur_inactive: true, night_filter: true, title_clock: true }), false);
});

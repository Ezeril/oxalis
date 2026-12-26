// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { currentStrings, LANGUAGES, memberCountLabel, pickLanguage, type Language } from "../src/i18n.ts";

const DISCORD: Readonly<Record<string, Language>> = {
  "en-US": "en", "en-GB": "en", "zh-CN": "zh-CN", "zh-TW": "zh-TW", cs: "cs", da: "da", nl: "nl", fr: "fr", de: "de", el: "el",
  hu: "hu", it: "it", ja: "ja", ko: "ko", no: "no", hr: "hr", pl: "pl", "pt-BR": "pt", ru: "ru", "es-ES": "es", "es-419": "es",
  "sv-SE": "sv", tr: "tr", bg: "bg", uk: "uk", fi: "fi", ro: "ro", lt: "lt", th: "th", vi: "vi", hi: "hi",
};

const show = (lang: string): void => {
  Object.defineProperty(globalThis, "document", { value: { documentElement: { lang } }, configurable: true, writable: true });
};

const flat = (strings: object): Map<string, string> => new Map(Object.entries(strings).flatMap(([key, value]) =>
  typeof value === "string" ? [[key, value] as const] : Object.entries(value as object).map(([part, text]) => [`${key}.${part}`, String(text)] as const)));

test("chaque langue proposée par Discord a ses textes", () => {
  for (const [locale, expected] of Object.entries(DISCORD)) assert.equal(pickLanguage(locale), expected, locale);
  assert.deepEqual([...new Set(Object.values(DISCORD))].sort(), Object.keys(LANGUAGES).sort());
});

test("les variantes sont reconnues, une langue inconnue donne l'anglais", () => {
  for (const [locale, expected] of [
    ["DE", "de"], ["pt-PT", "pt"], ["zh", "zh-CN"], ["zh-Hant-HK", "zh-TW"], ["zh_tw", "zh-TW"],
    ["ar", "en"], ["", "en"], ["constructor", "en"],
  ] as const) assert.equal(pickLanguage(locale), expected, locale);
});

test("les textes suivent un changement de langue", () => {
  show("ja");
  assert.equal(currentStrings().text.settings, "設定");
  assert.equal(currentStrings(), currentStrings(), "les textes ne sont créés qu'une fois");
  show("fr");
  assert.equal(currentStrings().text.settings, "Paramètres");
});

test("aucun texte ne manque, ne reste en anglais ni ne perd son nombre", () => {
  const shared = new Set(["Notifications", "Canary (experimental)", "fps", "Plugins", "Version", "{count} online"]);
  const dutch = new Set(["Comfort", "Updates", "Later"]);
  const english = flat(LANGUAGES.en());
  const holes = (text: string): string[] => (text.match(/\{\w+\}|Ctrl \+ V/g) ?? []).sort();
  for (const [language, strings] of Object.entries(LANGUAGES)) {
    const texts = flat(strings());
    for (const [key, original] of english) {
      const text = texts.get(key) ?? (key.startsWith("membersTotal.") ? texts.get("membersTotal.other") : undefined) ?? "";
      assert.ok(text.trim(), `${language}.${key} manque`);
      assert.deepEqual(holes(text), key === "pasteError" ? holes(original).filter(() => language !== "de") : holes(original), `${language}.${key}`);
      if (language !== "en" && !shared.has(text) && !(language === "nl" && dutch.has(text))) assert.notEqual(text, original, `${language}.${key} non traduit`);
    }
  }
});

test("chaque langue a toutes ses formes de pluriel", () => {
  for (const [language, strings] of Object.entries(LANGUAGES)) {
    const forms = strings().membersTotal;
    const rules = new Intl.PluralRules(language);
    const used = new Set(Array.from({ length: 2000 }, (_, count) => rules.select(count)));
    for (const form of used) assert.ok(forms[form], `${language} : forme « ${form} » absente`);
  }
});

test("les nombres de membres s'accordent et suivent la région", () => {
  const label = (lang: string, kind: "online" | "total" | "voice", count: number): string => {
    show(lang);
    return memberCountLabel(kind, count).label.replace(/\s/g, " ");
  };
  assert.deepEqual([1, 3, 5, 21].map((count) => label("ru", "total", count)), ["1 участник", "3 участника", "5 участников", "21 участник"]);
  assert.equal(label("ja", "online", 1234), "1,234人がオンライン");
  assert.equal(label("fr", "total", 1), "1 membre");
  assert.equal(label("es-419", "total", 12345), "12,345 miembros");
  assert.equal(label("es-ES", "total", 12345), "12.345 miembros");
  assert.equal(label("ar", "voice", 2).includes("in voice"), true);
  assert.equal(label("", "total", 1234), "1,234 members");
});

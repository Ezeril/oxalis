// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { startPluginAssets } from "../src/plugin-assets.ts";

function fakePage(t: TestContext) {
  const styles: { id: string; textContent: string }[] = [];
  const document = Object.assign(new EventTarget(), {
    readyState: "loading",
    createElement: () => ({ id: "", textContent: "", setAttribute(_: string, id: string) { this.id = id; } }),
    documentElement: { append: (style: { id: string; textContent: string }) => styles.push(style) },
  });
  const ran: string[] = [];
  for (const [name, value] of Object.entries({ document, ran })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  t.mock.method(console, "info", () => {});
  const warnings = t.mock.method(console, "warn", () => {});
  return { document, styles, ran, warnings: () => warnings.mock.calls.map((call) => String(call.arguments[0])) };
}

test("les plugins démarrent une seule fois, quand la page est prête", (t) => {
  const page = fakePage(t);
  startPluginAssets([{ id: "a", style: "b{}", script: "ran.push('a'); // fin", settings: [] }]);
  assert.deepEqual([page.styles.length, page.ran.length], [0, 0]);
  page.document.dispatchEvent(new Event("DOMContentLoaded"));
  page.document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.deepEqual(page.styles.map(({ id, textContent }) => [id, textContent]), [["a", "b{}"]]);
  assert.deepEqual(page.ran, ["a"]);
});

test("un script en erreur ou mal écrit n'arrête pas les autres plugins", (t) => {
  const page = fakePage(t);
  page.document.readyState = "complete";
  startPluginAssets([
    { id: "syntaxe", style: null, script: "}{", settings: [] },
    { id: "erreur", style: null, script: "throw new Error('x')", settings: [] },
    { id: "bon", style: null, script: "const prive = 1; ran.push('bon', typeof oxalis.loadUser, oxalis.title())", settings: [] },
  ]);
  assert.deepEqual(page.ran, ["bon", "function", "bon"]);
  assert.equal(page.warnings().length, 2);
  assert.equal("prive" in globalThis, false);
});

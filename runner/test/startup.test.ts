// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { start, type Boot } from "../src/index.ts";

const BOOT: Boot = {
  version: "0.0.0",
  safeMode: false,
  features: { customTitlebar: true, screenSharePicker: true },
  patches: [],
  plugins: [],
};

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function fakePage(t: TestContext, hostname = "discord.com") {
  const observed: unknown[] = [];
  const nativePicker = async (): Promise<void> => {};
  const devices = { getDisplayMedia: nativePicker };
  const document = Object.assign(new EventTarget(), { readyState: "loading", documentElement: null });

  setGlobal("window", new EventTarget());
  setGlobal("document", document);
  setGlobal("location", { hostname });
  setGlobal("navigator", { mediaDevices: devices });
  setGlobal("MutationObserver", class {
    observe(target: unknown): void {
      if (!target) throw new TypeError("parameter 1 is not of type 'Node'");
      observed.push(target);
    }
  });

  const errors = t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "info", () => {});
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  return {
    document,
    observed,
    errors: () => errors.mock.calls.map((call) => call.arguments.join(" ")),
    pickerReplaced: () => devices.getDisplayMedia !== nativePicker,
  };
}

test("démarre sans erreur avant que la page ait une racine", (t) => {
  const page = fakePage(t);
  start(BOOT);
  assert.deepEqual(page.errors(), []);
  assert.deepEqual(page.observed, [page.document]);
});

test("le partage d'écran suit son option et le mode sans échec", (t) => {
  for (const [safeMode, screenSharePicker, expected] of [
    [false, true, true],
    [false, false, false],
    [true, true, false],
  ] as const) {
    const page = fakePage(t);
    start({ ...BOOT, safeMode, features: { ...BOOT.features, screenSharePicker } });
    assert.equal(page.pickerReplaced(), expected, `safeMode=${safeMode} option=${screenSharePicker}`);
  }
});

test("le mode sans échec n'exécute aucun plugin", (t) => {
  for (const [safeMode, expected] of [[true, 0], [false, 1]] as const) {
    const page = fakePage(t);
    setGlobal("pluginRuns", 0);
    start({ ...BOOT, safeMode, plugins: [{ id: "demo", style: null, script: "pluginRuns++", settings: [] }] });
    Object.assign(page.document, { documentElement: { append() {} }, createElement: () => ({}) });
    page.document.dispatchEvent(new Event("DOMContentLoaded"));
    assert.equal((globalThis as { pluginRuns?: number }).pluginRuns, expected, `safeMode=${safeMode}`);
  }
});

test("ne fait rien hors des domaines officiels", (t) => {
  const page = fakePage(t, "discord.com.evil.example");
  start(BOOT);
  assert.equal(page.observed.length, 0);
  assert.equal(page.pickerReplaced(), false);
});

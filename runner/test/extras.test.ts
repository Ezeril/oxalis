// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { applyExtras, isNight, startExtras } from "../src/extras.ts";
import { formatTime } from "../src/titlebar.ts";

const OFF = { blur_inactive: false, night_filter: false, title_clock: false };

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

test("le filtre chaud couvre la nuit, de 21 h à 7 h", () => {
  const at = (hours: number, minutes = 0): boolean => isNight(new Date(2026, 0, 1, hours, minutes));
  for (const hours of [21, 23, 0, 3, 6]) assert.equal(at(hours), true, `${hours} h`);
  for (const hours of [7, 12, 20]) assert.equal(at(hours), false, `${hours} h`);
  assert.equal(at(20, 59), false);
  assert.equal(at(6, 59), true);
});

test("l'heure suit la langue de Discord", () => {
  const date = new Date(2026, 0, 1, 21, 5);
  assert.equal(formatTime(date, "fr"), "21:05");
  assert.match(formatTime(date, "en-US"), /^9:05\sPM$/);
  assert.doesNotThrow(() => formatTime(date, ""));
});

test("le flou suit le focus et l'heure de nuit pose son calque", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: new Date(2026, 0, 1, 20, 59, 30).getTime() });
  let focused = true;
  const layers = new Map<string, unknown>();
  const window = new EventTarget();
  setGlobal("window", window);
  setGlobal("document", Object.assign(new EventTarget(), {
    readyState: "complete",
    hasFocus: () => focused,
    getElementById: (id: string) => layers.get(id) ?? null,
    createElement: () => {
      const element = { id: "", style: { cssText: "" }, remove: () => void layers.delete(element.id) };
      return element;
    },
    documentElement: { lang: "fr", append: (element: { id: string }) => void layers.set(element.id, element) },
  }));
  const shown = (): string[] => [...layers.keys()].sort();

  applyExtras({ ...OFF, blur_inactive: true });
  focused = false;
  window.dispatchEvent(new Event("blur"));
  assert.deepEqual(shown(), []);

  focused = true;
  startExtras(async () => ({ ...OFF, blur_inactive: true, night_filter: true }));
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(shown(), []);

  focused = false;
  window.dispatchEvent(new Event("blur"));
  assert.deepEqual(shown(), ["oxalis-blur"]);
  focused = true;
  window.dispatchEvent(new Event("focus"));
  assert.deepEqual(shown(), []);

  focused = false;
  t.mock.timers.tick(1000);
  assert.deepEqual(shown(), ["oxalis-blur"]);
  focused = true;
  t.mock.timers.tick(1000);

  t.mock.timers.tick(30_000);
  assert.deepEqual(shown(), ["oxalis-night"]);

  applyExtras(OFF);
  focused = false;
  t.mock.timers.tick(5000);
  assert.deepEqual(shown(), []);
});

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import type { Has } from "../src/page.ts";

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

class FakeElement {
  isConnected = true;
  asked = 0;
  inside: string[];
  constructor(...inside: string[]) { this.inside = inside; }
  matches(selector: string): boolean { this.asked++; return this.inside[0] === selector; }
  querySelector(selector: string): object | null { return this.inside.includes(selector) ? {} : null; }
}

let observers = 0;
let frames: (() => void)[] = [];
let searches: string[] = [];
let errors: unknown[] = [];
let mutate = (..._: unknown[]): void => {};
let onPageChange: typeof import("../src/page.ts").onPageChange;

const paint = (): void => { for (const frame of frames.splice(0)) frame(); };

let copy = 0;
beforeEach(async () => {
  observers = 0;
  frames = [];
  searches = [];
  errors = [];
  setGlobal("Element", FakeElement);
  setGlobal("document", { querySelector: (selector: string) => { searches.push(selector); return null; } });
  setGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  setGlobal("reportError", (error: unknown) => errors.push(error));
  setGlobal("MutationObserver", class {
    constructor(callback: (records: object[]) => void) { mutate = (...addedNodes) => callback([{ addedNodes }]); }
    observe(target: unknown): void { assert.equal(target, document); observers++; }
  });
  ({ onPageChange } = await import(`../src/page.ts?${copy++}`));
});

test("un seul observateur et un seul passage par image pour tous", () => {
  const calls: string[] = [];
  onPageChange(() => calls.push("a"));
  onPageChange(() => calls.push("b"));
  for (let i = 0; i < 20; i++) mutate(new FakeElement());
  assert.deepEqual([observers, frames.length, calls], [1, 1, []]);
  paint();
  assert.deepEqual(calls, ["a", "b"]);
  mutate();
  paint();
  assert.equal(calls.length, 4);
});

test("cherche dans les seuls éléments ajoutés, une fois la page connue", () => {
  const found: boolean[] = [];
  onPageChange((has) => found.push(has(".x")));
  mutate();
  paint();
  assert.deepEqual([found, searches], [[false], [".x"]], "tout est lu la première fois");

  const removed = new FakeElement(".x");
  removed.isConnected = false;
  for (const nodes of [[{}], [new FakeElement(".y")], [removed], [new FakeElement(".x")], [new FakeElement(".y", ".x")]]) {
    mutate(...nodes);
    paint();
  }
  assert.deepEqual(found, [false, false, false, false, true, true]);
  assert.deepEqual(searches, [".x"], "la page entière n'est plus relue");
});

test("au-delà d'une limite, relit la page sans garder les éléments", () => {
  let has: Has = () => false;
  onPageChange((given) => { has = given; has(".x"); });
  mutate();
  paint();
  searches = [];
  const nodes = Array.from({ length: 500 }, () => new FakeElement());
  mutate(...nodes);
  paint();
  assert.deepEqual(searches, [".x"]);
  assert.equal(nodes.reduce((sum, node) => sum + node.asked, 0), 0);
});

test("une fonction en erreur ou arrêtée ne gêne pas les autres", () => {
  const calls: string[] = [];
  onPageChange(() => { throw new Error("x"); });
  const stop = onPageChange(() => { calls.push("a"); stop(); });
  onPageChange(() => calls.push("b"));
  mutate();
  paint();
  mutate();
  paint();
  assert.deepEqual([calls, errors.length], [["a", "b", "b"], 2]);
});

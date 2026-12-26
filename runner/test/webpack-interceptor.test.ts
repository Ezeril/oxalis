// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { installWebpackInterceptor, patchChunk, patchModuleFactories } from "../src/webpack-interceptor.ts";

function factory(module: unknown, exports: unknown): void {
  void module;
  (exports as { message: string }).message = "before";
}

test("patche les factories Webpack et conserve les autres modules", () => {
  const untouched = function untouched(): string {
    return "untouched";
  };
  const modules: Record<string, unknown> = { a: factory, b: untouched };

  const result = patchModuleFactories(modules, [
    { plugin: "demo", find: '"before"', replacements: [{ pattern: '"before"', replace: '"after"' }] },
  ]);

  assert.deepEqual(result.patched, ["a"]);
  assert.equal(result.reports[0]?.status, "applied");
  const exports = { message: "" };
  (modules.a as typeof factory)({ exports }, exports);
  assert.equal(exports.message, "after");
  assert.equal((modules.b as () => string)(), "untouched");
});

test("traite la map de modules d'un chunk Webpack", () => {
  const modules = {
    demo: function demo(): string {
      return "chunk-before";
    },
  };
  const result = patchChunk([["chunk-id"], modules], [
    { plugin: "demo", find: '"chunk-before"', replacements: [{ pattern: '"chunk-before"', replace: '"chunk-after"' }] },
  ]);

  assert.equal(result?.reports[0]?.status, "applied");
  assert.deepEqual(result?.patched, ["demo"]);
  assert.equal((modules.demo as () => string)(), "chunk-after");
});

test("ne remplace pas une factory si le motif est ambigu", () => {
  const first = function first(): string {
    return "same";
  };
  const second = function second(): string {
    return "same";
  };
  const modules: Record<string, unknown> = { first, second };

  const result = patchModuleFactories(modules, [
    { plugin: "demo", find: '"same"', replacements: [{ pattern: '"same"', replace: '"changed"' }] },
  ]);

  assert.deepEqual(result.patched, []);
  assert.equal(result.reports[0]?.status, "ambiguous");
  assert.equal(modules.first, first);
  assert.equal(modules.second, second);
});

const DEMO_PATCH = {
  plugin: "demo",
  find: '"avant"',
  replacements: [{ pattern: '"avant"', replace: '"apres"' }],
};

type Loader = { (id: string): any; m?: Record<string, any> };

function discordLoader(win: any, table: Record<string, any>): Loader {
  const cache: Record<string, { exports: any }> = {};
  const load: Loader = (id) => {
    if (cache[id]) return cache[id].exports;
    const module = (cache[id] = { exports: {} });
    table[id].call(module.exports, module, module.exports, load);
    return module.exports;
  };
  load.m = table;
  const receive = (parent: ((chunk: any) => void) | 0, chunk: any): void => {
    for (const id of Object.keys(chunk[1])) load.m![id] = chunk[1][id];
    if (parent) parent(chunk);
  };
  const chunks = (win.webpackChunkdiscord_app = win.webpackChunkdiscord_app || []);
  chunks.forEach(receive.bind(null, 0));
  chunks.push = receive.bind(null, chunks.push.bind(chunks));
  return load;
}

function fakePage(t: TestContext): { win: any; infos: () => string; warnings: () => string } {
  const win = new EventTarget();
  Object.defineProperty(globalThis, "window", { value: win, configurable: true, writable: true });
  const info = t.mock.method(console, "info", () => {});
  t.mock.method(console, "error", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  t.after(() => void delete (Function.prototype as { m?: unknown }).m);
  const text = (log: typeof warn): string => log.mock.calls.map((call) => String(call.arguments[0])).join("\n");
  return { win, infos: () => text(info), warnings: () => text(warn) };
}

test("les modules de Discord sont patchés par les deux chemins, avant leur exécution", (t) => {
  const { win, warnings } = fakePage(t);
  installWebpackInterceptor([DEMO_PATCH]);
  (win.webpackChunkdiscord_app = win.webpackChunkdiscord_app || []).push([["1"], { 1(e: any) { e.exports = "avant"; } }]);
  const load = discordLoader(win, { 2(e: any) { e.exports = "avant"; }, 3(e: any) { e.exports = "autre"; } });
  assert.deepEqual([load("1"), load("2"), load("3")], ["apres", "apres", "autre"]);
  win.webpackChunkdiscord_app.push([["4"], { 4(e: any) { e.exports = "avant"; } }]);
  assert.equal(load("4"), "apres");

  win.dispatchEvent(new Event("load"));
  assert.equal("m" in Function.prototype, false);
  assert.equal(warnings(), "");
  win.webpackChunkdiscord_app.push([["5"], { 5(e: any) { e.exports = "avant"; } }]);
  assert.equal(load("5"), "apres");
});

test("un module patché qui échoue laisse la place à l'original", (t) => {
  const { win } = fakePage(t);
  installWebpackInterceptor([{ ...DEMO_PATCH, replacements: [{ pattern: '"avant"', replace: "inconnu()" }] }]);
  const load = discordLoader(win, { 1(e: any, exports: any) { exports.debut = true; exports.texte = "avant"; } });
  assert.deepEqual(load("1"), { debut: true, texte: "avant" });
});

test("un patch qui ne correspond plus est signalé sans rien modifier", (t) => {
  const { win, infos, warnings } = fakePage(t);
  installWebpackInterceptor([
    { ...DEMO_PATCH, replacements: [{ pattern: "disparu", replace: "" }] },
    { ...DEMO_PATCH, plugin: "absent", find: "introuvable" },
  ]);
  const original = function (e: any): void { e.exports = "avant"; };
  const load = discordLoader(win, { 1: original });
  assert.equal(load.m!["1"], original);
  win.dispatchEvent(new Event("load"));
  assert.match(warnings(), /à mettre à jour \(demo\)/);
  assert.match(infos(), /en attente \(absent\)/);
});

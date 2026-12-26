// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { TAG, fail } from "./log.ts";
import { reportPlugin } from "./report.ts";
import { runPatches, type Patch, type PatchReport } from "./patch.ts";

export type WebpackModules = Record<string, unknown>;

export interface FactoryPatchResult {
  reports: PatchReport[];
  patched: string[];
}

const CHUNKS = "webpackChunkdiscord_app";

type Factory = (this: unknown, ...args: unknown[]) => unknown;

function compileFactory(source: string): Factory | null {
  let failure: unknown;
  for (const code of [`return (${source});`, `return Object.values({${source}})[0];`]) {
    try {
      const factory: unknown = Function(code)();
      if (typeof factory === "function") return factory as Factory;
    } catch (error) {
      failure = error;
    }
  }
  fail("factory patchée impossible à reconstruire", failure);
  return null;
}

function withFallback(id: string, patched: Factory, original: Factory): Factory {
  return function (this: unknown, ...args: unknown[]): unknown {
    try {
      return patched.apply(this, args);
    } catch (error) {
      fail(`module patché ${id} en échec, version d'origine utilisée`, error);
      const [module, , ...rest] = args;
      const exports = {};
      (module as { exports: unknown }).exports = exports;
      return original.call(exports, module, exports, ...rest);
    }
  };
}

export function patchModuleFactories(modules: WebpackModules, patches: Patch[]): FactoryPatchResult {
  const candidates: [string, string][] = [];
  for (const [id, value] of Object.entries(modules)) {
    if (typeof value !== "function") continue;
    const source = Function.prototype.toString.call(value);
    if (!source.includes("{") || source.includes("[native code]")) continue;
    candidates.push([id, source]);
  }

  const outcome = runPatches(patches, candidates);
  const patched: string[] = [];

  for (const [id, source] of Object.entries(outcome.patched)) {
    const factory = compileFactory(source);
    if (!factory) continue;
    modules[id] = withFallback(id, factory, modules[id] as Factory);
    patched.push(id);
  }

  return { reports: outcome.reports, patched };
}

export function patchChunk(chunk: unknown, patches: Patch[]): FactoryPatchResult | null {
  if (!Array.isArray(chunk) || !chunk[1] || typeof chunk[1] !== "object") return null;
  return patchModuleFactories(chunk[1] as WebpackModules, patches);
}

function watchChunks(chunks: unknown[], process: (chunk: unknown) => void): void {
  const seen = new WeakSet<object>();
  const once = (chunk: unknown): void => {
    if (!chunk || typeof chunk !== "object" || seen.has(chunk)) return;
    seen.add(chunk);
    process(chunk);
  };
  chunks.forEach(once);
  let push: (...items: unknown[]) => number = chunks.push;
  Object.defineProperty(chunks, "push", {
    configurable: true,
    get: () => {
      const target = push;
      return (...items: unknown[]): number => {
        items.forEach(once);
        return target.apply(chunks, items);
      };
    },
    set: (value: typeof push) => { push = value; },
  });
}

export function installWebpackInterceptor(patches: Patch[]): void {
  const applied = new Set<string>();
  const report = (result: FactoryPatchResult | null): void => {
    for (const item of result?.reports ?? []) {
      if (item.status === "applied") {
        if (!result?.patched.includes(item.module)) continue;
        applied.add(item.plugin);
        console.info(`${TAG} patch appliqué (${item.plugin}) au module ${item.module}.`);
      } else if (item.status === "invalid") {
        reportPlugin(item.plugin, `patch invalide (${item.plugin}) : ${item.reason}`);
      } else if (item.status === "ambiguous") {
        reportPlugin(item.plugin, `patch ambigu (${item.plugin}) : ${item.modules.length} modules correspondent.`);
      } else if (item.status === "replacement_failed") {
        reportPlugin(item.plugin, `patch à mettre à jour (${item.plugin}) : le module ${item.module} a changé.`);
      }
    }
  };

  const global = window as unknown as Record<string, unknown>;
  const watch = (value: unknown): void => {
    if (Array.isArray(value)) watchChunks(value, (chunk) => report(patchChunk(chunk, patches)));
  };
  let chunks = global[CHUNKS];
  watch(chunks);
  Object.defineProperty(global, CHUNKS, {
    configurable: true,
    enumerable: true,
    get: () => chunks,
    set: (value: unknown) => {
      if (value !== chunks) watch(value);
      chunks = value;
    },
  });

  Object.defineProperty(Function.prototype, "m", {
    configurable: true,
    set(this: object, table: unknown) {
      Object.defineProperty(this, "m", { value: table, configurable: true, enumerable: true, writable: true });
      if (table && typeof table === "object") report(patchModuleFactories(table as WebpackModules, patches));
    },
  });
  window.addEventListener("load", () => {
    delete (Function.prototype as { m?: unknown }).m;
    for (const plugin of new Set(patches.map((patch) => patch.plugin))) {
      if (!applied.has(plugin)) console.info(`${TAG} patch en attente (${plugin}) : module pas encore chargé.`);
    }
  }, { once: true });
}

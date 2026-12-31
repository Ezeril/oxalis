// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { newVersions, type PluginView, type SharedPlugin } from "../src/library.ts";
import { checkPluginUpdates, pluginUpdatesSeen } from "../src/plugin-updates.ts";

const shared = (id: string, version: string): SharedPlugin => ({ id, name: id.toUpperCase(), version, descriptions: {}, authors: [], permissions: [] });

const view = (id: string, change: Partial<PluginView> = {}): PluginView => ({
  id, name: id, description: "", authors: [], version: "1.0.0", permissions: [], settings: [], required: false, enabled: true,
  state: "running", error: null, personal: true, library: true, broken: false, ...change,
});

class FakeElement extends EventTarget {
  id = "";
  lang = "";
  className = "";
  textContent = "";
  style = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  setAttribute(): void {}
  attachShadow(): FakeElement {
    return this;
  }
  append(...children: FakeElement[]): void {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children: FakeElement[]): void {
    this.children = [];
    this.append(...children);
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
  }
}

function fakePage(t: TestContext, answers: { plugins: PluginView[]; library: () => Promise<SharedPlugin[]> }) {
  const root = new FakeElement();
  root.lang = "fr";
  const calls: string[] = [];
  const invoke = async (command: string): Promise<unknown> => {
    calls.push(command);
    if (command === "get_plugins") return answers.plugins;
    if (command === "get_library") return answers.library();
    return null;
  };
  for (const [name, value] of Object.entries({
    document: { documentElement: root, createElement: () => new FakeElement() },
    CSSStyleSheet: class { replaceSync(): void {} },
    window: { __TAURI_INTERNALS__: { invoke } },
  })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.mock.method(console, "warn", () => {});
  const texts = (element: FakeElement): string[] => [...(element.textContent ? [element.textContent] : []), ...element.children.flatMap(texts)];
  const press = (label: string, element = root): void => {
    if (element.textContent === label) element.dispatchEvent(new Event("click"));
    for (const child of [...element.children]) press(label, child);
  };
  return { calls, answers, press, texts: () => texts(root) };
}

test("seuls les plugins installés depuis la bibliothèque et lisibles sont comparés", () => {
  const plugins = [view("a"), view("b"), view("c", { library: false }), view("!d", { broken: true, version: "" })];
  const list = ["a", "c", "d", "e"].map((id) => shared(id, "1.1.0"));
  assert.deepEqual(newVersions(plugins, [...list, shared("b", "1.0.0")]).map(({ id }) => id), ["a"]);
});

test("sans plugin de la bibliothèque, le site n'est pas contacté", async (t) => {
  const page = fakePage(t, { plugins: [view("a", { library: false })], library: async () => [shared("a", "2.0.0")] });
  await checkPluginUpdates(assert.fail);
  assert.deepEqual([page.calls, page.texts()], [["get_plugins"], []]);
});

test("l'avis nomme les plugins, se cache avec « Plus tard » et revient pour une autre version", async (t) => {
  let list = [shared("a", "1.1.0"), shared("b", "2.0.0")];
  let shows = 0;
  const page = fakePage(t, { plugins: [view("a"), view("b")], library: async () => list });
  const check = (): Promise<void> => checkPluginUpdates(() => { shows++; });
  await check();
  assert.deepEqual(page.texts(), ["Mises à jour de plugins disponibles", "A 1.1.0 et B 2.0.0", "Plus tard", "Voir"]);
  page.press("Voir");
  assert.equal(shows, 1);
  page.press("Plus tard");
  assert.deepEqual(page.texts(), []);
  await check();
  assert.deepEqual(page.texts(), []);
  list = [shared("a", "1.2.0"), shared("b", "2.0.0")];
  await check();
  assert.equal(page.texts()[1], "A 1.2.0");
  pluginUpdatesSeen();
  assert.deepEqual(page.texts(), []);
});

test("un échec reste discret et garde l'avis affiché", async (t) => {
  let library = async (): Promise<SharedPlugin[]> => [shared("z", "3.0.0")];
  const page = fakePage(t, { plugins: [view("z")], library: () => library() });
  await checkPluginUpdates(() => {});
  library = () => Promise.reject(new Error("hors ligne"));
  await checkPluginUpdates(() => {});
  assert.equal(page.texts()[1], "Z 3.0.0");
  pluginUpdatesSeen();
});

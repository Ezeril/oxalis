// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { dragOnMove, followLanguage, syncLayout } from "../src/titlebar.ts";

const commands: string[] = [];

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

setGlobal("window", {
  innerWidth: 1280,
  __TAURI_INTERNALS__: {
    invoke: async (command: string) => {
      commands.push(command);
    },
  },
});

function mouse(type: string, screenX: number, buttons: number): MouseEvent {
  return Object.assign(new Event(type), { screenX, screenY: 0, buttons }) as unknown as MouseEvent;
}

function press(...events: MouseEvent[]): string[] {
  commands.length = 0;
  setGlobal("document", new EventTarget());
  dragOnMove(mouse("mousedown", 100, 1));
  for (const event of events) document.dispatchEvent(event);
  return [...commands];
}

const DRAG = "plugin:window|start_dragging";

test("un clic bref ne démarre aucun déplacement", () => {
  assert.deepEqual(press(), []);
  assert.deepEqual(press(mouse("mousemove", 102, 1), mouse("mouseup", 102, 0)), []);
});

test("le déplacement démarre une seule fois, après quelques pixels", () => {
  assert.deepEqual(press(mouse("mousemove", 102, 1), mouse("mousemove", 110, 1), mouse("mousemove", 130, 1)), [DRAG]);
});

test("bouger après avoir relâché le bouton ne déplace pas la fenêtre", () => {
  assert.deepEqual(press(mouse("mouseup", 100, 0), mouse("mousemove", 150, 0)), []);
  assert.deepEqual(press(mouse("mousemove", 150, 0), mouse("mousemove", 200, 1)), []);
});

function fakeElement(extra: object = {}) {
  const values = new Map<string, string>();
  return {
    className: "",
    style: {
      getPropertyValue: (name: string) => values.get(name) ?? "",
      getPropertyPriority: (name: string) => (values.has(name) ? "important" : ""),
      setProperty: (name: string, value: string) => void values.set(name, value),
    },
    values,
    ...extra,
  };
}

test("la position des icônes n'est relue que si la marge vient d'être posée", () => {
  let reads = 0;
  const trailing = fakeElement({
    getBoundingClientRect: () => {
      reads += 1;
      return { right: 1000 };
    },
  });
  const bar = fakeElement({ querySelector: () => trailing });
  setGlobal("document", { querySelector: () => bar });

  for (let i = 0; i < 50; i += 1) syncLayout();
  assert.equal(reads, 1);
  assert.equal(trailing.values.get("margin-right"), "155px");
  assert.equal(bar.values.get("padding-left"), "80px");

  trailing.values.clear();
  syncLayout();
  assert.equal(reads, 2);
  assert.equal(trailing.values.get("margin-right"), "155px");
});

test("la barre du haut n'est recherchée que si elle a pu changer", () => {
  const newBar = () => fakeElement({ isConnected: true, matches: () => true, querySelector: () => null });
  let current = newBar();
  let searches = 0;
  setGlobal("document", { querySelector: () => { searches += 1; return current; } });
  const same = (): boolean => false;

  for (let i = 0; i < 50; i += 1) syncLayout(same);
  assert.equal(searches, 1);

  Object.assign(current, { isConnected: false });
  current = newBar();
  syncLayout(same);
  assert.deepEqual([searches, current.values.get("padding-left")], [2, "80px"], "barre remplacée");

  Object.assign(current, { matches: () => false });
  current = newBar();
  syncLayout(same);
  assert.deepEqual([searches, current.values.get("padding-left")], [3, "80px"], "barre qui n'en est plus une");

  current = newBar();
  syncLayout(() => true);
  assert.deepEqual([searches, current.values.get("padding-left")], [4, "80px"], "nouvelle barre ajoutée");
});

test("les bulles d'aide suivent la langue de Discord", () => {
  let changed = (): void => {};
  let options: unknown;
  setGlobal("MutationObserver", class {
    constructor(callback: () => void) { changed = callback; }
    observe(_target: unknown, observed: unknown): void { options = observed; }
  });
  const root = { lang: "" };
  setGlobal("document", { documentElement: root });
  const fake = (label: string) => {
    const attributes = new Map<string, string>();
    return { dataset: { label }, attributes, setAttribute: (name: string, value: string) => void attributes.set(name, value) };
  };
  const buttons = [fake("back"), fake("close")];
  const titles = (): string[] => buttons.map((b) => b.attributes.get("aria-label") ?? "");

  followLanguage(buttons as unknown as HTMLElement[]);
  assert.deepEqual(titles(), ["Back", "Close"]);
  assert.deepEqual(options, { attributeFilter: ["lang"] });

  root.lang = "fr";
  changed();
  assert.deepEqual(titles(), ["Précédent", "Fermer"]);

  root.lang = "de";
  changed();
  assert.deepEqual(titles(), ["Zurück", "Schließen"]);
});

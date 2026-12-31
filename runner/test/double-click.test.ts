// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startPluginAssets } from "../src/plugin-assets.ts";

const script = readFileSync(new URL("../../apps/oxalis-desktop/plugins/double-click/script.js", import.meta.url), "utf8");

class FakeElement extends EventTarget {
  message: FakeElement | null = null;
  ignored = false;
  closest(selector: string): unknown {
    if (selector.startsWith("li[")) return this.message && { querySelector: () => this.message };
    return this.ignored ? this : null;
  }
  contains(): boolean { return true; }
}

test("un double-clic modifie son message ou répond à celui des autres", () => {
  const document = Object.assign(new EventTarget(), { readyState: "complete" });
  class KeyEvent extends Event {
    key: string;
    shiftKey: boolean;
    constructor(type: string, init: KeyboardEventInit) {
      super(type, init);
      this.key = init.key ?? "";
      this.shiftKey = init.shiftKey ?? false;
    }
  }
  let cleared = 0;
  for (const [name, value] of Object.entries({
    document, Element: FakeElement, KeyboardEvent: KeyEvent, getSelection: () => ({ removeAllRanges: () => { cleared++; } }),
  })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  startPluginAssets([{ id: "double-click", style: null, script, settings: [] }]);

  const click = (accepted: string, options: { ignored?: boolean; outside?: boolean; shiftKey?: boolean; altKey?: boolean } = {}): string[] => {
    const handled: string[] = [];
    const message = new FakeElement();
    message.addEventListener("keydown", (event) => {
      const { key, shiftKey } = event as KeyEvent;
      if (!accepted.includes(key)) return;
      event.preventDefault();
      handled.push(shiftKey ? `Maj+${key}` : key);
    });
    const target = new FakeElement();
    target.message = options.outside ? null : message;
    target.ignored = options.ignored ?? false;
    const event = Object.assign(new Event("dblclick"), { button: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...options });
    Object.defineProperty(event, "target", { value: target });
    document.dispatchEvent(event);
    return handled;
  };

  assert.deepEqual(click("er"), ["e"], "son message");
  assert.deepEqual(click("r"), ["r"], "message d'un autre");
  assert.deepEqual(click("r", { shiftKey: true }), ["Maj+r"], "sans mention");
  assert.equal(cleared, 3);
  assert.deepEqual(click(""), [], "aucun droit");
  assert.deepEqual(click("er", { ignored: true }), [], "lien, image ou code");
  assert.deepEqual(click("er", { outside: true }), [], "hors d'un message");
  assert.deepEqual(click("er", { altKey: true }), [], "raccourci de Discord");
  assert.equal(cleared, 3, "la sélection n'est effacée que si une action a eu lieu");
});

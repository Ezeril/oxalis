// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { installLayers } from "../src/layers.ts";

test("les listes sont isolées une seule fois, quand la page est prête", () => {
  const styles: { id: string; textContent: string }[] = [];
  const page = Object.assign(new EventTarget(), {
    readyState: "loading",
    createElement: () => ({ id: "", textContent: "" }),
    documentElement: { append: (style: { id: string; textContent: string }) => styles.push(style) },
  });
  Object.defineProperty(globalThis, "document", { value: page, configurable: true, writable: true });

  installLayers();
  assert.equal(styles.length, 0);
  page.dispatchEvent(new Event("DOMContentLoaded"));
  page.dispatchEvent(new Event("DOMContentLoaded"));
  assert.deepEqual(styles.map((style) => style.textContent), [
    '[class*="membersWrap_"],[class*="privateChannels_"],[class*="nowPlayingColumn_"],[class*="sidebarList_"]>nav{will-change:opacity}',
  ]);
});

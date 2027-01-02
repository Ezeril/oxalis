// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { moveWithKey, parseHex, toHex, toHsv } from "../src/color-picker.ts";

test("un code de couleur est lu avec ou sans dièse, en trois ou six chiffres", () => {
  for (const [typed, expected] of [["#7B61FF", "#7b61ff"], ["7b61ff", "#7b61ff"], [" #0cf ", "#00ccff"]] as const) assert.equal(parseHex(typed), expected);
  for (const typed of ["", "#", "#12345", "#1234567", "rouge", "#ggg"]) assert.equal(parseHex(typed), null, typed);
});

test("une couleur convertie puis reconvertie ne change pas", () => {
  const levels = [0, 1, 51, 97, 128, 200, 254, 255].map((level) => level.toString(16).padStart(2, "0"));
  for (const red of levels) for (const green of levels) for (const blue of levels) {
    const color = `#${red}${green}${blue}`;
    assert.equal(toHex(toHsv(color)), color);
  }
  assert.deepEqual(toHsv("#00ff00"), { hue: 120, saturation: 1, value: 1 });
  assert.equal(toHex({ hue: 360, saturation: 1, value: 1 }), "#ff0000");
  assert.equal(toHex({ hue: 250, saturation: 0, value: 1 }), "#ffffff");
});

test("les flèches déplacent la couleur sans sortir des limites", () => {
  const start = { hue: 355, saturation: 0.5, value: 0.995 };
  assert.deepEqual(moveWithKey(start, "shade", "ArrowRight", true), { ...start, saturation: 0.6 });
  assert.deepEqual(moveWithKey(start, "shade", "ArrowUp", false), { ...start, value: 1 });
  assert.deepEqual(moveWithKey(start, "hue", "ArrowRight", true), { ...start, hue: 360 });
  assert.equal(moveWithKey(start, "hue", "Enter", false), null);
});

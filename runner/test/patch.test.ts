// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { runPatches, type Patch } from "../src/patch.ts";

interface Case {
  name: string;
  patches: Patch[];
  modules: [string, string][];
  expect: { statuses: string[]; patched: Record<string, string> };
}

const cases: Case[] = JSON.parse(
  readFileSync(new URL("../../fixtures/patch-cases.json", import.meta.url), "utf8"),
);

for (const c of cases) {
  test(c.name, () => {
    const outcome = runPatches(c.patches, c.modules);
    assert.deepEqual(
      outcome.reports.map((r) => r.status),
      c.expect.statuses,
    );
    assert.deepEqual(outcome.patched, c.expect.patched);
  });
}

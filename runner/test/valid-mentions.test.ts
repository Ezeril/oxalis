// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../../apps/oxalis-desktop/plugins/valid-mentions/script.js", import.meta.url), "utf8");

interface Mention { className: string; isConnected: boolean }

const mention = (id: string): Mention => ({ className: `mention oxalis-unknown oxalis-unknown-${id}`, isConnected: true });

const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function start(t: TestContext, answer: (id: string) => unknown) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page: Mention[] = [];
  const asked: string[] = [];
  let changed = (): void => {};
  let seen = (_: { target: Mention; isIntersecting: boolean }[]): void => {};
  const observed: Mention[] = [];
  const oxalis = { loadUser: async (id: string) => { asked.push(id); const result = answer(id); if (result) throw result; } };
  Function("oxalis", "document", "MutationObserver", "IntersectionObserver", script)(
    oxalis,
    { documentElement: {}, getElementsByClassName: () => page },
    class { constructor(callback: () => void) { changed = callback; } observe(): void {} },
    class { constructor(callback: typeof seen) { seen = callback; } observe(target: Mention): void { observed.push(target); } },
  );
  return {
    asked,
    observed,
    add: (...mentions: Mention[]) => { page.push(...mentions); changed(); },
    show: async (isIntersecting: boolean, ...targets: Mention[]) => { seen(targets.map((target) => ({ target, isIntersecting }))); await settle(); },
    tick: async (ms: number) => { t.mock.timers.tick(ms); await settle(); },
  };
}

test("demande chaque profil visible une seule fois, un par un", async (t) => {
  const page = start(t, () => null);
  const [a, again, b, hidden] = [mention("1"), mention("1"), mention("2"), mention("3")];
  page.add(a, again, b, hidden);
  page.add();
  assert.equal(page.observed.length, 4, "chaque mention est suivie une fois");
  assert.deepEqual(page.asked, [], "rien tant que rien n'est visible");

  await page.show(true, a, again, b);
  assert.deepEqual(page.asked, ["1"]);
  await page.tick(1000);
  assert.deepEqual(page.asked, ["1", "2"]);
  await page.tick(1000);
  await page.show(true, a, b);
  await page.tick(60_000);
  assert.deepEqual(page.asked, ["1", "2"]);
});

test("une mention sortie de l'écran ou retirée n'est pas demandée", async (t) => {
  const page = start(t, () => null);
  const [a, b, c] = [mention("1"), mention("2"), mention("3")];
  await page.show(true, a, b, c);
  await page.show(false, b);
  c.isConnected = false;
  await page.tick(1000);
  assert.deepEqual(page.asked, ["1"]);
});

test("n'insiste pas sur un compte supprimé, réessaie peu après une limite", async (t) => {
  const page = start(t, (id) => ({ status: id === "1" ? 404 : 429 }));
  await page.show(true, mention("1"), mention("2"));
  await page.tick(1000);
  assert.deepEqual(page.asked, ["1", "2"]);
  await page.tick(1000);
  assert.equal(page.asked.length, 2, "attend plus longtemps après une limite");
  for (let i = 0; i < 6; i++) await page.tick(30_000);
  assert.deepEqual(page.asked, ["1", "2", "2", "2"]);
});

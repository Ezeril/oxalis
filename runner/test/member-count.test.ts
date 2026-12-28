// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { memberCountLabel } from "../src/i18n.ts";

const script = readFileSync(new URL("../../apps/oxalis-desktop/plugins/member-count/script.js", import.meta.url), "utf8");

interface Item { className: string; textContent: string; dataset: Record<string, string>; setAttribute(): void }

const newBlock = (guild?: string) => ({
  dataset: (guild ? { guild } : {}) as Record<string, string>,
  items: [] as Item[],
  drawn: 0,
  replaceChildren(...items: Item[]): void { this.items = items; this.drawn++; },
});

function start(t: TestContext, lang: string) {
  const blocks: ReturnType<typeof newBlock>[] = [];
  const page = { blocks, counts: { total: 1234 as number | null, online: 56 as number | null, voice: 0 }, frames: [] as (() => void)[], broken: false, reads: 0, listeners: 0, stopped: false };
  let changed = (): void => {};
  let mutated = (_: (selector: string) => boolean): void => {};
  const document = { documentElement: { lang }, getElementsByClassName: () => blocks, createElement: () => ({ dataset: {}, setAttribute() {} }) };
  Object.defineProperty(globalThis, "document", { value: document, configurable: true, writable: true });
  const problem = t.mock.fn();
  const oxalis = {
    problem,
    memberCountLabel,
    onPageChange: (listener: typeof mutated) => { mutated = listener; return () => { page.stopped = true; }; },
    memberCounts: () => { page.reads++; if (page.broken) throw new Error("absent"); return page.counts; },
    onMemberCounts: (listener: () => void) => { page.listeners++; changed = listener; },
  };
  Function("oxalis", "document", "requestAnimationFrame", script)(
    oxalis,
    document,
    (frame: () => void) => { page.frames.push(frame); },
  );
  return Object.assign(page, { problem, change: () => changed(), mutate: () => mutated((selector) => selector === ".oxalis-member-count" && blocks.length > 0) });
}

const labels = (block: ReturnType<typeof newBlock>) => block.items.map((item) => item.dataset.label?.replace(/\s/g, " "));

test("affiche les nombres connus dans la langue de Discord", (t) => {
  const page = start(t, "fr");
  page.mutate();
  assert.equal(page.listeners, 0, "rien à suivre sans liste de membres");

  const block = newBlock("1");
  page.blocks.push(block, newBlock());
  page.mutate();
  assert.deepEqual(labels(block), ["56 en ligne", "1 234 membres"]);
  page.mutate();
  assert.deepEqual([block.drawn, page.listeners], [1, 1]);

  page.counts = { total: 1234, online: null, voice: 3 };
  page.change();
  page.change();
  assert.equal(page.frames.length, 1, "une seule mise à jour par image");
  page.frames[0]?.();
  assert.deepEqual(labels(block), ["1 234 membres", "3 en vocal"]);
  page.change();
  page.frames[1]?.();
  assert.equal(block.drawn, 2, "rien n'est redessiné sans changement");
});

test("l'anglais accorde « member » et suit ses propres nombres", (t) => {
  const page = start(t, "en-US");
  page.blocks.push(newBlock("1"));
  page.mutate();
  assert.deepEqual(labels(page.blocks[0]!), ["56 online", "1,234 members"]);
  page.counts = { total: 1, online: 1, voice: 0 };
  page.change();
  page.frames[0]?.();
  assert.deepEqual(labels(page.blocks[0]!), ["1 online", "1 member"]);
});

test("s'arrête après un seul message si Discord a changé", (t) => {
  const page = start(t, "fr");
  page.broken = true;
  page.blocks.push(newBlock("1"));
  page.mutate();
  assert.deepEqual([page.problem.mock.callCount(), page.stopped], [1, true]);
});

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PLUGIN_TEXTS } from "../src/i18n.ts";
import { fail, onProblem, reason, warn } from "../src/log.ts";
import { errorSource, issueUrl, origin, reportPlugin } from "../src/report.ts";

interface Sent { message: string; serious: boolean }

function fakeApp(t: TestContext): Sent[] {
  const sent: Sent[] = [];
  const invoke = async (command: string, args: unknown): Promise<void> => {
    assert.equal(command, "log_problem");
    sent.push(args as Sent);
  };
  (globalThis as { window?: unknown }).window = { __TAURI_INTERNALS__: { invoke } };
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  t.after(() => { delete (globalThis as { window?: unknown }).window; });
  return sent;
}

test("une alerte est notée sans déranger, une erreur prévient une seule fois", async (t) => {
  const sent = fakeApp(t);
  let asked = 0;
  onProblem(() => { asked += 1; });
  warn("détail");
  fail("panne", new TypeError("x est vide"));
  fail("panne", new TypeError("x est vide"));
  await new Promise(setImmediate);
  assert.deepEqual(sent, [
    { message: "détail", serious: false },
    { message: "panne : TypeError: x est vide", serious: true },
  ]);
  assert.equal(asked, 1);
});

test("un extrait cité par une erreur n'est pas noté", () => {
  const parse = (): unknown => {
    try {
      return JSON.parse("salut maman");
    } catch (error) {
      return error;
    }
  };
  assert.doesNotMatch(reason(parse()), /maman/);
  assert.equal(reason(new Error('début "message coupé')), 'Error: début "…"');
});

test("seules les erreurs d'Oxalis sont retenues", () => {
  assert.deepEqual(errorSource("https://discord.com/oxalis-runner.js:12"), { file: "oxalis-runner.js:12", plugin: null });
  assert.deepEqual(errorSource("at f (oxalis-plugins/member-count/script.js:40:2)"), {
    file: "oxalis-plugins/member-count/script.js:40",
    plugin: "member-count",
  });
  assert.equal(errorSource("https://discord.com/assets/web.123.js:1"), null);
});

test("l'origine vient de la pile, pas du fichier annoncé par le navigateur", () => {
  const discord = "https://discord.com/assets/web.js:2";
  const thrown = (...frames: string[]): Error => Object.assign(new Error("x"), { stack: ["Error: x", ...frames.map((frame) => `    at ${frame}`)].join("\n") });
  assert.notEqual(errorSource(origin(thrown("eval (oxalis-runner.js:3:4)", `r (${discord}:5)`), discord)), null);
  assert.equal(errorSource(origin(thrown(`a (${discord}:5)`, "b (oxalis-runner.js:3:4)"), discord)), null);
  assert.equal(origin("texte", "oxalis-runner.js:3"), "oxalis-runner.js:3");
});

test("un plugin personnel en panne est noté sans proposer de rapport", async (t) => {
  const sent = fakeApp(t);
  reportPlugin("mon-plugin", "panne A");
  reportPlugin("member-count", "panne B");
  reportPlugin("constructor", "panne C");
  assert.deepEqual(sent.map(({ serious }) => serious), [false, true, false]);
  assert.ok(Object.hasOwn(PLUGIN_TEXTS, "member-count"));
});

test("l'adresse GitHub garde la description et les lignes les plus récentes", () => {
  const issues = "https://github.com/exemple/oxalis/issues/new";
  const text = (count: number): string => ["Oxalis 1.0.0", "Journal :", ...Array.from({ length: count }, (_, i) => `ligne ${i} é`)].join("\n");
  const body = (url: string): string => new URL(url).searchParams.get("body") ?? "";
  assert.ok(body(issueUrl(issues, text(3))).includes(text(3)));

  const long = issueUrl(issues, text(2000));
  assert.ok(long.length <= 6000 && long.startsWith(`${issues}?body=`));
  assert.match(body(long), /Oxalis 1\.0\.0\nJournal :\n/);
  assert.match(body(long), /ligne 1999 é\n/);
  assert.doesNotMatch(body(long), /ligne 0 é/);
});

test("le titre du journal est le même des deux côtés", () => {
  const rust = readFileSync(new URL("../../apps/oxalis-desktop/src/journal.rs", import.meta.url), "utf8");
  assert.ok(rust.includes("\\n\\nJournal :\\n"));
});

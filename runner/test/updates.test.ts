// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

import { LANGUAGES } from "../src/i18n.ts";
import { checkUpdate, installUpdate, noticeVisible, onUpdateState, updateState, updateText, type UpdateState } from "../src/updates.ts";

const root = globalThis as unknown as { window?: unknown };
const quiet = { warn: console.warn, error: console.error };

function answer(replies: Record<string, () => Promise<unknown>>): string[] {
  const calls: string[] = [];
  root.window = { __TAURI_INTERNALS__: { invoke: (command: string) => (calls.push(command), replies[command]!()) } };
  console.warn = console.error = () => {};
  return calls;
}

afterEach(() => {
  delete root.window;
  Object.assign(console, quiet);
});

test("chaque langue annonce le numéro de la nouvelle version", () => {
  for (const [language, text] of Object.entries(LANGUAGES)) {
    const { message, action } = updateText({ kind: "available", version: "1.2.3" }, text());
    assert.ok(message.includes("1.2.3") && !message.includes("{"), language);
    assert.equal(action, "install");
  }
});

test("pendant une recherche ou une installation, aucun bouton n'agit", () => {
  const states: UpdateState[] = [{ kind: "checking" }, { kind: "unsupported" }, { kind: "installing", version: "1.0.0", percent: 42 }];
  for (const state of states) assert.equal(updateText(state, LANGUAGES.fr()).action, null, state.kind);
  assert.match(updateText(states[2]!, LANGUAGES.fr()).message, /42 %/);
});

test("« Plus tard » cache cette version, pas la suivante", () => {
  assert.equal(noticeVisible({ kind: "available", version: "1.1.0" }, null), true);
  assert.equal(noticeVisible({ kind: "available", version: "1.1.0" }, "1.1.0"), false);
  assert.equal(noticeVisible({ kind: "available", version: "1.2.0" }, "1.1.0"), true);
  assert.equal(noticeVisible({ kind: "latest" }, null), false);
});

test("un échec en arrière-plan reste discret, une demande l'affiche", async () => {
  answer({ check_update: () => Promise.reject(new Error("hors ligne")) });
  await checkUpdate(true);
  assert.equal(updateState().kind, "idle");
  await checkUpdate();
  assert.equal(updateState().kind, "checkFailed");
});

test("une version trouvée s'installe une seule fois, et un échec se réessaie", async () => {
  let fail = (_: Error): void => {};
  const calls = answer({
    check_update: () => Promise.resolve({ supported: true, version: "9.0.0" }),
    install_update: () => new Promise((_, reject) => { fail = reject; }),
  });
  const seen: string[] = [];
  const stop = onUpdateState(() => seen.push(updateState().kind));
  await checkUpdate();
  const running = installUpdate();
  await installUpdate();
  await checkUpdate();
  fail(new Error("coupure"));
  await running;
  stop();
  assert.deepEqual(calls, ["check_update", "install_update", "log_problem"]);
  assert.deepEqual(seen, ["checking", "available", "installing", "installFailed"]);
  assert.equal(updateText(updateState(), LANGUAGES.en()).action, "install");
});

test("une version sans adresse de mise à jour le dit", async () => {
  answer({ check_update: () => Promise.resolve({ supported: false, version: null }) });
  await checkUpdate();
  assert.equal(updateState().kind, "unsupported");
});

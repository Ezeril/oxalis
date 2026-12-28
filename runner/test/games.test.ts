// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { startGames, type Game } from "../src/games.ts";

const GAME: Game = { id: "123456789012345678", name: "Jeu", started: 1_700_000_000_000, pid: 42 };

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

test("affiche le jeu en cours, une fois, et le retire à la fin", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  let game: Game | null = null;
  let asked = 0;
  let connected = false;
  const settings: { status?: { showCurrentGame?: { value: boolean } } } = {};
  const share = (value: boolean): void => {
    settings.status = { showCurrentGame: { value } };
    handlers.get("USER_SETTINGS_PROTO_UPDATE")!();
    t.mock.timers.tick(0);
  };
  let frames: (() => void)[] = [];
  const sent: { socketId: string; activity: { name: string; application_id: string; timestamps: { start: number } } | null }[] = [];
  const handlers = new Map<string, () => void>();
  class GuildStore {
    static displayName = "GuildStore";
    static getAll() { return [{ getName: () => "UserSettingsProtoStore", settings }]; }
    _dispatcher = {
      dispatch: async (action: never) => { sent.push(action); },
      subscribe: (type: string, handler: () => void) => handlers.set(type, handler),
      unsubscribe() {},
    };
  }
  const load = Object.assign(() => ({ A: new GuildStore() }), { m: { "1": Function('class t{static displayName="GuildStore"}') } });
  const chunks: unknown[] = [];
  chunks.push = (chunk: unknown) => { (chunk as ((load: unknown) => void)[])[2]!(load); return 0; };
  setGlobal("window", {
    webpackChunkdiscord_app: chunks,
    __TAURI_INTERNALS__: { invoke: async (command: string) => {
      if (command === "shared_activities") return new Promise(() => {});
      assert.equal(command, "current_game");
      asked++;
      return game;
    } },
  });
  let mutate = (): void => {};
  setGlobal("document", { querySelector: () => connected ? {} : null });
  setGlobal("Element", class {});
  setGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  setGlobal("MutationObserver", class {
    constructor(callback: (records: object[]) => void) { mutate = () => callback([{ addedNodes: { length: 65 } }]); }
    observe() {}
  });
  const paint = (): void => { mutate(); const run = frames; frames = []; for (const frame of run) frame(); };

  startGames();
  paint();
  await settle();
  assert.equal(asked, 0, "rien avant la connexion");

  connected = true;
  paint();
  await settle();
  assert.deepEqual([asked, sent.length], [1, 0]);

  game = GAME;
  t.mock.timers.tick(15_000);
  await settle();
  t.mock.timers.tick(15_000);
  await settle();
  assert.deepEqual([asked, sent.length], [3, 1]);
  assert.equal(sent[0]!.activity?.name, "Jeu");
  assert.equal(sent[0]!.activity?.application_id, GAME.id);
  assert.equal(sent[0]!.activity?.timestamps.start, GAME.started);

  handlers.get("START_SESSION")!();
  t.mock.timers.tick(0);
  await settle();
  assert.equal(sent.length, 2, "renvoyé après une reconnexion");

  share(false);
  await settle();
  assert.equal(sent[2]!.activity, null);
  const before = asked;
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(asked, before, "plus aucune recherche quand Discord ne partage pas l'activité");

  share(true);
  await settle();
  assert.equal(sent[3]!.activity?.name, "Jeu");
  game = null;
  t.mock.timers.tick(15_000);
  await settle();
  assert.deepEqual([sent.length, sent[4]!.activity], [5, null]);

  const calls = asked;
  share(true);
  await settle();
  assert.equal(asked, calls, "un autre réglage de Discord ne relance rien");
});

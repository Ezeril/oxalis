// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { dispatch, findEntry, onAction, store, type Action } from "../src/stores.ts";
import type { Require } from "../src/users.ts";

const sent: Action[] = [];
const handlers = new Map<string, Set<(action: Action) => void>>();
const dispatcher = {
  async dispatch(action: Action) { sent.push(action); for (const handler of handlers.get(action.type) ?? []) handler(action); },
  subscribe(type: string, handler: (action: Action) => void) { handlers.set(type, (handlers.get(type) ?? new Set()).add(handler)); },
  unsubscribe(type: string, handler: (action: Action) => void) { handlers.get(type)?.delete(handler); },
};

class Base {
  static all: Base[] = [];
  static getAll() { return Base.all; }
  _dispatcher = dispatcher;
  constructor() { Base.all.push(this); }
  getName() { return (this.constructor as unknown as { displayName: string }).displayName; }
}
class GuildStore extends Base { static displayName = "GuildStore"; }
class ReadStateStore extends Base { static displayName = "ReadStateStore"; hasUnread() { return true; } }
class AuthenticationStore extends Base { static displayName = "AuthenticationStore"; }

const executed: string[] = [];
const guild = new GuildStore();
const read = new ReadStateStore();
new AuthenticationStore();

const load = Object.assign((id: string) => { executed.push(id); return { Z: null, a: () => 1, A: guild }; }, {
  m: { "1": () => 'displayName==="GuildStore"', "2": Function('class t{static displayName="GuildStore"}') },
}) as unknown as Require;
const other = Object.assign(() => ({}), { m: { "9": () => 0 } }) as unknown as Require;

function connect(...loaders: Require[]): void {
  const chunks: unknown[] = [];
  chunks.push = (chunk: unknown) => { for (const item of loaders) (chunk as [unknown, unknown, (load: Require) => void])[2](item); return 0; };
  Object.defineProperty(globalThis, "window", { value: { webpackChunkdiscord_app: chunks }, configurable: true, writable: true });
}

test("explique que Discord n'est pas prêt", async () => {
  connect(other);
  assert.throws(() => store("ReadStateStore"), /whenReady/);
  await assert.rejects(dispatch({ type: "X" }), /whenReady/);
});

test("rend les données demandées sans exécuter d'autre module", () => {
  assert.equal(findEntry([other, load]), guild);
  assert.deepEqual(executed, ["2"]);
  connect(other, load);
  assert.equal(store("ReadStateStore"), read);
  assert.throws(() => store("Absent"), /introuvable/);
});

test("refuse les données de session", () => {
  assert.throws(() => store("AuthenticationStore"), /refusé/);
});

test("envoie une action, et suit celles de Discord jusqu'à l'arrêt", async () => {
  const seen: string[] = [];
  const stop = onAction("BULK_ACK", (action) => seen.push(action.type));
  await dispatch({ type: "BULK_ACK", channels: [] });
  stop();
  await dispatch({ type: "BULK_ACK", channels: [] });
  assert.deepEqual([seen, sent.length], [["BULK_ACK"], 2]);
  await assert.rejects(dispatch({} as Action), /type/);
});

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { findStores, memberCounts, onMemberCounts } from "../src/members.ts";
import type { Require } from "../src/users.ts";

function fakeClient() {
  const listeners: (() => void)[] = [];
  const executed: string[] = [];
  const data: Record<string, object> = {
    GuildMemberCountStore: { getMemberCount: (id: string) => ({ "1": 1200 })[id], getOnlineCount: (id: string) => ({ "1": 0 })[id] },
    VoiceStateStore: {
      getVoiceStates: (id: string) => id === "1" ? { a: { channelId: "public" }, b: { channelId: "public" }, c: { channelId: "prive" }, d: { channelId: null }, e: { channelId: "inconnu" } } : undefined,
    },
    ChannelStore: { getChannel: (id: string) => id === "inconnu" ? undefined : { id } },
    PermissionStore: { can: (permission: bigint, { id }: { id: string }) => permission === 1024n && id === "public" },
  };
  const modules: Record<string, unknown> = { "0": () => 'displayName==="ChannelStore"' };
  const made: Record<string, unknown> = {};
  Object.entries(data).forEach(([name, methods], index) => {
    const id = String(index + 1);
    modules[id] = Function(`class t{static displayName="${name}"}`);
    const Store = class { static displayName = name; addChangeListener(listener: () => void): void { listeners.push(listener); } };
    made[id] = { Z: null, a: () => 1, A: Object.assign(new Store(), methods) };
  });
  const load = ((id: string) => { executed.push(id); return made[id]; }) as Require;
  load.m = modules;
  return { load, listeners, executed };
}

const other = Object.assign(() => ({}), { m: { "9": () => 0 } }) as unknown as Require;

test("trouve les données dans le bon chargeur sans exécuter d'autre module", () => {
  const { load, executed } = fakeClient();
  assert.ok(findStores([other, load]));
  assert.deepEqual(executed.sort(), ["1", "2", "3", "4"]);
  assert.equal(findStores([other]), null);
});

test("compte les membres, et en vocal seulement les salons visibles", () => {
  const { load, listeners } = fakeClient();
  const chunks: unknown[] = [];
  chunks.push = (chunk: unknown) => { (chunk as [unknown, unknown, (load: Require) => void])[2](load); return 0; };
  Object.defineProperty(globalThis, "window", { value: { webpackChunkdiscord_app: chunks }, configurable: true, writable: true });

  assert.deepEqual(memberCounts("1"), { total: 1200, online: 0, voice: 2 });
  assert.deepEqual(memberCounts("2"), { total: null, online: null, voice: 0 });
  onMemberCounts(() => {});
  assert.equal(listeners.length, 2);
});

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { findImages, followShared, hideShared, isShared, resendShared, type Shared } from "../src/shared.ts";

interface Sent {
  socketId: string;
  pid: number;
  activity: { details?: string; assets?: Record<string, string> } | null;
}

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function shared(socket: number, details: string, assets?: Record<string, string>): Shared {
  return { socket, pid: 40 + socket, activity: { application_id: `app${socket}`, name: `Appli ${socket}`, details, ...(assets && { assets }) } };
}

test("suit les activités des applications, avec leurs images", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  const sent: Sent[] = [];
  const asked: unknown[][] = [];
  const finder = async (...args: unknown[]): Promise<unknown[]> => {
    const mark = { type:"APPLICATION_ASSETS_FETCH", };
    asked.push(args);
    return mark && ["mp:external/a", null];
  };
  Object.defineProperty(finder, "toString", { value: () => "" });
  class GuildStore {
    static displayName = "GuildStore";
    static getAll() { return []; }
    _dispatcher = { dispatch: async (action: never) => { sent.push(action); } };
  }
  const modules: Record<string, unknown> = {
    1: Function('class t{static displayName="GuildStore"}'),
    2: Function('return {type:"APPLICATION_ASSETS_FETCH",a:1}'),
  };
  const load = Object.assign((id: string) => id === "1" ? { A: new GuildStore() } : { B: () => 1, C: finder }, { m: modules });
  assert.equal(findImages([load]), finder);
  assert.equal(findImages([Object.assign(() => ({}), { m: {} })]), null);

  const chunks: unknown[] = [];
  chunks.push = (chunk: unknown) => { (chunk as ((load: unknown) => void)[])[2]!(load); return 0; };
  const answers: ((published: unknown) => void)[] = [];
  const seen: number[] = [];
  setGlobal("window", {
    webpackChunkdiscord_app: chunks,
    __TAURI_INTERNALS__: {
      invoke: (command: string, args: { seen: number }) => {
        assert.equal(command, "shared_activities");
        seen.push(args.seen);
        return new Promise((resolve) => answers.push(resolve));
      },
    },
  });
  const publish = async (version: number, ...list: Shared[]): Promise<void> => {
    answers.shift()!({ version, activities: Object.fromEntries(list.map((item) => [item.socket, item])) });
    await settle();
    t.mock.timers.tick(1000);
    await settle();
  };

  let allowed = true;
  let changes = 0;
  const following = followShared(() => allowed, () => { changes++; });
  void followShared(() => allowed, () => { changes += 100; });

  await publish(2, shared(1, "Titre", { large_image: "https://exemple.org/a.png", small_image: "perdue", large_text: "Album" }));
  assert.deepEqual(asked, [["app1", ["https://exemple.org/a.png", "perdue"]]]);
  assert.deepEqual([sent[0]!.socketId, sent[0]!.pid], ["oxalis-app-1", 41]);
  assert.deepEqual(sent[0]!.activity?.assets, { large_image: "mp:external/a", large_text: "Album" });

  await publish(2, shared(1, "Titre", { large_image: "https://exemple.org/a.png", small_image: "perdue", large_text: "Album" }));
  assert.deepEqual([sent.length, changes], [1, 1], "rien de renvoyé sans changement");

  assert.ok(isShared({ id: "autre", name: "Autre", pid: 41 }));
  assert.ok(isShared({ id: "app1", name: "Autre", pid: 1 }));
  assert.ok(isShared({ id: "autre", name: "Appli 1", pid: 1 }));
  assert.ok(!isShared({ id: "autre", name: "Autre", pid: 1 }));

  await publish(3, shared(2, "Deux"));
  assert.deepEqual(sent.slice(1).map(({ socketId, activity }) => [socketId, activity?.details]), [["oxalis-app-1", undefined], ["oxalis-app-2", "Deux"]]);

  await resendShared();
  assert.equal(sent.length, 4, "renvoyé après une reconnexion");

  await hideShared();
  assert.deepEqual([sent.length, sent[4]!.activity], [5, null]);

  allowed = false;
  await publish(4, shared(2, "Trois"));
  await following;
  assert.equal(sent.length, 5, "rien quand Discord ne partage pas l'activité");
  assert.deepEqual(seen, [0, 2, 2, 3]);
});

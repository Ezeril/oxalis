// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { currentPhoto, findLoader, loadUser, photoUrl, type Require } from "../src/users.ts";

const ID = "638010023087177729";
const HASH = "0123456789abcdef0123456789abcdef";

function fakeClient(known: Record<string, unknown>, remote: Record<string, unknown> = {}) {
  const requests: string[] = [];
  const u = { getUser: (id: string) => known[id] };
  const s = { get: ({ url }: { url: string }) => { requests.push(url); return Promise.resolve(remote[url]); } };
  const E = { USER: (id: string) => `/users/${id}` };
  const source = "function(e){let t=u.getUser(e);return null!=t?Promise.resolve(t):s.get({url:E.USER(e)})}";
  const wz = Function("u", "s", "E", `return ${source}`)(u, s, E) as unknown;
  const executed: string[] = [];
  const load = ((id: string) => { executed.push(id); return { aa: () => 1, wz }; }) as Require;
  load.m = { "1": () => "autre", "2": Function(`return { wz: ${source} }`) };
  return { load, requests, executed };
}

const other = Object.assign(() => ({}), { m: { "9": () => 0 } }) as unknown as Require;

test("trouve la fonction dans le bon chargeur sans exécuter d'autre module", () => {
  const { load, executed } = fakeClient({});
  assert.ok(findLoader([other, load]));
  assert.deepEqual(executed, ["2"]);
  assert.equal(findLoader([other]), null);
});

test("seule une vraie empreinte de photo donne une adresse", () => {
  assert.equal(photoUrl(ID, HASH), `https://cdn.discordapp.com/avatars/${ID}/${HASH}.webp?size=128`);
  assert.ok(photoUrl(ID, `a_${HASH}`));
  for (const bad of [null, undefined, "", "../x", 5]) assert.equal(photoUrl(ID, bad), null, String(bad));
});

function setWindow(chunks: unknown[]): void {
  Object.defineProperty(globalThis, "window", { value: { webpackChunkdiscord_app: chunks }, configurable: true, writable: true });
}

test("une photo changée est vue à l'ouverture suivante, et un échec laisse l'initiale", async (t: TestContext) => {
  const warnings = t.mock.method(console, "warn", () => {});
  setWindow([]);
  assert.equal(await currentPhoto(ID), null);
  assert.equal(warnings.mock.callCount(), 1);

  const known: Record<string, unknown> = { [ID]: { avatar: HASH } };
  const { load, requests } = fakeClient(known, { "/users/1257084693787181067": { avatar: HASH } });
  const chunks: unknown[] = [];
  chunks.push = (chunk: unknown) => {
    (chunk as [unknown, unknown, (load: Require) => void])[2](load);
    return Array.prototype.push.call(chunks, chunk);
  };
  setWindow(chunks);
  assert.equal(await currentPhoto(ID), photoUrl(ID, HASH));
  assert.equal(chunks.length, 0, "aucune trace dans la page");

  known[ID] = { avatar: `a_${HASH}` };
  assert.equal(await currentPhoto(ID), photoUrl(ID, `a_${HASH}`));
  assert.deepEqual(requests, [], "déjà connu : aucune requête");

  assert.equal(await currentPhoto("1257084693787181067"), photoUrl("1257084693787181067", HASH));
  assert.equal(requests.length, 1);
  await assert.rejects(loadUser("../@me"), /invalide/);
  assert.equal(requests.length, 1);
});

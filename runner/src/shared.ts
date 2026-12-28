// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { invokeOxalis, warn } from "./log.ts";
import { dispatch } from "./stores.ts";
import { pageLoaders, type Require } from "./users.ts";

export interface Shared {
  socket: number;
  pid: number;
  activity: Activity;
}

interface Activity {
  application_id: string;
  name: string;
  assets?: Record<string, string>;
  [key: string]: unknown;
}

interface Published {
  version: number;
  activities: Record<string, Shared>;
}

type FindImages = (application: string, images: (string | undefined)[]) => Promise<(string | null | undefined)[]>;

const PAUSE_MS = 1000;
const RETRY_MS = 15_000;
const IMAGES = ["large_image", "small_image"] as const;
const FINDER = 'type:"APPLICATION_ASSETS_FETCH",';

const sent = new Map<number, string>();
let current: Shared[] = [];
let running = false;
let imagesFinder: FindImages | null = null;
let queue: Promise<void> = Promise.resolve();

const finds = (value: unknown): boolean =>
  typeof value === "function" && Function.prototype.toString.call(value).includes(FINDER);

export function findImages(loaders: readonly Require[]): FindImages | null {
  for (const load of loaders) {
    const id = Object.keys(load.m).find((key) => finds(load.m[key]));
    if (id === undefined) continue;
    const found = Object.values(load(id) as Record<string, unknown>).find(finds);
    if (found) return found as FindImages;
  }
  return null;
}

async function withImages(activity: Activity): Promise<Activity> {
  if (!activity.assets) return activity;
  const assets = { ...activity.assets };
  let found: (string | null | undefined)[] = [];
  try {
    imagesFinder ??= findImages(pageLoaders());
    if (!imagesFinder) throw new Error("fonction de Discord introuvable");
    if (IMAGES.some((key) => assets[key])) {
      found = await imagesFinder(activity.application_id, IMAGES.map((key) => assets[key]));
    }
  } catch (error) {
    warn("images d'une activité partagée non affichées", error);
  }
  IMAGES.forEach((key, index) => {
    const image = found[index];
    if (image) assets[key] = image;
    else delete assets[key];
  });
  return { ...activity, assets };
}

async function send(socket: number, shared: Shared | null): Promise<void> {
  await dispatch({
    type: "LOCAL_ACTIVITY_UPDATE",
    socketId: `oxalis-app-${socket}`,
    pid: shared?.pid ?? 1,
    applicationId: shared?.activity.application_id,
    activity: shared && await withImages(shared.activity),
  });
}

async function update(list: Shared[]): Promise<void> {
  for (const socket of [...sent.keys()]) {
    if (list.some((shared) => shared.socket === socket)) continue;
    await send(socket, null);
    sent.delete(socket);
  }
  for (const shared of list) {
    const key = JSON.stringify(shared);
    if (sent.get(shared.socket) === key) continue;
    await send(shared.socket, shared);
    sent.set(shared.socket, key);
  }
}

function apply(list: Shared[]): Promise<void> {
  current = list;
  const done = queue.then(() => update(list));
  queue = done.catch(() => {});
  return done;
}

export function isShared(game: { id: string; name: string; pid: number }): boolean {
  return current.some(({ pid, activity }) =>
    pid === game.pid || activity.application_id === game.id || activity.name === game.name);
}

export async function resendShared(): Promise<void> {
  sent.clear();
  await apply(current);
}

export async function hideShared(): Promise<void> {
  await apply([]);
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function followShared(allowed: () => boolean, changed: () => void): Promise<void> {
  if (running) return;
  running = true;
  let seen = 0;
  while (allowed()) {
    let wait = PAUSE_MS;
    try {
      const { version, activities } = (await invokeOxalis("shared_activities", { seen })) as Published;
      if (!allowed()) break;
      await apply(Object.values(activities));
      if (version !== seen) changed();
      seen = version;
    } catch (error) {
      warn("activités des applications non affichées", error);
      wait = RETRY_MS;
    }
    await pause(wait);
  }
  running = false;
  try {
    await apply([]);
  } catch (error) {
    warn("activités des applications non retirées", error);
  }
}

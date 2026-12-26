// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { warn } from "./log.ts";

export interface User {
  avatar?: unknown;
}

type Loader = (id: string) => Promise<User | undefined>;

export interface Require {
  (id: string): unknown;
  m: Record<string, unknown>;
}

const LOADER = /return null!=([\w$]+)\?Promise\.resolve\(\1\):[\w$.]+\.get\(\{url:[\w$.]+\.USER\(/;

const isLoader = (value: unknown): boolean =>
  typeof value === "function" && LOADER.test(Function.prototype.toString.call(value));

export function findLoader(loaders: readonly Require[]): Loader | null {
  for (const load of loaders) {
    const id = Object.keys(load.m).find((key) => isLoader(load.m[key]));
    if (id === undefined) continue;
    const found = Object.values(load(id) as Record<string, unknown>).find(isLoader);
    if (found) return found as Loader;
  }
  return null;
}

export function pageLoaders(): Require[] {
  const chunks = (window as unknown as { webpackChunkdiscord_app?: unknown[] }).webpackChunkdiscord_app;
  const loaders: Require[] = [];
  if (chunks) {
    chunks.push([[Symbol("oxalis")], {}, (load: Require) => { loaders.push(load); }]);
    chunks.pop();
  }
  return loaders;
}

export function photoUrl(id: string, avatar: unknown): string | null {
  return typeof avatar === "string" && /^(a_)?[0-9a-f]{32}$/.test(avatar)
    ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.webp?size=128`
    : null;
}

let loader: Loader | null = null;

export async function loadUser(id: string): Promise<User | undefined> {
  if (!/^\d{17,20}$/.test(id)) throw new Error("identifiant Discord invalide");
  loader ??= findLoader(pageLoaders());
  if (!loader) throw new Error("fonction de Discord introuvable");
  return loader(id);
}

export async function currentPhoto(id: string): Promise<string | null> {
  try {
    return photoUrl(id, (await loadUser(id))?.avatar);
  } catch (error) {
    warn("photo de profil indisponible", error instanceof Error ? error.message : "refusée par Discord");
    return null;
  }
}

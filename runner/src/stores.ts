// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { onPageChange } from "./page.ts";
import { pageLoaders, type Require } from "./users.ts";

export interface Action {
  type: string;
  [key: string]: unknown;
}

type Handler = (action: Action) => void;

interface Dispatcher {
  dispatch(action: Action): Promise<void>;
  subscribe(type: string, handler: Handler): void;
  unsubscribe(type: string, handler: Handler): void;
}

export interface Store {
  getName(): string;
  _dispatcher: Dispatcher;
  [key: string]: unknown;
}

const ENTRY = "GuildStore";
const DECLARED = `displayName="${ENTRY}"`;
const PRIVATE = "AuthenticationStore";
const CONNECTED = '[data-list-id="guildsnav"]';

let entry: Store | null = null;

export function findEntry(loaders: readonly Require[]): Store | null {
  for (const load of loaders) {
    const id = Object.keys(load.m).find((key) => Function.prototype.toString.call(load.m[key]).includes(DECLARED));
    if (id === undefined) continue;
    const found = Object.values(load(id) as Record<string, unknown>).find(
      (value) => (value as { constructor?: { displayName?: unknown } } | null)?.constructor?.displayName === ENTRY,
    );
    if (found) return found as Store;
  }
  return null;
}

function getEntry(): Store {
  entry ??= findEntry(pageLoaders());
  if (!entry) throw new Error("données de Discord introuvables ; attends oxalis.whenReady");
  return entry;
}

export function store(name: string): Store {
  if (name === PRIVATE) throw new Error(`« ${name} » contient ta session : accès refusé`);
  const all = (getEntry().constructor as unknown as { getAll(): Store[] }).getAll();
  const found = all.find((item) => item.getName() === name);
  if (!found) throw new Error(`« ${name} » introuvable dans Discord`);
  return found;
}

export async function dispatch(action: Action): Promise<void> {
  if (typeof action?.type !== "string") throw new Error("une action doit avoir un type");
  await getEntry()._dispatcher.dispatch(action);
}

export function onAction(type: string, handler: Handler): () => void {
  const dispatcher = getEntry()._dispatcher;
  dispatcher.subscribe(type, handler);
  return () => { dispatcher.unsubscribe(type, handler); };
}

export function whenReady(run: () => void): void {
  const stop = onPageChange((has) => {
    if (!has(CONNECTED)) return;
    stop();
    run();
  });
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { pageLoaders, type Require } from "./users.ts";

export interface MemberCounts {
  total: number | null;
  online: number | null;
  voice: number;
}

interface Store {
  addChangeListener(listener: () => void): void;
}

interface Stores {
  GuildMemberCountStore: Store & {
    getMemberCount(guild: string): number | null | undefined;
    getOnlineCount(guild: string): number | null | undefined;
  };
  VoiceStateStore: Store & { getVoiceStates(guild: string): Record<string, { channelId?: string | null }> | undefined };
  ChannelStore: Store & { getChannel(id: string): unknown };
  PermissionStore: Store & { can(permission: bigint, channel: unknown): boolean };
}

const NAMES = ["GuildMemberCountStore", "VoiceStateStore", "ChannelStore", "PermissionStore"] as const;
const DECLARED = new RegExp(`displayName="(${NAMES.join("|")})"`);
const VIEW_CHANNEL = 1n << 10n;

export function findStores(loaders: readonly Require[]): Stores | null {
  for (const load of loaders) {
    const found: Partial<Record<(typeof NAMES)[number], unknown>> = {};
    for (const id of Object.keys(load.m)) {
      const name = DECLARED.exec(Function.prototype.toString.call(load.m[id]))?.[1] as (typeof NAMES)[number] | undefined;
      if (!name) continue;
      found[name] ??= Object.values(load(id) as Record<string, unknown>).find(
        (value) => (value as { constructor?: { displayName?: unknown } } | null)?.constructor?.displayName === name,
      );
    }
    if (NAMES.every((name) => found[name])) return found as unknown as Stores;
  }
  return null;
}

let stores: Stores | null = null;

function getStores(): Stores {
  stores ??= findStores(pageLoaders());
  if (!stores) throw new Error("nombres de membres introuvables dans Discord");
  return stores;
}

export function memberCounts(guild: string): MemberCounts {
  const { GuildMemberCountStore: members, VoiceStateStore: voices, ChannelStore: channels, PermissionStore: permissions } = getStores();
  const visible = new Map<string, boolean>();
  let voice = 0;
  for (const { channelId } of Object.values(voices.getVoiceStates(guild) ?? {})) {
    if (!channelId) continue;
    let seen = visible.get(channelId);
    if (seen === undefined) {
      const channel = channels.getChannel(channelId);
      seen = channel != null && permissions.can(VIEW_CHANNEL, channel);
      visible.set(channelId, seen);
    }
    if (seen) voice++;
  }
  return { total: members.getMemberCount(guild) ?? null, online: members.getOnlineCount(guild) ?? null, voice };
}

export function onMemberCounts(listener: () => void): void {
  const { GuildMemberCountStore, VoiceStateStore } = getStores();
  GuildMemberCountStore.addChangeListener(listener);
  VoiceStateStore.addChangeListener(listener);
}

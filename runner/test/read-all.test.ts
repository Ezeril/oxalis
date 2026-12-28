// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../../apps/oxalis-desktop/plugins/read-all/script.js", import.meta.url), "utf8");

interface Button { label: string; icon: string; onClick: () => Promise<void> }

function start(unread: Set<string>) {
  const sent: { type: string; context: string; channels: { channelId: string; messageId: string; readStateType: number }[] }[] = [];
  const buttons: Button[] = [];
  const stores: Record<string, unknown> = {
    GuildStore: { getGuilds: () => ({ a: {}, b: {} }) },
    GuildChannelStore: {
      getSelectableChannelIds: (server: string) => [`${server}-texte`, `${server}-calme`],
      getVocalChannelIds: (server: string) => [`${server}-vocal`, `${server}-texte`],
    },
    ActiveJoinedThreadsStore: { getActiveJoinedThreadsForGuild: (server: string) => (server === "a" ? { "a-texte": { "a-fil": {} } } : {}) },
    ReadStateStore: { hasUnreadOrMentions: (id: string) => unread.has(id), lastMessageId: (id: string) => `m-${id}` },
  };
  Function("oxalis", script)({
    whenReady: (run: () => void) => run(),
    title: () => "Titre",
    store: (name: string) => { assert.ok(stores[name], name); return stores[name]; },
    addServerButton: (button: Button) => buttons.push(button),
    dispatch: async (action: (typeof sent)[number]) => {
      sent.push(action);
      for (const { channelId } of action.channels) unread.delete(channelId);
    },
  });
  return { sent, buttons };
}

test("un clic marque une seule fois chaque salon, vocal et fil non lu des serveurs", async () => {
  const { sent, buttons } = start(new Set(["a-texte", "a-fil", "b-vocal", "message-prive"]));
  assert.deepEqual([buttons.length, buttons[0]!.label, sent.length], [1, "Titre", 0], "rien n'est lu sans clic");
  await buttons[0]!.onClick();
  assert.deepEqual([sent.length, sent[0]!.type, sent[0]!.context], [1, "BULK_ACK", "APP"]);
  assert.deepEqual(sent[0]!.channels, ["a-texte", "a-fil", "b-vocal"].map((id) => ({ channelId: id, messageId: `m-${id}`, readStateType: 0 })));
  await buttons[0]!.onClick();
  assert.equal(sent.length, 1, "rien n'est envoyé quand tout est lu");
});

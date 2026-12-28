// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

function channelIds(server) {
  const lists = oxalis.store("GuildChannelStore");
  const threads = oxalis.store("ActiveJoinedThreadsStore").getActiveJoinedThreadsForGuild(server);
  return [
    ...lists.getSelectableChannelIds(server),
    ...lists.getVocalChannelIds(server),
    ...Object.values(threads).flatMap((group) => Object.keys(group)),
  ];
}

async function readAll() {
  const reads = oxalis.store("ReadStateStore");
  const servers = Object.keys(oxalis.store("GuildStore").getGuilds());
  const channels = [...new Set(servers.flatMap(channelIds))]
    .filter((channelId) => reads.hasUnreadOrMentions(channelId))
    .map((channelId) => ({ channelId, messageId: reads.lastMessageId(channelId), readStateType: 0 }));
  if (channels.length > 0) await oxalis.dispatch({ type: "BULK_ACK", context: "APP", channels });
}

oxalis.whenReady(() => {
  oxalis.addServerButton({
    label: oxalis.title(),
    icon: "M1.5 12.6 3 11.1l4 4 9.5-9.5L18 7.1l-11 11zM10 16.6l11-11 1.5 1.5-11 11z",
    onClick: readAll,
  });
});

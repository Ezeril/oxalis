// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { needsDiscordApp, questOf } from "../src/quests.ts";

const quest = (tasks: string[], completedAt: string | null = null) => ({
  config: { taskConfigV2: { tasks: Object.fromEntries(tasks.map((task) => [task, {}])) } },
  userStatus: { completedAt },
});

test("l'identifiant de la quête est lu dans sa tuile", () => {
  assert.equal(questOf("quest-tile-1333839522189938740"), "1333839522189938740");
  assert.equal(questOf("quest-tile-1333839522189938740-section"), "1333839522189938740");
  for (const id of ["quest-tile-", "quest-tile-abc", "autre-1333839522189938740", "quest-tile-1333839522189938740x"]) assert.equal(questOf(id), null, id);
});

test("seules les quêtes de jeu encore à faire renvoient vers l'application Discord", () => {
  assert.equal(needsDiscordApp(quest(["PLAY_ON_DESKTOP"])), true);
  assert.equal(needsDiscordApp(quest(["STREAM_ON_DESKTOP"])), true);
  assert.equal(needsDiscordApp(quest(["PLAY_ON_XBOX", "PLAY_ON_DESKTOP"])), true);
  assert.equal(needsDiscordApp({ ...quest(["PLAY_ON_DESKTOP"]), userStatus: null }), true);
  for (const tasks of [["WATCH_VIDEO"], ["WATCH_VIDEO", "PLAY_ON_DESKTOP"], ["PLAY_ACTIVITY"], ["PLAY_ON_XBOX"], []]) assert.equal(needsDiscordApp(quest(tasks)), false, tasks.join());
  assert.equal(needsDiscordApp(quest(["PLAY_ON_DESKTOP"], "2027-01-01T00:00:00Z")), false);
  assert.equal(needsDiscordApp(undefined), false);
  assert.equal(needsDiscordApp({}), false);
});

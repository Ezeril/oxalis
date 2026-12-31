// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings } from "./i18n.ts";
import { newVersions, type PluginView, type SharedPlugin } from "./library.ts";
import { invokeOxalis, warn } from "./log.ts";
import { setNotice } from "./notices.ts";

const NOTICE = "plugin-updates";
const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const keyOf = ({ id, version }: SharedPlugin): string => `${id} ${version}`;

const seen = new Set<string>();
let waiting: SharedPlugin[] = [];

export function pluginUpdatesSeen(): void {
  for (const plugin of waiting) seen.add(keyOf(plugin));
  waiting = [];
  setNotice(NOTICE, null);
}

export async function checkPluginUpdates(show: () => void): Promise<void> {
  try {
    const plugins = (await invokeOxalis("get_plugins")) as PluginView[];
    const shared = plugins.some(({ library }) => library) ? (await invokeOxalis("get_library")) as SharedPlugin[] : [];
    waiting = newVersions(plugins, shared).filter((plugin) => !seen.has(keyOf(plugin)));
  } catch (error) {
    warn("recherche de mises à jour des plugins impossible", error);
    return;
  }
  if (waiting.length === 0) return setNotice(NOTICE, null);
  const { language, text } = currentStrings();
  setNotice(NOTICE, {
    title: text.pluginUpdates,
    help: new Intl.ListFormat(language, { type: "unit" }).format(waiting.map(({ name, version }) => `${name} ${version}`)),
    buttons: [{ label: text.updateLater, run: pluginUpdatesSeen }, { label: text.pluginUpdatesShow, run: show }],
  });
}

export function startPluginUpdates(show: () => void): void {
  setTimeout(() => void checkPluginUpdates(show), FIRST_CHECK_MS);
  setInterval(() => void checkPluginUpdates(show), CHECK_EVERY_MS);
}

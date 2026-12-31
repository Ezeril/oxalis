// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import type { SettingState, SettingValue } from "./plugin-settings.ts";

const SITE = "https://oxalis.officiel-dev.workers.dev/";
const SITE_LANGUAGES = ["en", "es", "ar", "zh", "ja"];

export interface Author {
  name: string;
  discord: string | null;
}

export interface SharedPlugin {
  id: string;
  name: string;
  version: string;
  descriptions: Readonly<Record<string, string>>;
  authors: Author[];
  permissions: string[];
}

export interface PluginSetting extends SettingState {
  label: string;
  default: SettingValue;
}

export interface PluginView {
  id: string;
  name: string;
  description: string;
  authors: Author[];
  version: string;
  permissions: string[];
  settings: PluginSetting[];
  required: boolean;
  enabled: boolean;
  state: "stopped" | "running" | "failed";
  error: string | null;
  personal: boolean;
  library: boolean;
  broken: boolean;
}

export interface ShelfItem {
  folder: string;
  plugin: PluginView;
  installed: boolean;
  outdated: boolean;
  shared: boolean;
}

const plain = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function isFound(query: string, about: string): boolean {
  const text = plain(about);
  return plain(query).split(/\s+/).every((word) => text.includes(word));
}

export function describe(plugin: SharedPlugin, language: string): string {
  const texts = plugin.descriptions;
  return texts[language] ?? texts[language.split("-")[0]!] ?? texts.en ?? texts.fr ?? "";
}

export function codeUrl(id: string, language: string): string {
  const base = language.split("-")[0]!;
  const folder = base === "fr" ? "" : `${SITE_LANGUAGES.includes(base) ? base : "en"}/`;
  return `${SITE}${folder}plugins#${encodeURIComponent(id)}`;
}

export function newVersions(plugins: readonly PluginView[], shared: readonly SharedPlugin[]): SharedPlugin[] {
  const installed = new Map(plugins.filter(({ library, broken }) => library && !broken).map(({ id, version }) => [id, version]));
  return shared.filter(({ id, version }) => installed.has(id) && installed.get(id) !== version);
}

export function shelf(plugins: readonly PluginView[], shared: readonly SharedPlugin[], language: string): ShelfItem[] {
  const folderOf = ({ id, broken }: PluginView): string => (broken ? id.slice(1) : id);
  const known = new Map(shared.map((plugin) => [plugin.id, plugin]));
  const taken = new Set(plugins.map(folderOf));
  const installed = plugins.filter(({ library }) => library).map((plugin): ShelfItem => {
    const folder = folderOf(plugin);
    const latest = known.get(folder);
    return {
      folder,
      plugin: latest ? { ...plugin, name: latest.name, description: describe(latest, language) } : plugin,
      installed: true,
      outdated: latest !== undefined && latest.version !== plugin.version,
      shared: latest !== undefined,
    };
  });
  const available = shared.filter(({ id }) => !taken.has(id)).map((plugin): ShelfItem => ({
    folder: plugin.id,
    plugin: {
      id: plugin.id, name: plugin.name, description: describe(plugin, language), authors: plugin.authors,
      version: plugin.version, permissions: plugin.permissions, settings: [], required: false, enabled: false, state: "stopped",
      error: null, personal: true, library: true, broken: false,
    },
    installed: false,
    outdated: false,
    shared: true,
  }));
  return [...installed, ...available].sort((a, b) => a.plugin.name.localeCompare(b.plugin.name, language));
}

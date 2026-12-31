// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type SettingValue = boolean | string;

export interface SettingState {
  id: string;
  type: "color" | "toggle" | "text";
  value: SettingValue;
}

type Listener = (value: SettingValue) => unknown;

interface Live {
  settings: Map<string, SettingState>;
  listeners: Map<string, Set<Listener>>;
  sheet: CSSStyleSheet;
}

const live = new Map<string, Live>();

function cssValue({ type, value }: SettingState): string {
  if (type === "toggle") return value ? "1" : "0";
  if (type === "color") return String(value);
  return `"${String(value).replace(/["\\\p{Cc}]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `)}"`;
}

export function settingsCss(plugin: string, settings: Iterable<SettingState>): string {
  return `:root{${Array.from(settings, (setting) => `--oxalis-${plugin}--${setting.id}:${cssValue(setting)}`).join(";")}}`;
}

export function scopeStyle(plugin: string, css: string): string {
  return css.replace(/(?<![\w-])--oxalis-(?=[a-z])/g, `--oxalis-${plugin}--`);
}

export function startPluginSettings(plugin: string, settings: readonly SettingState[]): void {
  if (settings.length === 0) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(settingsCss(plugin, settings));
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  live.set(plugin, { settings: new Map(settings.map((setting) => [setting.id, { ...setting }])), listeners: new Map(), sheet });
}

export function readSetting(plugin: string, id: string): SettingValue {
  const setting = live.get(plugin)?.settings.get(id);
  if (!setting) throw new Error(`réglage « ${id} » absent de plugin.toml`);
  return setting.value;
}

export function onSetting(plugin: string, id: string, listener: Listener, problem: (error: unknown) => void): () => void {
  if (typeof listener !== "function") throw new Error("onSetting demande un réglage et une fonction");
  const value = readSetting(plugin, id);
  const guarded = async (next: SettingValue): Promise<void> => {
    try {
      await listener(next);
    } catch (error) {
      problem(error);
    }
  };
  const { listeners } = live.get(plugin)!;
  const known = listeners.get(id) ?? new Set();
  listeners.set(id, known.add(guarded));
  void guarded(value);
  return () => { known.delete(guarded); };
}

export function changeSetting(plugin: string, id: string, value: SettingValue): void {
  const running = live.get(plugin);
  const setting = running?.settings.get(id);
  if (!running || !setting || setting.value === value) return;
  setting.value = value;
  running.sheet.replaceSync(settingsCss(plugin, running.settings.values()));
  for (const listener of [...running.listeners.get(id) ?? []]) listener(value);
}

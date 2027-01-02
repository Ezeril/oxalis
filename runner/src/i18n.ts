// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import bg from "./locales/bg.ts";
import cs from "./locales/cs.ts";
import da from "./locales/da.ts";
import de from "./locales/de.ts";
import el from "./locales/el.ts";
import en from "./locales/en.ts";
import es from "./locales/es.ts";
import fi from "./locales/fi.ts";
import fr from "./locales/fr.ts";
import hi from "./locales/hi.ts";
import hr from "./locales/hr.ts";
import hu from "./locales/hu.ts";
import it from "./locales/it.ts";
import ja from "./locales/ja.ts";
import ko from "./locales/ko.ts";
import lt from "./locales/lt.ts";
import nl from "./locales/nl.ts";
import no from "./locales/no.ts";
import pl from "./locales/pl.ts";
import pt from "./locales/pt.ts";
import ro from "./locales/ro.ts";
import ru from "./locales/ru.ts";
import sv from "./locales/sv.ts";
import th from "./locales/th.ts";
import tr from "./locales/tr.ts";
import uk from "./locales/uk.ts";
import vi from "./locales/vi.ts";
import zhCN from "./locales/zh-CN.ts";
import zhTW from "./locales/zh-TW.ts";

export type OptionText = readonly [label: string, help: string];

export type Plural = Readonly<{ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>>;

export interface Strings {
  subtitle: string;
  notifications: string;
  taskbar_badge: OptionText;
  taskbar_flash: OptionText;
  window: string;
  custom_titlebar: OptionText;
  start_minimized: OptionText;
  screenShare: string;
  screen_share_picker: OptionText;
  advanced: string;
  client: OptionText;
  stable: string;
  ptb: string;
  canary: string;
  safe_mode: OptionText;
  restart: string;
  restartNow: string;
  saveError: string;
  loadError: string;
  shareHint: string;
  resolution: string;
  sourceSize: string;
  frameRate: string;
  fps: string;
  shareSound: string;
  cancel: string;
  next: string;
  back: string;
  forward: string;
  minimize: string;
  maximize: string;
  close: string;
  comfort: string;
  always_on_top: OptionText;
  blur_inactive: OptionText;
  night_filter: OptionText;
  title_clock: OptionText;
  openLink: string;
  copyLink: string;
  copyImage: string;
  saveImage: string;
  copyImageLink: string;
  cut: string;
  copy: string;
  paste: string;
  selectAll: string;
  noSuggestion: string;
  copyError: string;
  pasteError: string;
  saveFileError: string;
  downloaded: string;
  double_click: OptionText;
  valid_mentions: OptionText;
  member_count: OptionText;
  read_all: OptionText;
  membersOnline: string;
  membersTotal: Plural;
  membersVoice: string;
  settings: string;
  about: string;
  aboutSubtitle: string;
  plugins: string;
  pluginsSubtitle: string;
  pluginsSafeMode: string;
  pluginFailed: string;
  version: OptionText;
  engine: OptionText;
  license: OptionText;
  modifiedClient: string;
  update: OptionText;
  updateCheck: string;
  updateChecking: string;
  updateLatest: string;
  updateUnsupported: string;
  updateCheckError: string;
  updateAvailable: string;
  updateHelp: string;
  updateInstall: string;
  updateLater: string;
  updateDownloading: string;
  updateError: string;
  report: OptionText;
  reportOpen: string;
  reportNotice: string;
  reportNoticeHelp: string;
  reportDecline: string;
  reportIntro: string;
  reportCopy: string;
  reportCopied: string;
  reportGithub: string;
  reportGithubHelp: string;
  reportError: string;
  createdBy: string;
  discordProfile: string;
  builtInPlugins: string;
  personalPlugins: string;
  personalHelp: string;
  personalEmpty: string;
  openFolder: string;
  openFolderError: string;
  pluginInvalid: string;
  accessStyles: string;
  accessPatches: string;
  accessScripts: string;
  accessWarning: string;
  library: string;
  libraryHelp: string;
  libraryError: string;
  libraryActionError: string;
  install: string;
  installed: string;
  remove: string;
  readCode: string;
  resetSettings: string;
  searchPlugins: string;
  noPlugin: string;
  pluginUpdates: string;
  pluginUpdatesShow: string;
  openQuest: string;
  colorShade: string;
  colorHue: string;
  colorCode: string;
}

export const PLUGIN_TEXTS: Readonly<Record<string, "double_click" | "valid_mentions" | "member_count" | "read_all">> = {
  "double-click": "double_click",
  "valid-mentions": "valid_mentions",
  "member-count": "member_count",
  "read-all": "read_all",
};

export const LANGUAGES = {
  bg, cs, da, de, el, en, es, fi, fr, hi, hr, hu, it, ja, ko, lt, nl, no, pl, pt, ro, ru, sv, th, tr, uk, vi,
  "zh-CN": zhCN, "zh-TW": zhTW,
} satisfies Record<string, () => Strings>;

export type Language = keyof typeof LANGUAGES;

export function pickLanguage(locale: string): Language {
  const [base = "", ...rest] = locale.trim().toLowerCase().split(/[-_]/);
  if (base === "zh") return rest.some((part) => ["tw", "hk", "mo", "hant"].includes(part)) ? "zh-TW" : "zh-CN";
  return Object.hasOwn(LANGUAGES, base) ? (base as Language) : "en";
}

let current: { language: Language; text: Strings } | null = null;

export function currentStrings(): { language: Language; text: Strings } {
  const language = pickLanguage(document.documentElement.lang);
  if (current?.language !== language) current = { language, text: LANGUAGES[language]() };
  return current;
}

export function pluginTitle(id: string): string {
  const key = Object.hasOwn(PLUGIN_TEXTS, id) ? PLUGIN_TEXTS[id] : undefined;
  return key ? currentStrings().text[key][0] : id;
}

export function memberCountLabel(kind: "online" | "total" | "voice", count: number): { number: string; label: string } {
  const { language, text } = currentStrings();
  const number = new Intl.NumberFormat(document.documentElement.lang || language).format(count);
  const phrase = kind === "online" ? text.membersOnline
    : kind === "voice" ? text.membersVoice
    : text.membersTotal[new Intl.PluralRules(language).select(count)] ?? text.membersTotal.other;
  return { number, label: phrase.replace("{count}", number) };
}

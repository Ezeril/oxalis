// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { applyExtras } from "./extras.ts";
import { currentStrings, PLUGIN_TEXTS, type OptionText, type Strings } from "./i18n.ts";
import { checkUpdate, installUpdate, onUpdateState, updateState, updateText } from "./updates.ts";
import { currentPhoto } from "./users.ts";
import { fail, warn } from "./log.ts";
import { openReport, reportPlugin } from "./report.ts";
import { SCREENSHARE_ID, isListOpen } from "./screenshare.ts";

const ROOT_ID = "oxalis-settings-root";
const GROUP_ID = "oxalis-settings-group";
const PAGE_ATTR = "data-oxalis-page";
const CRUMB_ID = "oxalis-settings-crumb";
const STYLE_ID = "oxalis-settings-style";
const OPEN_ATTR = "data-oxalis-settings-open";
const OBSERVER = Symbol.for("oxalis.settings.observer");

const APP_PANELS = ["system_panel", "language_and_time_panel", "appearance_panel", "voice_and_video_panel"];
const OPEN_TIMEOUT_MS = 5000;

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<any>;

interface Author {
  name: string;
  discord: string | null;
}

interface PluginView {
  id: string;
  name: string;
  description: string;
  authors: Author[];
  version: string;
  permissions: string[];
  required: boolean;
  enabled: boolean;
  state: "stopped" | "running" | "failed";
  error: string | null;
  personal: boolean;
  broken: boolean;
}

interface Config {
  schema_version: number;
  general: {
    client_url: string;
    safe_mode: boolean;
    start_minimized: boolean;
    custom_titlebar: boolean;
    screen_share_picker: boolean;
    taskbar_badge: boolean;
    taskbar_flash: boolean;
    always_on_top: boolean;
    blur_inactive: boolean;
    night_filter: boolean;
    title_clock: boolean;
  };
  plugins: Record<string, { enabled?: boolean; settings?: Record<string, unknown> }>;
}

type Toggle = Exclude<keyof Config["general"], "client_url">;

export const SECTIONS: readonly { title: keyof Strings & ("notifications" | "comfort" | "window" | "screenShare" | "advanced"); options: readonly Toggle[] }[] = [
  { title: "notifications", options: ["taskbar_badge", "taskbar_flash"] },
  { title: "comfort", options: ["blur_inactive", "night_filter", "title_clock"] },
  { title: "window", options: ["always_on_top", "custom_titlebar", "start_minimized"] },
  { title: "screenShare", options: ["screen_share_picker"] },
  { title: "advanced", options: ["safe_mode"] },
];

export const PAGES = [
  { id: "settings", title: "settings", subtitle: "subtitle", icon: "M3 6h9v2H3ZM18 6h3v2h-3ZM13 4h4v6h-4ZM3 16h3v2H3ZM12 16h9v2h-9ZM7 14h4v6H7Z" },
  { id: "about", title: "about", subtitle: "aboutSubtitle", icon: "M12.7 9.9C13 7.6 11.9 4.5 13.9 2.5C15.7 0.7 18.3 2.3 17.8 4.8C20.3 4.3 21.9 6.9 20.1 8.7C18.1 10.7 15 9.6 12.7 9.9ZM12.7 11.3C15 11.6 18.1 10.5 20.1 12.5C21.9 14.3 20.3 16.9 17.8 16.4C18.3 18.9 15.7 20.5 13.9 18.7C11.9 16.7 13 13.6 12.7 11.3ZM11.3 11.3C11 13.6 12.1 16.7 10.1 18.7C8.3 20.5 5.7 18.9 6.2 16.4C3.7 16.9 2.1 14.3 3.9 12.5C5.9 10.5 9 11.6 11.3 11.3ZM11.3 9.9C9 9.6 5.9 10.7 3.9 8.7C2.1 6.9 3.7 4.3 6.2 4.8C5.7 2.3 8.3 0.7 10.1 2.5C12.1 4.5 11 7.6 11.3 9.9ZM11.8 17.9C11.9 19.6 11.6 20.9 10.8 22.1C11.2 22.4 11.7 22.7 12.1 23C13.1 21.4 13.4 19.7 13 17.9C12.7 17.5 12 17.5 11.8 17.9Z" },
  { id: "plugins", title: "plugins", subtitle: "pluginsSubtitle", icon: "M4 4h7v7H4ZM4 13h7v7H4ZM13 13h7v7h-7ZM15.500 4h2v2.500H20v2h-2.500V11h-2V8.500H13v-2h2.500Z" },
] as const;

type PageId = (typeof PAGES)[number]["id"];

export const CREATORS: readonly Author[] = [
  { name: "Ezeril", discord: "638010023087177729" },
  { name: "Nexon", discord: "1257084693787181067" },
];

const ACCESS = [
  ["styles", "accessStyles"],
  ["client_patches", "accessPatches"],
  ["scripts", "accessScripts"],
] as const;

export const INTERNAL_PLUGIN = "oxalis-info";

const CLIENTS = [
  ["stable", "https://discord.com/app"],
  ["ptb", "https://ptb.discord.com/app"],
  ["canary", "https://canary.discord.com/app"],
] as const;

export function clientChoices(current: string, text: Pick<Strings, "stable" | "ptb" | "canary">): { url: string; label: string }[] {
  const choices: { url: string; label: string }[] = CLIENTS.map(([name, url]) => ({ url, label: text[name] }));
  if (!choices.some(({ url }) => url === current)) choices.push({ url: current, label: current });
  return choices;
}

function invoke(): Invoke | null {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === "function" ? internals.invoke.bind(internals) : null;
}

export async function loadGeneral(): Promise<Config["general"]> {
  const call = invoke();
  if (!call) throw new Error("commandes Tauri absentes");
  return ((await call("get_config")) as Config).general;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function style(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = make("style");
  style.id = STYLE_ID;
  style.textContent = `
    [${OPEN_ATTR}] [class*="contentBody_"] { position: relative; }
    [${OPEN_ATTR}] [class*="contentBody_"] > :not(#${ROOT_ID}) { visibility: hidden; }
    [${OPEN_ATTR}] [class*="breadcrumbsNav_"]:not(#${CRUMB_ID}), [${OPEN_ATTR}] [class*="subnavContainer_"] { display: none; }
    [${PAGE_ATTR}][aria-current] { background: var(--background-mod-normal, rgba(151, 151, 159, .16)); color: var(--text-strong, #fbfbfb); }
    #${ROOT_ID} { position: absolute; inset: 0; z-index: 1; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--scrollbar-auto-thumb, #5b5c64) transparent; background: var(--background-base-low, #202024); color: var(--text-default, #efeff0); font-family: var(--font-primary, system-ui, sans-serif); font-size: 16px; line-height: 1.25; }
    #${ROOT_ID} .oxalis-panel { width: min(100% - 32px, 696px); margin: 0 auto; padding: 64px 0; }
    #${ROOT_ID} h2, #${ROOT_ID} h3 { margin: 0; color: var(--text-strong, #fbfbfb); font-weight: 500; }
    #${ROOT_ID} h2 { font-size: 24px; }
    #${ROOT_ID} h3 { font-size: 16px; }
    #${ROOT_ID} .oxalis-subtitle { margin: 8px 0 0; color: var(--text-subtle, #aaaab1); }
    #${ROOT_ID} section { margin-top: 32px; }
    #${ROOT_ID} .oxalis-row { display: flex; justify-content: space-between; gap: 24px; align-items: center; padding: 16px 0; border-bottom: 1px solid var(--border-subtle, #323338); }
    #${ROOT_ID} label.oxalis-row { cursor: pointer; }
    #${ROOT_ID} .oxalis-row:last-child { border-bottom: 0; }
    #${ROOT_ID} .oxalis-name { color: var(--text-strong, #fbfbfb); font-weight: 500; }
    #${ROOT_ID} .oxalis-help { margin-top: 4px; color: var(--text-subtle, #aaaab1); font-size: 14px; line-height: 1.35; }
    #${ROOT_ID} select { flex: none; max-width: 50%; padding: 10px 12px; border: 1px solid var(--input-border-default, #45464e); border-radius: var(--radius-sm, 8px); background: var(--input-background-default, #1c1c1f); color: var(--text-default, #efeff0); font: inherit; font-size: 14px; cursor: pointer; }
    #${ROOT_ID} select, #${ROOT_ID} select::picker(select) { appearance: base-select; }
    #${ROOT_ID} select { display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; }
    #${ROOT_ID} select::picker-icon { color: var(--text-subtle, #aaaab1); font-size: 10px; }
    #${ROOT_ID} select::picker(select) { margin-top: 4px; padding: 8px; border: 1px solid var(--border-subtle, #3a3a41); border-radius: 8px; background: var(--background-surface-higher, #28282d); color: var(--text-default, #efeff0); box-shadow: 0 12px 24px rgba(0, 0, 0, .35); }
    #${ROOT_ID} option { padding: 8px; border-radius: 4px; background: transparent; color: inherit; font-weight: 500; cursor: pointer; }
    #${ROOT_ID} option:hover, #${ROOT_ID} option:focus { background: var(--background-mod-normal, rgba(151, 151, 159, .16)); outline: none; }
    #${ROOT_ID} option::checkmark { order: 1; margin-left: auto; }
    #${ROOT_ID} .oxalis-value { flex: none; color: var(--text-subtle, #aaaab1); }
    #${ROOT_ID} .oxalis-problem { color: var(--text-feedback-critical, #f97b75); }
    #${ROOT_ID} .oxalis-notice { margin: 32px 0 0; padding: 12px 16px; border-left: 3px solid var(--status-warning, #f0b232); border-radius: 4px; background: var(--background-surface-high, #28282d); font-size: 14px; line-height: 1.4; }
    #${ROOT_ID} input[type="checkbox"] { appearance: none; flex: none; position: relative; width: 40px; height: 24px; margin: 0; border-radius: 12px; background: var(--background-mod-strong, #5b5c64); cursor: pointer; transition: background .15s; }
    #${ROOT_ID} input[type="checkbox"]::before { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
    #${ROOT_ID} input[type="checkbox"]:disabled { opacity: .5; cursor: default; }
    #${ROOT_ID} input[type="checkbox"]:checked { background: var(--switch-background-selected-default, #5865f2); }
    #${ROOT_ID} input[type="checkbox"]:checked::before { transform: translateX(16px); }
    #${ROOT_ID} :focus-visible, [${PAGE_ATTR}]:focus-visible { outline: 2px solid var(--text-link, #00b0f4); outline-offset: 2px; }
    #${ROOT_ID} .oxalis-status { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; position: sticky; bottom: 16px; margin: 24px 0 0; padding: 12px 16px; border: 1px solid var(--border-subtle, #323338); border-radius: var(--radius-sm, 8px); background: var(--background-surface-high, #28282d); color: var(--text-strong, #fbfbfb); font-size: 14px; }
    #${ROOT_ID} .oxalis-status:empty { visibility: hidden; }
    #${ROOT_ID} .oxalis-status.error { color: var(--text-feedback-critical, #f97b75); }
    #${ROOT_ID} .oxalis-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 16px; margin-top: 16px; }
    #${ROOT_ID} .oxalis-card { display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; min-width: 0; padding: 16px; border: 1px solid var(--border-subtle, #323338); border-radius: 12px; background: var(--background-surface-high, #28282d); }
    #${ROOT_ID} .oxalis-card-head { display: flex; align-items: center; gap: 12px; }
    #${ROOT_ID} .oxalis-card-title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    #${ROOT_ID} .oxalis-card .oxalis-help { margin: 0; overflow-wrap: anywhere; }
    #${ROOT_ID} .oxalis-symbol { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 10px; background: linear-gradient(135deg, #8b5cf6, #c084fc); color: #fff; }
    #${ROOT_ID} .oxalis-tags { display: flex; flex-wrap: wrap; gap: 6px; }
    #${ROOT_ID} .oxalis-tag { padding: 2px 8px; border-radius: 6px; background: var(--background-mod-normal, rgba(151, 151, 159, .16)); color: var(--text-subtle, #aaaab1); font-size: 12px; font-weight: 500; }
    #${ROOT_ID} .oxalis-authors { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--border-subtle, #323338); color: var(--text-subtle, #aaaab1); font-size: 14px; }
    #${ROOT_ID} .oxalis-author { display: inline-flex; align-items: center; gap: 6px; color: var(--text-strong, #fbfbfb); font-weight: 500; text-decoration: none; }
    #${ROOT_ID} a.oxalis-author:hover .oxalis-author-name { text-decoration: underline; }
    #${ROOT_ID} .oxalis-avatar { display: grid; place-items: center; overflow: hidden; flex: none; width: 24px; height: 24px; border-radius: 50%; color: #fff; font-size: 12px; font-weight: 600; }
    #${ROOT_ID} .oxalis-avatar img { width: 100%; height: 100%; object-fit: cover; }
    #${ROOT_ID} a.oxalis-card { flex-direction: row; align-items: center; color: inherit; text-decoration: none; transition: border-color .15s; }
    #${ROOT_ID} a.oxalis-card:hover { border-color: #a78bfa; }
    #${ROOT_ID} a.oxalis-card .oxalis-avatar { width: 48px; height: 48px; font-size: 20px; }
    #${ROOT_ID} .oxalis-hero { display: flex; align-items: center; gap: 16px; margin-top: 32px; padding: 24px; border-radius: 12px; background: linear-gradient(120deg, #2e1a55, #6d3fc0); color: #fff; }
    #${ROOT_ID} .oxalis-hero svg { flex: none; width: 56px; height: 56px; }
    #${ROOT_ID} .oxalis-hero-name { font-size: 28px; font-weight: 600; }
    #${ROOT_ID} .oxalis-hero-version { margin-top: 4px; opacity: .85; font-size: 14px; }
    #${ROOT_ID} .oxalis-section-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    #${ROOT_ID} button { padding: 8px 16px; border: 0; border-radius: 8px; background: var(--background-mod-strong, #45464e); color: var(--text-strong, #fbfbfb); font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
    #${ROOT_ID} button.oxalis-primary { background: #5865f2; color: #fff; }
    #${ROOT_ID} button[hidden] { display: none; }
    #${ROOT_ID} button:disabled { opacity: .5; cursor: default; }
    #${ROOT_ID} button:hover { filter: brightness(1.15); }
    @media (prefers-reduced-motion: reduce) { #${ROOT_ID} input[type="checkbox"], #${ROOT_ID} input[type="checkbox"]::before { transition: none; } }
  `;
  document.head.append(style);
}

function addRow(parent: HTMLElement, id: string, [label, help]: OptionText, control: HTMLElement): void {
  const row = make(control instanceof HTMLInputElement ? "label" : "div");
  row.className = "oxalis-row";
  const text = make("div");
  const name = make("div", label);
  name.className = "oxalis-name";
  name.id = `oxalis-${id}-name`;
  const description = make("div", help);
  description.className = "oxalis-help";
  description.id = `oxalis-${id}-help`;
  text.append(name, description);
  control.setAttribute("aria-labelledby", name.id);
  control.setAttribute("aria-describedby", description.id);
  row.append(text, control);
  parent.append(row);
}

type Enabled = Record<string, boolean>;

let initial: { general: Config["general"]; plugins: Enabled } | null = null;
let queue = Promise.resolve();
let appVersion = "";

const LIVE: readonly (keyof Config["general"])[] = ["always_on_top", "blur_inactive", "night_filter", "title_clock"];

export function needsRestart(started: Config["general"], saved: Config["general"]): boolean {
  return (Object.keys(saved) as (keyof Config["general"])[]).some((key) => !LIVE.includes(key) && started[key] !== saved[key]);
}

function notice(content: string): HTMLElement {
  const element = make("p", content);
  element.className = "oxalis-notice";
  return element;
}

export function engineVersion(userAgent: string): string {
  const version = /\bEdg\/(\d+)/.exec(userAgent)?.[1] ?? /\bChrome\/(\d+)/.exec(userAgent)?.[1];
  return version ? `WebView2 ${version}` : "WebView2";
}

function box(className: string, ...children: (Node | string)[]): HTMLElement {
  const element = make("div");
  element.className = className;
  element.append(...children);
  return element;
}

export function profileUrl(discord: string | null): string | null {
  return discord && /^\d{17,20}$/.test(discord) ? `https://discord.com/users/${discord}` : null;
}

function avatar({ name, discord }: Author): HTMLElement {
  const element = box("oxalis-avatar", (Array.from(name.trim())[0] ?? "?").toUpperCase());
  const seed = Array.from(discord ?? name).reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 360, 7);
  element.style.background = `hsl(${seed} 55% 45%)`;
  if (discord && profileUrl(discord)) {
    void currentPhoto(discord).then((photo) => {
      if (!photo) return;
      const image = make("img");
      image.alt = "";
      image.addEventListener("load", () => element.replaceChildren(image), { once: true });
      image.src = photo;
    });
  }
  element.setAttribute("aria-hidden", "true");
  return element;
}

function profileLink(author: Author, className: string, hint: string): HTMLElement {
  const url = profileUrl(author.discord);
  const element = make(url ? "a" : "div");
  element.className = className;
  if (url && element instanceof HTMLAnchorElement) {
    element.href = url;
    element.target = "_blank";
    element.rel = "noreferrer";
    element.setAttribute("aria-label", `${author.name} : ${hint}`);
  }
  return element;
}

function heading(title: string): HTMLElement {
  return make("h3", title);
}

function pluginCard(plugin: PluginView, text: Strings, input: HTMLInputElement): HTMLElement {
  const key = PLUGIN_TEXTS[plugin.id];
  const [label, help] = key ? text[key] : [plugin.name, plugin.description];
  const card = make("article");
  card.className = "oxalis-card";

  const name = box("oxalis-name", label);
  name.id = `oxalis-${plugin.id}-name`;
  const title = box("oxalis-card-title", name);
  if (plugin.version) title.append(box("oxalis-help", `v${plugin.version}`));
  const head = box("oxalis-card-head", box("oxalis-symbol", icon(PAGES.find(({ id }) => id === "plugins")!.icon)), title);
  if (!plugin.broken) head.append(input);
  card.append(head);

  if (help) {
    const description = box("oxalis-help", help);
    description.id = `oxalis-${plugin.id}-help`;
    input.setAttribute("aria-describedby", description.id);
    card.append(description);
  }
  input.setAttribute("aria-labelledby", name.id);

  if (plugin.state === "failed") {
    reportPlugin(plugin.id, `plugin « ${plugin.id} » en échec : ${plugin.error}`);
    card.append(box("oxalis-help oxalis-problem", plugin.broken ? text.pluginInvalid : text.pluginFailed));
    if (plugin.personal && plugin.error) card.append(box("oxalis-help", plugin.error));
  }

  const access = ACCESS.filter(([permission]) => plugin.permissions.includes(permission));
  if (access.length > 0) card.append(box("oxalis-tags", ...access.map(([, tag]) => box("oxalis-tag", text[tag]))));

  if (plugin.authors.length > 0) {
    card.append(box("oxalis-authors", text.createdBy, ...plugin.authors.map((author) => {
      const link = profileLink(author, "oxalis-author", text.discordProfile);
      link.append(avatar(author), box("oxalis-author-name", author.name));
      return link;
    })));
  }
  return card;
}

function renderAbout(panel: HTMLElement, text: Strings): void {
  const hero = box("oxalis-hero", icon(PAGES.find(({ id }) => id === "about")!.icon),
    box("", box("oxalis-hero-name", "Oxalis"), box("oxalis-hero-version", `${text.version[0]} ${appVersion}`)));

  const people = make("section");
  people.append(heading(text.createdBy), box("oxalis-cards", ...CREATORS.map((author) => {
    const card = profileLink(author, "oxalis-card", text.discordProfile);
    card.append(avatar(author), box("oxalis-card-title", box("oxalis-name", author.name), box("oxalis-help", text.discordProfile)));
    return card;
  })));
  panel.append(hero, people);

  const section = make("section");
  const update = make("button");
  update.type = "button";
  addRow(section, "update", text.update, update);
  const updateHelp = section.querySelector<HTMLElement>("#oxalis-update-help")!;
  updateHelp.setAttribute("role", "status");
  const showUpdate = (): void => {
    const current = updateState();
    const { message, action, button } = updateText(current, text);
    updateHelp.textContent = message || text.update[1];
    update.textContent = button;
    update.hidden = button === "";
    update.disabled = action === null;
    update.classList.toggle("oxalis-primary", "version" in current);
  };
  update.addEventListener("click", () => void (updateText(updateState(), text).action === "install" ? installUpdate() : checkUpdate()));
  const stop = onUpdateState(() => (panel.isConnected ? showUpdate() : stop()));
  showUpdate();

  const report = make("button", text.reportOpen);
  report.type = "button";
  addRow(section, "report", text.report, report);
  const reportHelp = section.querySelector<HTMLElement>("#oxalis-report-help")!;
  reportHelp.setAttribute("role", "status");
  report.addEventListener("click", () => {
    openReport().then(() => { reportHelp.textContent = text.report[1]; }, (error: unknown) => {
      warn("rapport impossible à préparer", error);
      reportHelp.textContent = text.reportError;
    });
  });

  for (const [id, label, value] of [
    ["engine", text.engine, engineVersion(navigator.userAgent)],
    ["license", text.license, "PolyForm Noncommercial 1.0.0"],
  ] as const) {
    const control = make("div", value);
    control.className = "oxalis-value";
    addRow(section, id, label, control);
  }
  panel.append(section, notice(text.modifiedClient));
}

async function render(root: HTMLElement, id: PageId): Promise<void> {
  const { language, text } = currentStrings();
  const { title, subtitle: intro } = PAGES.find((candidate) => candidate.id === id)!;
  root.lang = language;

  const panel = make("div");
  panel.className = "oxalis-panel";
  const subtitle = make("p", text[intro]);
  subtitle.className = "oxalis-subtitle";
  panel.append(make("h2", text[title]), subtitle);
  root.append(panel);

  if (id === "about") return renderAbout(panel, text);

  const call = invoke();
  let config: Config;
  let plugins: PluginView[];
  try {
    if (!call) throw new Error("commandes Tauri absentes");
    await queue;
    [config, plugins] = await Promise.all([call("get_config"), call("get_plugins")]) as [Config, PluginView[]];
  } catch (error) {
    fail("réglages impossibles à charger", error);
    const message = make("p", text.loadError);
    message.setAttribute("role", "alert");
    panel.append(message);
    return;
  }
  const enabled: Enabled = Object.fromEntries(plugins.map((plugin) => [plugin.id, plugin.enabled]));
  const started = initial ??= { general: { ...config.general }, plugins: { ...enabled } };

  const status = make("p");
  status.className = "oxalis-status";
  status.setAttribute("role", "status");
  const restartButton = (): HTMLButtonElement => {
    const button = make("button", text.restartNow);
    button.type = "button";
    button.className = "oxalis-primary";
    button.addEventListener("click", () => {
      button.disabled = true;
      queue = queue.then(() => call("restart_app")).then(() => {}, (error: unknown) => {
        fail("redémarrage impossible", error);
        button.disabled = false;
      });
    });
    return button;
  };
  const showSaved = (): void => {
    status.className = "oxalis-status";
    const changed = plugins.some((plugin) => started.plugins[plugin.id] !== enabled[plugin.id]);
    if (changed || needsRestart(started.general, config.general)) status.replaceChildren(text.restart, restartButton());
    else status.textContent = "";
  };

  const save = (change: Partial<Config["general"]>, undo: () => void, plugin?: { id: string; enabled: boolean }): void => {
    queue = queue.then(async () => {
      const next = { ...config, general: { ...config.general, ...change }, plugins: { ...config.plugins } };
      if (plugin) next.plugins[plugin.id] = { settings: {}, ...next.plugins[plugin.id], enabled: plugin.enabled };
      try {
        await call("save_config", { config: next });
        config = next;
        if (plugin) enabled[plugin.id] = plugin.enabled;
        applyExtras(config.general);
        showSaved();
      } catch (error) {
        fail("réglage non enregistré", error);
        undo();
        status.className = "oxalis-status error";
        status.textContent = text.saveError;
      }
    });
  };

  if (id === "plugins") {
    if (started.general.safe_mode) panel.append(notice(text.pluginsSafeMode));
    const cards = (personal: boolean): HTMLElement[] => plugins
      .filter((plugin) => plugin.personal === personal && plugin.id !== INTERNAL_PLUGIN)
      .map((plugin) => {
        const input = make("input");
        input.type = "checkbox";
        input.checked = plugin.enabled;
        input.disabled = plugin.required;
        input.addEventListener("change", () => {
          save({}, () => { input.checked = enabled[plugin.id] ?? false; }, { id: plugin.id, enabled: input.checked });
        });
        return pluginCard(plugin, text, input);
      });
    const builtIn = make("section");
    builtIn.append(heading(text.builtInPlugins), box("oxalis-cards", ...cards(false)));

    const personal = make("section");
    const open = make("button", text.openFolder);
    open.type = "button";
    const problem = box("oxalis-help oxalis-problem");
    problem.setAttribute("role", "alert");
    open.addEventListener("click", () => {
      problem.textContent = "";
      call("open_plugins_folder").then(() => {
        if (actions.childElementCount === 1) actions.append(restartButton());
      }).catch((error: unknown) => {
        fail("dossier des plugins impossible à ouvrir", error);
        problem.textContent = text.openFolderError;
      });
    });
    const own = cards(true);
    const actions = box("oxalis-tags", open);
    personal.append(box("oxalis-section-head", heading(text.personalPlugins), actions), box("oxalis-help", text.personalHelp), problem);
    personal.append(own.length > 0 ? box("oxalis-cards", ...own) : box("oxalis-help", text.personalEmpty));
    personal.append(notice(text.accessWarning));
    panel.append(builtIn, personal);
  }

  for (const { title, options } of id === "settings" ? SECTIONS : []) {
    const section = make("section");
    section.append(make("h3", text[title]));
    if (title === "advanced") {
      const select = make("select");
      for (const { url, label } of clientChoices(config.general.client_url, text)) select.add(new Option(label, url));
      select.value = config.general.client_url;
      select.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && isListOpen(select)) event.stopPropagation();
      });
      select.addEventListener("change", () => save({ client_url: select.value }, () => { select.value = config.general.client_url; }));
      addRow(section, "client", text.client, select);
    }
    for (const key of options) {
      const input = make("input");
      input.type = "checkbox";
      input.checked = config.general[key];
      input.addEventListener("change", () => save({ [key]: input.checked }, () => { input.checked = config.general[key]; }));
      addRow(section, key, text[key], input);
    }
    panel.append(section);
  }
  panel.append(status);
  showSaved();
}

interface OpenPage {
  id: PageId;
  layout: HTMLElement;
  root: HTMLElement;
  crumb: HTMLElement | null;
  dimmed: { item: HTMLElement; token: string }[];
}

let page: OpenPage | null = null;
let openRequest = 0;

function entryOf(id: PageId): HTMLElement | null {
  return document.querySelector(`#${GROUP_ID} [${PAGE_ATTR}="${id}"]`);
}

function activeToken(item: Element): string | undefined {
  return Array.from(item.classList).find((token) => token.startsWith("active_"));
}

function closePage(): void {
  if (!page) return;
  const { id, layout, root, crumb, dimmed } = page;
  page = null;
  layout.removeAttribute(OPEN_ATTR);
  root.remove();
  crumb?.remove();
  for (const { item, token } of dimmed) item.classList.add(token);
  entryOf(id)?.removeAttribute("aria-current");
}

function openPage(id: PageId): void {
  if (page?.id === id) return;
  closePage();
  const entry = entryOf(id);
  const sidebar = entry?.closest<HTMLElement>("aside");
  const layout = sidebar?.parentElement;
  const body = layout?.querySelector<HTMLElement>('[class*="contentBody_"]');
  if (!entry || !sidebar || !layout || !body) {
    warn("contenu des réglages Discord introuvable : page Oxalis non affichée.");
    return;
  }

  const root = make("div");
  root.id = ROOT_ID;
  body.append(root);

  const originalCrumb = layout.querySelector<HTMLElement>('[class*="breadcrumbsNav_"]');
  const crumb = originalCrumb?.cloneNode(true) as HTMLElement | undefined;
  if (originalCrumb && crumb) {
    crumb.id = CRUMB_ID;
    crumb.querySelectorAll("li").forEach((item, index) => { if (index > 0) item.remove(); });
    const text = crumb.querySelector('[class*="breadcrumbText_"]');
    if (text) text.textContent = entry.textContent;
    originalCrumb.after(crumb);
  }

  const dimmed: OpenPage["dimmed"] = [];
  for (const item of Array.from(sidebar.querySelectorAll<HTMLElement>("[data-list-item-id]"))) {
    const token = activeToken(item);
    if (!token) continue;
    item.classList.remove(token);
    dimmed.push({ item, token });
  }

  layout.setAttribute(OPEN_ATTR, "");
  entry.setAttribute("aria-current", "page");
  page = { id, layout, root, crumb: crumb ?? null, dimmed };
  void render(root, id);
}

function icon(shape: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of [["width", "20"], ["height", "20"], ["viewBox", "0 0 24 24"], ["fill", "currentColor"], ["aria-hidden", "true"]] as const) {
    svg.setAttribute(name, value);
  }
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", shape);
  svg.append(path);
  return svg;
}

function createEntry(model: { row: Element; item: HTMLElement }, id: PageId, shape: string, title: string): HTMLElement {
  const row = model.row.cloneNode(false) as HTMLElement;
  row.removeAttribute("data-settings-sidebar-item");
  const entry = model.item.cloneNode(false) as HTMLElement;
  for (const name of ["data-list-item-id", "aria-expanded", "aria-current"]) entry.removeAttribute(name);
  entry.setAttribute(PAGE_ATTR, id);
  entry.tabIndex = 0;

  const content = (model.item.firstElementChild?.cloneNode(false) ?? make("div")) as HTMLElement;
  const label = (model.item.querySelector("[data-text-variant]")?.cloneNode(false) ?? make("div")) as HTMLElement;
  label.textContent = title;
  const symbol = icon(shape);
  const symbolClass = model.item.querySelector("svg")?.getAttribute("class");
  if (symbolClass) symbol.setAttribute("class", symbolClass);
  content.append(symbol, label);
  entry.append(content);
  row.append(entry);

  entry.addEventListener("click", () => openPage(id));
  entry.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    openPage(id);
  });
  return row;
}

function createGroup(list: HTMLElement): HTMLElement | null {
  const category = list.parentElement;
  const model = Array.from(list.children)
    .map((row) => ({ row, item: row.querySelector<HTMLElement>(":scope > [data-list-item-id]") }))
    .find((candidate): candidate is { row: Element; item: HTMLElement } => candidate.item !== null && !activeToken(candidate.item));
  if (!category || !model) return null;

  const { language, text } = currentStrings();
  const group = category.cloneNode(false) as HTMLElement;
  group.id = GROUP_ID;
  group.lang = language;
  const header = category.parentElement?.querySelector('[class*="sectionLabel_"]')?.cloneNode(true) as HTMLElement | undefined;
  const title = header?.querySelector("h3");
  if (header && title) {
    title.textContent = "Oxalis";
    title.removeAttribute("id");
    group.append(header);
  }
  const entries = list.cloneNode(false) as HTMLElement;
  for (const element of [group, entries]) element.removeAttribute("aria-labelledby");
  entries.setAttribute("aria-label", "Oxalis");
  entries.append(...PAGES.map((item) => createEntry(model, item.id, item.icon, text[item.title])));
  group.append(entries);
  return group;
}

export function matchesSearch(query: string, title: string): boolean {
  const wanted = query.trim().toLowerCase();
  return ["oxalis", title.toLowerCase()].some((name) => name.includes(wanted));
}

function sync(): void {
  if (page && !page.root.isConnected) page = null;
  let group = document.getElementById(GROUP_ID);
  if (group && group.lang !== currentStrings().language) {
    group.remove();
    group = null;
  }
  const panel = document.querySelector(APP_PANELS.map((id) => `[data-settings-sidebar-item="${id}"]`).join(","));
  const list = panel?.parentElement;
  if (!group) {
    if (!list) return;
    style();
    group = createGroup(list);
    if (!group) return;
    list.parentElement?.after(group);
    if (page) entryOf(page.id)?.setAttribute("aria-current", "page");
  }
  const category = list?.parentElement;
  if (category && category.nextElementSibling !== group) category.after(group);

  const sidebar = group.closest("aside");
  if (page && sidebar && Array.from(sidebar.querySelectorAll("[data-list-item-id]")).some(activeToken)) closePage();

  const query = sidebar?.querySelector("input")?.value ?? "";
  let any = false;
  for (const entry of Array.from(group.querySelectorAll<HTMLElement>(`[${PAGE_ATTR}]`))) {
    const visible = matchesSearch(query, entry.textContent ?? "");
    any ||= visible;
    if (entry.parentElement) entry.parentElement.style.display = visible ? "" : "none";
  }
  group.style.display = any ? "" : "none";

  if (openRequest) {
    if (Date.now() < openRequest) openPage("settings");
    openRequest = 0;
  }
}

type Shortcut = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "repeat" | "isComposing" | "defaultPrevented"
>;

export function isSettingsShortcut(event: Shortcut): boolean {
  return event.key === "," && event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey
    && !event.repeat && !event.isComposing && !event.defaultPrevented;
}

function isEditable(element: Element | null): boolean {
  return element instanceof HTMLElement
    && (element.isContentEditable || element.matches('input:not([type="checkbox"]), textarea, select'));
}

function onShortcut(event: KeyboardEvent): void {
  if (!isSettingsShortcut(event)) return;
  if (document.getElementById(GROUP_ID)) {
    if (isEditable(document.activeElement)) return;
    event.preventDefault();
    openPage("settings");
    return;
  }
  if (document.querySelector(`[aria-modal="true"], #${SCREENSHARE_ID}`)) return;
  const button = Array.from(document.querySelectorAll<HTMLElement>('[class^="panels_"] button, [class*=" panels_"] button')).at(-1);
  if (!button || button.getAttribute("role") === "switch") return;
  event.preventDefault();
  openRequest = Date.now() + OPEN_TIMEOUT_MS;
  button.click();
}

export function installSettings(version: string): void {
  const global = window as unknown as Record<symbol, unknown>;
  if (global[OBSERVER]) return;
  Object.defineProperty(global, OBSERVER, { value: true });
  appVersion = version;

  let scheduled = false;
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      sync();
    });
  };
  new MutationObserver(schedule).observe(document, { childList: true, subtree: true });

  window.addEventListener("click", (event) => {
    if (page && event.target instanceof Element && event.target.closest("aside [data-list-item-id]")) closePage();
  }, true);
  window.addEventListener("keydown", onShortcut, true);
}

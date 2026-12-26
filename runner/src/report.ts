// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings, PLUGIN_TEXTS } from "./i18n.ts";
import { fail, invokeOxalis, onProblem, reason, warn } from "./log.ts";
import { setNotice } from "./notices.ts";

const NOTICE = "problem";
const DIALOG_ID = "oxalis-report";
const FIRST_ASK_MS = 8_000;
const MAX_URL = 6_000;

interface Report {
  text: string;
  issues: string | null;
}

export function errorSource(trace: string): { file: string; plugin: string | null } | null {
  const match = /oxalis-plugins\/([\w-]+)\/script\.js(?::\d+)?|oxalis-runner\.js(?::\d+)?/.exec(trace);
  return match ? { file: match[0], plugin: match[1] ?? null } : null;
}

export function origin(error: unknown, place = ""): string {
  const stack = error instanceof Error ? error.stack ?? "" : "";
  return stack.split("\n").find((line) => /^\s*at /.test(line)) ?? place;
}

export function reportPlugin(plugin: string, message: string, error?: unknown): void {
  (Object.hasOwn(PLUGIN_TEXTS, plugin) ? fail : warn)(message, error);
}

function onUncaught(trace: string, error: unknown): void {
  const source = errorSource(trace);
  if (!source) return;
  const message = `exception (${source.file})`;
  if (source.plugin) reportPlugin(source.plugin, message, error);
  else fail(message, error);
}

export function issueUrl(issues: string, text: string, max = MAX_URL): string {
  const lines = text.split("\n");
  const journal = lines.indexOf("Journal :") + 1;
  const head = lines.slice(0, journal);
  const tail = lines.slice(journal);
  for (;;) {
    const body = `\n\n\`\`\`\n${[...head, ...tail].join("\n")}\n\`\`\``;
    const url = `${issues}?${new URLSearchParams({ body })}`;
    if (url.length <= max || tail.length === 0) return url;
    tail.shift();
  }
}

async function loadReport(): Promise<Report> {
  const report = (await invokeOxalis("get_report")) as Report;
  const data = (navigator as { userAgentData?: { getHighEntropyValues(hints: string[]): Promise<{ platformVersion?: string }> } }).userAgentData;
  const version = await data?.getHighEntropyValues(["platformVersion"]).then((values) => values.platformVersion, () => undefined);
  const system = version ? `Windows ${Number.parseInt(version, 10) >= 13 ? "11" : "10"} (${version})` : "Windows";
  const [first = "", ...rest] = report.text.split("\n");
  return { ...report, text: [first, system, `Langue : ${document.documentElement.lang}`, ...rest].join("\n") };
}

const CSS = `
:host { all: initial; }
dialog {
  box-sizing: border-box; width: min(640px, calc(100vw - 48px)); max-height: calc(100vh - 96px); padding: 24px;
  border: 1px solid var(--border-subtle, #3a3a41); border-radius: 12px;
  background: var(--background-surface-high, #28282d); color: var(--text-default, #efeff0);
  font: 400 14px/1.4 var(--font-primary, system-ui, sans-serif); box-shadow: 0 12px 24px rgba(0, 0, 0, .35);
}
dialog:focus { outline: none; }
dialog[open] { display: flex; flex-direction: column; gap: 12px; }
dialog::backdrop { background: rgba(0, 0, 0, .7); }
h2 { margin: 0; color: var(--text-strong, #fbfbfb); font-size: 20px; font-weight: 600; }
p { margin: 0; color: var(--text-subtle, #aaaab1); }
pre {
  flex: 1 1 auto; min-height: 120px; margin: 0; padding: 12px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  border-radius: 8px; background: var(--background-base-lowest, #121214); font: 12px/1.5 Consolas, monospace; scrollbar-width: thin; scrollbar-color: var(--scrollbar-auto-thumb, #6d6d75) transparent;
}
.buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
button { padding: 8px 16px; border: 0; border-radius: 8px; background: var(--background-mod-strong, #45464e); color: var(--text-strong, #fbfbfb); font: inherit; font-weight: 500; cursor: pointer; }
button.primary { background: #5865f2; color: #fff; }
button:hover { filter: brightness(1.15); }
button:focus-visible, pre:focus-visible { outline: 2px solid var(--text-link, #00b0f4); outline-offset: 2px; }
`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

export async function openReport(): Promise<void> {
  setNotice(NOTICE, null);
  const { language, text } = currentStrings();
  const report = await loadReport();
  document.getElementById(DIALOG_ID)?.remove();

  const host = make("div");
  host.id = DIALOG_ID;
  host.lang = language;
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];

  const dialog = make("dialog");
  const title = make("h2", text.report[0]);
  title.id = "title";
  dialog.setAttribute("aria-labelledby", "title");
  const content = make("pre", report.text);
  content.tabIndex = 0;
  const status = make("p", report.issues ? text.reportGithubHelp : "");
  status.setAttribute("role", "status");

  const close = (): void => {
    window.removeEventListener("keydown", onKey, true);
    host.remove();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  };
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const element = make("button", label);
    element.type = "button";
    element.addEventListener("click", run);
    return element;
  };
  const buttons = make("div");
  buttons.className = "buttons";
  buttons.append(button(text.close, close), button(text.reportCopy, () => {
    navigator.clipboard.writeText(report.text).then(
      () => { status.textContent = text.reportCopied; },
      (error: unknown) => {
        warn("rapport impossible à copier", error);
        status.textContent = text.copyError;
      },
    );
  }));
  const { issues } = report;
  if (issues) buttons.append(button(text.reportGithub, () => void window.open(issueUrl(issues, report.text), "_blank", "noopener")));
  buttons.lastElementChild?.classList.add("primary");

  dialog.append(title, make("p", text.reportIntro), content, status, buttons);
  root.append(dialog);
  document.documentElement.append(host);
  window.addEventListener("keydown", onKey, true);
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus();
  content.scrollTop = content.scrollHeight;
}

async function ask(): Promise<void> {
  if ((await invokeOxalis("take_problem")) !== true) return;
  const { text } = currentStrings();
  setNotice(NOTICE, {
    title: text.reportNotice,
    help: text.reportNoticeHelp,
    buttons: [
      { label: text.reportDecline, run: () => setNotice(NOTICE, null) },
      {
        label: text.reportOpen,
        run: () => void openReport().catch((error: unknown) => {
          warn("rapport impossible à préparer", error);
          setNotice(NOTICE, { title: text.reportError, help: "", buttons: [{ label: text.close, run: () => setNotice(NOTICE, null) }] });
        }),
      },
    ],
  });
}

export function startReports(): void {
  window.addEventListener("error", (event) => onUncaught(origin(event.error, `${event.filename}:${event.lineno}`), event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => {
    const error: unknown = event.reason;
    if (error instanceof Error && error.name !== "NotAllowedError") onUncaught(origin(error), error);
  });
  let ready = false;
  const askQuietly = (): void => {
    if (ready) ask().catch((error: unknown) => console.warn(`[Oxalis] rapport non proposé : ${reason(error)}`));
  };
  onProblem(askQuietly);
  setTimeout(() => {
    ready = true;
    askQuietly();
  }, FIRST_ASK_MS);
}

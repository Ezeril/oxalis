// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings } from "./i18n.ts";

const HOST_ID = "oxalis-notices";

const CSS = `
:host { all: initial; }
.stack { position: fixed; right: 24px; bottom: 24px; display: flex; flex-direction: column; gap: 12px; width: min(340px, calc(100vw - 48px)); }
.notice {
  box-sizing: border-box; padding: 16px;
  background: var(--background-surface-higher, #28282d); color: var(--text-default, #efeff0);
  border: 1px solid var(--border-subtle, #3a3a41); border-radius: 12px; box-shadow: 0 12px 24px rgba(0, 0, 0, 0.35);
  font: 400 14px/1.4 var(--font-primary, system-ui, sans-serif);
}
.title { color: var(--text-strong, #fbfbfb); font-weight: 600; }
.help { margin-top: 4px; color: var(--text-subtle, #aaaab1); }
.buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 12px; }
button { padding: 8px 14px; border: 0; border-radius: 8px; background: var(--background-mod-strong, #45464e); color: var(--text-strong, #fbfbfb); font: inherit; font-weight: 500; cursor: pointer; }
button.primary { background: #5865f2; color: #fff; }
button:hover { filter: brightness(1.15); }
button:focus-visible { outline: 2px solid var(--text-link, #00b0f4); outline-offset: 2px; }
`;

export interface Notice {
  title: string;
  help: string;
  buttons: readonly { label: string; run: () => void }[];
}

let stack: { host: HTMLElement; list: HTMLElement } | null = null;
const shown = new Map<string, HTMLElement>();

function element(tag: "div" | "button", className: string, content = ""): HTMLElement {
  const created = document.createElement(tag);
  created.className = className;
  created.textContent = content;
  return created;
}

function createStack(): { host: HTMLElement; list: HTMLElement } {
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483645;";
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
  const list = element("div", "stack");
  root.append(list);
  document.documentElement.append(host);
  return { host, list };
}

export function setNotice(id: string, notice: Notice | null): void {
  if (!notice) {
    shown.get(id)?.remove();
    shown.delete(id);
    if (shown.size === 0) {
      stack?.host.remove();
      stack = null;
    }
    return;
  }
  stack ??= createStack();
  stack.host.lang = currentStrings().language;
  let box = shown.get(id);
  if (!box) {
    box = element("div", "notice");
    box.setAttribute("role", "status");
    shown.set(id, box);
    stack.list.append(box);
  }
  box.replaceChildren(element("div", "title", notice.title), element("div", "help", notice.help));
  if (notice.buttons.length === 0) return;
  const buttons = element("div", "buttons");
  buttons.append(...notice.buttons.map(({ label, run }, index) => {
    const button = element("button", index === notice.buttons.length - 1 ? "primary" : "", label);
    button.addEventListener("click", run);
    return button;
  }));
  box.append(buttons);
}

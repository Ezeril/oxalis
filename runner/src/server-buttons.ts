// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { onPageChange } from "./page.ts";

export interface ServerButton {
  label: string;
  icon: string;
  onClick: () => unknown;
}

const LIST = '[data-list-id="guildsnav"] [class*="scroller_"]';
const HOME = '[data-list-item-id="guildsnav___home"]';
const CLASS = "oxalis-server-button";
const SVG_NS = "http://www.w3.org/2000/svg";

const CSS = `
.${CLASS} { flex: none; display: flex; justify-content: center; width: var(--custom-guild-list-width, 72px); }
.${CLASS} button {
  display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 12px;
  background: var(--background-mod-subtle, #2b2d31); color: var(--text-default, #dbdee1); cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}
.${CLASS} button:hover { background: var(--brand-500, #5865f2); color: #fff; }
.${CLASS} button:focus-visible { outline: 2px solid var(--text-link, #00b0f4); outline-offset: 2px; }
.${CLASS} button:disabled { opacity: 0.5; cursor: default; }
.${CLASS}-label {
  position: fixed; z-index: 2147483644; transform: translateY(-50%); padding: 8px 12px; border-radius: 8px;
  background: var(--background-surface-highest, #111214); color: var(--text-default, #f2f3f5);
  box-shadow: 0 4px 12px rgb(0 0 0 / 30%); font: 500 14px/1.2 var(--font-primary, system-ui, sans-serif); pointer-events: none;
}
`;

const items: HTMLElement[] = [];
let stop: (() => void) | null = null;

function place(): void {
  const list = document.querySelector(LIST);
  if (!list) return;
  const home = list.querySelector(HOME);
  let before = Array.from(list.children).find((child) => home !== null && child.contains(home));
  for (const item of items) {
    if (item.parentElement !== list) {
      if (before) before.after(item);
      else list.prepend(item);
    }
    before = item;
  }
}

function addStyle(): void {
  if (document.getElementById(CLASS)) return;
  const style = document.createElement("style");
  style.id = CLASS;
  style.textContent = CSS;
  document.documentElement.append(style);
}

function createItem({ label, icon, onClick }: ServerButton, problem: (error: unknown) => void): { item: HTMLElement; hide: () => void } {
  const item = document.createElement("div");
  item.className = CLASS;
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", label);
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [name, value] of [["viewBox", "0 0 24 24"], ["width", "20"], ["height", "20"], ["aria-hidden", "true"]] as const) {
    svg.setAttribute(name, value);
  }
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", icon);
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  button.append(svg);
  item.append(button);

  let bubble: HTMLElement | null = null;
  const hide = (): void => { bubble?.remove(); bubble = null; };
  const show = (): void => {
    hide();
    const { right, top, height } = button.getBoundingClientRect();
    bubble = document.createElement("div");
    bubble.className = `${CLASS}-label`;
    bubble.textContent = label;
    bubble.style.left = `${right + 12}px`;
    bubble.style.top = `${top + height / 2}px`;
    document.documentElement.append(bubble);
  };
  button.addEventListener("mouseenter", show);
  button.addEventListener("mouseleave", hide);
  button.addEventListener("click", async () => {
    hide();
    button.disabled = true;
    try {
      await onClick();
    } catch (error) {
      problem(error);
    }
    button.disabled = false;
  });
  return { item, hide };
}

export function addServerButton(options: ServerButton, problem: (error: unknown) => void): () => void {
  if (typeof options?.label !== "string" || typeof options.icon !== "string" || typeof options.onClick !== "function") {
    throw new Error("addServerButton demande label, icon et onClick");
  }
  addStyle();
  const { item, hide } = createItem(options, problem);
  items.push(item);
  stop ??= onPageChange((has) => {
    if (items.some((other) => !other.isConnected) || has(LIST)) place();
  });
  place();
  return () => {
    const index = items.indexOf(item);
    if (index < 0) return;
    items.splice(index, 1);
    hide();
    item.remove();
    if (items.length === 0) {
      stop?.();
      stop = null;
    }
  };
}

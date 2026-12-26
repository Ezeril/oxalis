// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings } from "./i18n.ts";
import { TAG, fail, warn } from "./log.ts";
import { windowControls } from "./window-controls.ts";

export const BAR_HEIGHT = 32;
const BUTTON_WIDTH = 46;
const NAV_BUTTON_WIDTH = 32;
const SEPARATOR_SPACE = 17;
export const LEFT_RESERVED = 4 + NAV_BUTTON_WIDTH * 2 + 4 + 8;
export const CLOCK_WIDTH = 72;
export const RIGHT_RESERVED = SEPARATOR_SPACE + BUTTON_WIDTH * 3;

const DRAG_THRESHOLD = 4;

const HOST_ID = "oxalis-window-controls";
const SVG_NS = "http://www.w3.org/2000/svg";

const BAR_SELECTOR = '[class^="base_"] > [class^="bar_"], [class*=" base_"] > [class^="bar_"]';
const TRAILING_SELECTOR = ':scope > [class^="trailing_"], :scope > [class*=" trailing_"]';
const INTERACTIVE =
  'button, a, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [contenteditable="true"]';

const CONTROLS_CSS = `
:host { all: initial; }
.zone {
  position: fixed; top: 0; height: ${BAR_HEIGHT}px;
  display: flex; align-items: center;
  pointer-events: none;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.left { left: 4px; gap: 4px; }
.right { right: 0; align-items: stretch; }
button {
  all: unset;
  pointer-events: auto; position: relative;
  display: grid; place-items: center;
  height: ${BAR_HEIGHT}px; width: ${BUTTON_WIDTH}px;
  color: var(--interactive-normal, var(--text-muted, #b5bac1));
}
.left button { width: ${NAV_BUTTON_WIDTH}px; height: 28px; border-radius: 6px; }
.clock {
  width: ${CLOCK_WIDTH - 8}px; margin-left: 4px;
  font: 500 13px/1 var(--font-primary, system-ui, sans-serif);
  font-variant-numeric: tabular-nums; white-space: nowrap;
  color: var(--interactive-normal, var(--text-muted, #b5bac1));
}
.clock[hidden] { display: none; }
button:hover { background: var(--background-modifier-hover, rgba(255, 255, 255, 0.08)); color: var(--interactive-hover, #dbdee1); }
button.close:hover { background: #d83c3e; color: #fff; }
button:disabled { opacity: 0.35; background: transparent; }
button:focus-visible { outline: 2px solid #3fa34d; outline-offset: -2px; }
button::after {
  content: attr(aria-label);
  position: absolute; top: calc(100% + 6px); left: 50%; transform: translateX(-50%);
  padding: 8px 12px; border-radius: 8px;
  border: 1px solid var(--border-subtle, #3a3a41);
  background: var(--background-surface-higher, #28282d); color: var(--text-default, #efeff0);
  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.3);
  font: 500 14px/16px var(--font-primary, system-ui, sans-serif); white-space: nowrap;
  opacity: 0; visibility: hidden; pointer-events: none;
}
button:hover::after { opacity: 1; visibility: visible; transition: opacity 0.1s 0.4s, visibility 0s 0.4s; }
button:active::after { visibility: hidden; transition: none; }
.left button::after { left: 0; transform: none; }
.right button::after { left: auto; right: 4px; transform: none; }
.sep {
  align-self: center;
  width: 1px; height: 18px; margin: 0 8px;
  background: var(--border-subtle, rgba(255, 255, 255, 0.12));
}
.window svg { width: 10px; height: 10px; }
.window path { stroke-width: 1.2; }
.nav svg { width: 20px; height: 20px; }
.nav path { stroke-width: 2; }
path { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
`;

interface NavigationLike extends EventTarget {
  canGoBack: boolean;
  canGoForward: boolean;
}

function icon(viewBox: string, d: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

type Label = "back" | "forward" | "minimize" | "maximize" | "close";

function labelButtons(buttons: readonly HTMLElement[]): void {
  const { text } = currentStrings();
  for (const b of buttons) {
    b.setAttribute("aria-label", text[b.dataset.label as Label]);
  }
}

export function followLanguage(buttons: readonly HTMLElement[]): void {
  labelButtons(buttons);
  new MutationObserver(() => {
    labelButtons(buttons);
    updateClock();
  }).observe(document.documentElement, { attributeFilter: ["lang"] });
}

function button(
  label: Label,
  svg: SVGSVGElement,
  onClick: () => void,
  className: string,
): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.label = label;
  b.className = className;
  b.append(svg);
  b.addEventListener("click", onClick);
  return b;
}

const navButton = (label: Label, d: string, onClick: () => void): HTMLButtonElement =>
  button(label, icon("0 0 24 24", d), onClick, "nav");
const windowButton = (label: Label, d: string, onClick: () => void, extra = ""): HTMLButtonElement =>
  button(label, icon("0 0 12 12", d), onClick, `window ${extra}`.trim());

function zone(side: "left" | "right", ...children: HTMLElement[]): HTMLDivElement {
  const div = document.createElement("div");
  div.className = `zone ${side}`;
  div.append(...children);
  return div;
}

function findBar(): HTMLElement | null {
  return document.querySelector<HTMLElement>(BAR_SELECTOR);
}

function setImportant(el: HTMLElement, property: string, value: string): boolean {
  if (el.style.getPropertyValue(property) === value && el.style.getPropertyPriority(property) === "important") {
    return false;
  }
  el.style.setProperty(property, value, "important");
  return true;
}

let overlapReported = false;

let clock: HTMLElement | null = null;
let clockShown = false;

export function formatTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale || undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

export function updateClock(): void {
  if (clock && clockShown) clock.textContent = formatTime(new Date(), document.documentElement.lang);
}

export function setClock(shown: boolean): void {
  if (!clock) return;
  clockShown = shown;
  clock.hidden = !shown;
  updateClock();
  syncLayout();
}

export function syncLayout(): void {
  const bar = findBar();
  if (!bar) return;
  setImportant(bar, "padding-left", `${LEFT_RESERVED + (clockShown ? CLOCK_WIDTH : 0)}px`);
  setImportant(bar, "box-sizing", "border-box");

  const trailing = bar.querySelector<HTMLElement>(TRAILING_SELECTOR);
  if (!trailing) return;
  const applied = setImportant(trailing, "margin-right", `${RIGHT_RESERVED}px`);

  if (applied && !overlapReported) {
    const limit = window.innerWidth - RIGHT_RESERVED + 1;
    const right = trailing.getBoundingClientRect().right;
    if (right > limit) {
      overlapReported = true;
      warn(
        `chevauchement de la barre : icônes du client jusqu'à ${Math.round(right)} px, limite ${Math.round(limit)} px (${trailing.className}, ${getComputedStyle(trailing).position}).`,
      );
    }
  }
}

function watchLayout(): void {
  let scheduled = false;
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      syncLayout();
    });
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  schedule();
}

function isDragArea(event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (target.id === HOST_ID) return false;
  if (target.closest(INTERACTIVE)) return false;
  if (target.closest(BAR_SELECTOR)) return true;
  return event.clientY <= BAR_HEIGHT && findBar() === null;
}

export function dragOnMove(press: MouseEvent): void {
  const onMove = (event: MouseEvent): void => {
    const held = (event.buttons & 1) !== 0;
    const distance = Math.hypot(event.screenX - press.screenX, event.screenY - press.screenY);
    if (held && distance < DRAG_THRESHOLD) return;
    document.removeEventListener("mousemove", onMove);
    if (held) windowControls.startDragging();
  };
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", () => document.removeEventListener("mousemove", onMove), { once: true });
}

function mount(): void {
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = `position:fixed;top:0;left:0;right:0;height:${BAR_HEIGHT}px;z-index:2147483647;pointer-events:none;`;
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CONTROLS_CSS);
  root.adoptedStyleSheets = [sheet];

  const back = navButton("back", "M19 12H5M11 5l-7 7 7 7", () => history.back());
  const forward = navButton("forward", "M5 12h14M13 5l7 7-7 7", () => history.forward());
  clock = document.createElement("div");
  clock.className = "clock";
  clock.hidden = true;
  const separator = document.createElement("div");
  separator.className = "sep";

  root.append(
    zone("left", back, forward, clock),
    zone(
      "right",
      separator,
      windowButton("minimize", "M1 6h10", windowControls.minimize),
      windowButton("maximize", "M1.5 1.5h9v9h-9z", windowControls.toggleMaximize),
      windowButton("close", "M1 1l10 10M11 1L1 11", windowControls.close, "close"),
    ),
  );

  followLanguage(Array.from(root.querySelectorAll("button")));

  const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
  if (navigation) {
    const update = (): void => {
      back.disabled = !navigation.canGoBack;
      forward.disabled = !navigation.canGoForward;
    };
    navigation.addEventListener("currententrychange", update);
    update();
  }

  document.documentElement.append(host);
  watchLayout();

  document.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || !isDragArea(event)) return;
    event.preventDefault();
    if (event.detail === 2) windowControls.toggleMaximize();
    else dragOnMove(event);
  });

  console.info(`${TAG} contrôles de fenêtre installés.`);
}

export function installTitlebar(): void {
  const run = (): void => {
    try {
      mount();
    } catch (error) {
      fail("contrôles de fenêtre impossibles à installer", error);
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }
}

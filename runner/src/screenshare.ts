// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings } from "./i18n.ts";
import { fail, warn } from "./log.ts";

export const SCREENSHARE_ID = "oxalis-screenshare";
import {
  DEFAULT_CHOICE,
  FRAME_RATES,
  RESOLUTIONS,
  buildConstraints,
  parseChoice,
  type ShareChoice,
} from "./screenshare-options.ts";

const DIALOG_CSS = `
:host { all: initial; }
.backdrop {
  position: fixed; inset: 0;
  display: grid; place-items: center;
  background: rgba(0, 0, 0, 0.7);
  font: 14px/1.4 system-ui, "Segoe UI", sans-serif;
}
.dialog {
  width: 360px; padding: 20px; border-radius: 8px;
  background: var(--modal-background, var(--background-primary, #313338));
  color: var(--text-normal, #dbdee1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  display: grid; gap: 8px;
}
h2 { margin: 0; font-size: 18px; color: var(--header-primary, #f2f3f5); }
.hint { margin: 0 0 8px; color: var(--text-muted, #949ba4); font-size: 13px; }
label { font-size: 12px; font-weight: 600; text-transform: uppercase; color: var(--text-muted, #b5bac1); }
select {
  padding: 8px; border: none; border-radius: 4px;
  background: var(--input-background, #1e1f22); color: inherit; font: inherit;
}
select, select::picker(select) { appearance: base-select; }
select { display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; }
select::picker-icon { color: var(--text-subtle, #aaaab1); font-size: 10px; }
select::picker(select) { margin-top: 4px; padding: 8px; border: 1px solid var(--border-subtle, #3a3a41); border-radius: 8px; background: var(--background-surface-higher, #28282d); color: var(--text-default, #efeff0); box-shadow: 0 12px 24px rgba(0, 0, 0, .35); }
option { padding: 8px; border-radius: 4px; background: transparent; color: inherit; font-weight: 500; cursor: pointer; }
option:hover, option:focus { background: var(--background-mod-normal, rgba(151, 151, 159, .16)); outline: none; }
option::checkmark { order: 1; margin-left: auto; }
.check { display: flex; align-items: center; gap: 8px; text-transform: none; font-size: 14px; color: inherit; margin-top: 4px; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
button { padding: 8px 16px; border: none; border-radius: 4px; font: inherit; font-weight: 500; cursor: pointer; }
.primary { background: #3fa34d; color: #fff; }
.primary:hover { background: #358a41; }
.secondary { background: transparent; color: inherit; }
.secondary:hover { text-decoration: underline; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid #3fa34d; outline-offset: 2px; }
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

export function isListOpen(select: HTMLSelectElement): boolean {
  return CSS.supports("selector(:open)") && select.matches(":open");
}

function askChoice(initial: ShareChoice): Promise<ShareChoice | null> {
  return new Promise((resolve) => {
    const { language, text } = currentStrings();
    const host = el("div", { lang: language });
    host.id = SCREENSHARE_ID;
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(DIALOG_CSS);
    root.adoptedStyleSheets = [sheet];

    const resolution = el("select", { id: "res" });
    for (const r of RESOLUTIONS) {
      const option = el("option", { value: r.value }, r.label ?? text.sourceSize);
      option.selected = r.value === initial.resolution;
      resolution.append(option);
    }
    const fps = el("select", { id: "fps" });
    for (const f of FRAME_RATES) {
      const option = el("option", { value: String(f) }, `${f} ${text.fps}`);
      option.selected = f === initial.fps;
      fps.append(option);
    }
    const audio = el("input", { type: "checkbox" });
    audio.checked = initial.audio;

    const cancel = el("button", { type: "button", class: "secondary" }, text.cancel);
    const confirm = el("button", { type: "button", class: "primary" }, text.next);

    const dialog = el(
      "div",
      { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "title" },
      el("h2", { id: "title" }, text.screenShare),
      el("p", { class: "hint" }, text.shareHint),
      el("label", { for: "res" }, text.resolution),
      resolution,
      el("label", { for: "fps" }, text.frameRate),
      fps,
      el("label", { class: "check" }, audio, text.shareSound),
      el("div", { class: "actions" }, cancel, confirm),
    );
    const backdrop = el("div", { class: "backdrop" }, dialog);
    root.append(backdrop);

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (!isListOpen(resolution) && !isListOpen(fps)) finish(null);
      }
    };
    const finish = (value: ShareChoice | null): void => {
      document.removeEventListener("keydown", onKey, true);
      host.remove();
      resolve(value);
    };

    cancel.addEventListener("click", () => finish(null));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(null);
    });
    confirm.addEventListener("click", () =>
      finish(parseChoice(resolution.value, fps.value, audio.checked)),
    );
    document.addEventListener("keydown", onKey, true);

    document.documentElement.append(host);
    confirm.focus();
  });
}

export function installScreenSharePicker(): void {
  const devices = navigator.mediaDevices;
  if (!devices || typeof devices.getDisplayMedia !== "function") {
    warn("partage d'écran indisponible : sélecteur Oxalis non installé.");
    return;
  }
  const original = devices.getDisplayMedia.bind(devices);
  let last: ShareChoice = DEFAULT_CHOICE;

  const getDisplayMedia = async (options?: DisplayMediaStreamOptions): Promise<MediaStream> => {
    let choice: ShareChoice | null;
    try {
      choice = await askChoice(last);
    } catch (error) {
      fail("sélecteur Oxalis indisponible", error);
      return original(options);
    }
    if (!choice) throw new DOMException("Partage d'écran annulé.", "NotAllowedError");
    last = choice;
    return original(buildConstraints(options, choice));
  };

  Object.defineProperty(devices, "getDisplayMedia", {
    value: getDisplayMedia,
    configurable: true,
    writable: true,
  });
}

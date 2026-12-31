// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings, type Strings } from "./i18n.ts";
import { warn } from "./log.ts";
import { findCorrection, type Correction } from "./spelling.ts";

const MENU_ID = "oxalis-menu";
const TOAST_ID = "oxalis-toast";
const MARGIN = 8;
const TOAST_MS = 4000;
const DOWNLOAD_EVENT = "oxalis:download";

const CSS = `
:host { all: initial; }
.menu, .toast {
  position: fixed; box-sizing: border-box;
  background: var(--background-surface-higher, #28282d);
  color: var(--text-default, #efeff0);
  border: 1px solid var(--border-subtle, #3a3a41); border-radius: 8px;
  box-shadow: 0 12px 24px rgba(0, 0, 0, 0.35);
  font: 500 14px/18px var(--font-primary, system-ui, sans-serif);
}
.menu { min-width: 188px; max-width: 320px; padding: 8px; user-select: none; }
.item { padding: 7px 8px; border-radius: 4px; cursor: pointer; }
.item.active { background: var(--background-mod-normal, rgba(151, 151, 159, 0.16)); color: var(--text-strong, #fbfbfb); }
.separator { height: 1px; margin: 4px 8px; background: var(--border-subtle, #3a3a41); }
.hint { padding: 7px 8px; color: var(--text-muted, #949ba4); font-size: 12px; line-height: 16px; }
.toast { left: 50%; bottom: 24px; transform: translateX(-50%); max-width: min(480px, calc(100vw - 32px)); padding: 12px 16px; overflow-wrap: anywhere; }
`;

export type Action =
  | "openLink" | "copyLink"
  | "copyImage" | "saveImage" | "copyImageLink"
  | "cut" | "copy" | "paste" | "selectAll";

export interface Context {
  link: string | null;
  image: string | null;
  editable: boolean;
  secret: boolean;
  selection: boolean;
}

export function menuGroups({ link, image, editable, secret, selection }: Context): Action[][] {
  const groups: Action[][] = [];
  if (editable) {
    groups.push(selection && !secret ? ["cut", "copy", "paste"] : ["paste"], ["selectAll"]);
    return groups;
  }
  if (selection) groups.push(["copy"]);
  if (image) groups.push(["copyImage", "saveImage", "copyImageLink"]);
  if (link) groups.push(link.startsWith("https:") ? ["openLink", "copyLink"] : ["copyLink"]);
  return groups;
}

function webUrl(raw: string | undefined): string | null {
  return raw && /^https?:/i.test(raw) ? raw : null;
}

export function originalImage(src: string): string {
  const url = new URL(src);
  if (!/(^|\.)discordapp\.net$/.test(url.hostname)) return src;
  for (const name of ["width", "height", "format", "quality"]) url.searchParams.delete(name);
  return url.href;
}

export function imageName(src: string, type: string): string {
  let name = new URL(src).pathname.split("/").pop() ?? "";
  try { name = decodeURIComponent(name); } catch {}
  const stem = name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "image";
  const extension = type.replace(/^image\//, "").replace("jpeg", "jpg").replace(/\+.*$/, "");
  return `${stem}.${/^[a-z0-9]{1,5}$/.test(extension) ? extension : "png"}`;
}

type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey">;

export function opensBrowserPanel({ key, ctrlKey, altKey, metaKey }: Key): boolean {
  if (altKey || metaKey) return false;
  return ctrlKey ? ["p", "f", "g", "s"].includes(key.toLowerCase()) : key === "F3" || key === "F7";
}

const TEXT_INPUTS = ["text", "search", "url", "tel", "email", "password", "number"];

function editableAt(target: Element): HTMLElement | null {
  const field = target.closest<HTMLElement>("input, textarea, [contenteditable]");
  if (field instanceof HTMLInputElement) {
    return TEXT_INPUTS.includes(field.type) && !field.disabled && !field.readOnly ? field : null;
  }
  if (field instanceof HTMLTextAreaElement) return field.disabled || field.readOnly ? null : field;
  return field?.isContentEditable ? field : null;
}

function hasSelection(field: HTMLElement | null): boolean {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    return field.selectionStart === null || field.selectionStart !== field.selectionEnd;
  }
  return (getSelection()?.toString() ?? "") !== "";
}

function shadow(id: string): { host: HTMLElement; root: ShadowRoot } {
  document.getElementById(id)?.remove();
  const host = document.createElement("div");
  host.id = id;
  host.lang = currentStrings().language;
  host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
  document.documentElement.append(host);
  return { host, root };
}

function div(className: string, text = ""): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  element.textContent = text;
  return element;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function toast(message: string): void {
  const { host, root } = shadow(TOAST_ID);
  const element = div("toast", message);
  element.setAttribute("role", "status");
  root.append(element);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => host.remove(), TOAST_MS);
}

async function fetchImage(src: string): Promise<Blob> {
  const response = await fetch(src, { credentials: "omit" });
  const blob = await response.blob();
  if (!response.ok || !blob.type.startsWith("image/")) throw new Error(`image indisponible (${response.status})`);
  return blob;
}

async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/png" });
}

async function saveImage(src: string): Promise<void> {
  const blob = await fetchImage(src);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = imageName(src, blob.type);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function paste(field: HTMLElement): Promise<void> {
  const data = new DataTransfer();
  for (const item of await navigator.clipboard.read()) {
    if (item.types.includes("text/plain")) {
      data.setData("text/plain", await (await item.getType("text/plain")).text());
    } else if (item.types.includes("image/png")) {
      data.items.add(new File([await item.getType("image/png")], "image.png", { type: "image/png" }));
    }
  }
  field.focus({ preventScroll: true });
  const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true });
  const text = data.getData("text/plain");
  if (field.dispatchEvent(event) && text) document.execCommand("insertText", false, text);
}

function perform(action: Action, context: Context, field: HTMLElement | null): Promise<void> | void {
  const { link, image } = context;
  switch (action) {
    case "openLink": return void (link && window.open(link, "_blank", "noopener"));
    case "copyLink": return navigator.clipboard.writeText(link ?? "");
    case "copyImageLink": return navigator.clipboard.writeText(image ?? "");
    case "copyImage":
      return navigator.clipboard.write([new ClipboardItem({ "image/png": fetchImage(image ?? "").then(asPng) })]);
    case "saveImage": return saveImage(image ?? "");
    case "paste": return field ? paste(field) : undefined;
    case "cut":
    case "copy":
    case "selectAll":
      field?.focus({ preventScroll: true });
      document.execCommand(action);
  }
}

function failure(action: Action, text: Strings): string {
  if (action === "paste") return text.pasteError;
  return action === "saveImage" ? text.saveFileError : text.copyError;
}

let closeMenu: (() => void) | null = null;
let waiting: MouseEvent | null = null;

function openMenu(x: number, y: number, context: Context, field: HTMLElement | null, correction: Correction | null): void {
  const { text } = currentStrings();
  const { host, root } = shadow(MENU_ID);
  const menu = div("menu");
  menu.setAttribute("role", "menu");
  const items: { element: HTMLElement; run: () => void }[] = [];
  let active = -1;

  const activate = (index: number): void => {
    active = index;
    items.forEach(({ element }, i) => element.classList.toggle("active", i === index));
  };

  const addItem = (label: string, action: () => void): void => {
    const element = div("item", label);
    element.setAttribute("role", "menuitem");
    const position = items.length;
    const run = (): void => {
      close();
      action();
    };
    element.addEventListener("pointermove", () => activate(position));
    element.addEventListener("click", run);
    items.push({ element, run });
    menu.append(element);
  };

  if (correction) {
    for (const suggestion of correction.suggestions) addItem(suggestion, () => correction.replace(suggestion));
    if (correction.suggestions.length === 0) menu.append(div("hint", text.noSuggestion));
  }
  for (const group of menuGroups(context)) {
    if (menu.childElementCount > 0) menu.append(div("separator"));
    for (const action of group) {
      addItem(text[action], () => {
        Promise.resolve()
          .then(() => perform(action, context, field))
          .catch((error: unknown) => {
            warn(`action « ${action} » impossible : ${error instanceof Error ? error.name : "erreur"}`);
            toast(failure(action, text));
          });
      });
    }
  }
  menu.addEventListener("pointerleave", () => activate(-1));
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  root.append(menu);

  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(MARGIN, Math.min(x, innerWidth - width - MARGIN))}px`;
  menu.style.top = `${Math.max(MARGIN, y + height + MARGIN > innerHeight ? y - height : y)}px`;

  const onPointer = (event: Event): void => {
    if (event.target !== host) close();
  };
  const onKey = (event: KeyboardEvent): void => {
    const count = items.length;
    if (event.key === "ArrowDown") activate((active + 1) % count);
    else if (event.key === "ArrowUp") activate((active <= 0 ? count : active) - 1);
    else if (event.key === "Enter" && active >= 0) items[active]?.run();
    else {
      close();
      if (event.key !== "Escape") return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const close = (): void => {
    closeMenu = null;
    host.remove();
    for (const type of ["pointerdown", "wheel"]) window.removeEventListener(type, onPointer, true);
    for (const type of ["blur", "resize"]) window.removeEventListener(type, close);
    window.removeEventListener("keydown", onKey, true);
  };
  for (const type of ["pointerdown", "wheel"]) window.addEventListener(type, onPointer, { capture: true, passive: true });
  for (const type of ["blur", "resize"]) window.addEventListener(type, close);
  window.addEventListener("keydown", onKey, true);
  closeMenu = close;
}

function onContextMenu(event: MouseEvent): void {
  closeMenu?.();
  waiting = null;
  if (event.defaultPrevented) return;
  if (event.shiftKey && event.button === 2) return;
  event.preventDefault();

  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return;
  const field = editableAt(target);
  const src = target instanceof HTMLImageElement ? webUrl(target.currentSrc || target.src) : null;
  const context: Context = {
    link: webUrl(target.closest<HTMLAnchorElement>("a[href]")?.href),
    image: src && originalImage(src),
    editable: field !== null,
    secret: field instanceof HTMLInputElement && field.type === "password",
    selection: hasSelection(field),
  };
  if (menuGroups(context).length === 0) return;
  const open = (correction: Correction | null): void => openMenu(event.clientX, event.clientY, context, field, correction);
  const search = field && !context.secret ? findCorrection(event, field) : null;
  if (!search) return open(null);
  waiting = event;
  void search.then((correction) => {
    if (waiting === event && field?.isConnected) open(correction);
  });
}

export function installContextMenu(): void {
  window.addEventListener("contextmenu", () => {
    window.removeEventListener("contextmenu", onContextMenu);
    window.addEventListener("contextmenu", onContextMenu);
  }, true);
  window.addEventListener("keydown", (event) => {
    if (opensBrowserPanel(event)) event.preventDefault();
  });
  window.addEventListener(DOWNLOAD_EVENT, (event) => {
    const { text } = currentStrings();
    const name = (event as CustomEvent<unknown>).detail;
    toast(typeof name === "string" ? `${text.downloaded} ${name}` : text.saveFileError);
  });
}

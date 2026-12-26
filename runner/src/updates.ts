// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings, type Strings } from "./i18n.ts";
import { fail, invokeOxalis, warn } from "./log.ts";
import { setNotice } from "./notices.ts";

export type UpdateState =
  | { kind: "idle" | "checking" | "latest" | "unsupported" | "checkFailed" }
  | { kind: "available" | "installFailed"; version: string }
  | { kind: "installing"; version: string; percent: number | null };

export interface UpdateText {
  message: string;
  action: "check" | "install" | null;
  button: string;
}

const NOTICE = "update";
const PROGRESS_EVENT = "oxalis:update";
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let state: UpdateState = { kind: "idle" };
const listeners = new Set<() => void>();
let dismissed: string | null = null;

export function updateState(): UpdateState {
  return state;
}

function setState(next: UpdateState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function onUpdateState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateText(current: UpdateState, text: Strings): UpdateText {
  switch (current.kind) {
    case "idle": return { message: "", action: "check", button: text.updateCheck };
    case "checking": return { message: text.updateChecking, action: null, button: text.updateCheck };
    case "latest": return { message: text.updateLatest, action: "check", button: text.updateCheck };
    case "unsupported": return { message: text.updateUnsupported, action: null, button: "" };
    case "checkFailed": return { message: text.updateCheckError, action: "check", button: text.updateCheck };
    case "available": return { message: text.updateAvailable.replace("{version}", current.version), action: "install", button: text.updateInstall };
    case "installFailed": return { message: text.updateError, action: "install", button: text.updateInstall };
    case "installing": return {
      message: current.percent === null ? text.updateDownloading : `${text.updateDownloading} ${current.percent} %`,
      action: null,
      button: text.updateInstall,
    };
  }
}

export function noticeVisible(current: UpdateState, later: string | null): boolean {
  return "version" in current && current.version !== later;
}

export async function checkUpdate(background = false): Promise<void> {
  const before = state;
  if (before.kind === "checking" || before.kind === "installing") return;
  if (!background) setState({ kind: "checking" });
  try {
    const { supported, version } = (await invokeOxalis("check_update")) as { supported: boolean; version: string | null };
    if (background && state !== before) return;
    setState(version ? { kind: "available", version } : { kind: supported ? "latest" : "unsupported" });
  } catch (error) {
    warn("recherche de mise à jour impossible", error);
    if (!background) setState({ kind: "checkFailed" });
  }
}

export async function installUpdate(): Promise<void> {
  if (!("version" in state) || state.kind === "installing") return;
  const { version } = state;
  dismissed = null;
  setState({ kind: "installing", version, percent: null });
  try {
    await invokeOxalis("install_update");
  } catch (error) {
    fail("mise à jour impossible", error);
    setState({ kind: "installFailed", version });
  }
}

function renderNotice(): void {
  if (!noticeVisible(state, dismissed)) return setNotice(NOTICE, null);
  const { text } = currentStrings();
  const { message, action, button } = updateText(state, text);
  const later = (): void => {
    if ("version" in state) dismissed = state.version;
    renderNotice();
  };
  setNotice(NOTICE, {
    title: message,
    help: text.updateHelp,
    buttons: action === "install" ? [{ label: text.updateLater, run: later }, { label: button, run: () => void installUpdate() }] : [],
  });
}

export function startUpdates(): void {
  onUpdateState(renderNotice);
  window.addEventListener(PROGRESS_EVENT, (event) => {
    const percent = (event as CustomEvent<unknown>).detail;
    if (state.kind === "installing") setState({ ...state, percent: typeof percent === "number" ? percent : null });
  });
  setTimeout(() => void checkUpdate(true), FIRST_CHECK_MS);
  setInterval(() => void checkUpdate(true), CHECK_EVERY_MS);
}

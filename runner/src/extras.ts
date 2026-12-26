// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { warn } from "./log.ts";
import { setClock, updateClock } from "./titlebar.ts";

export interface Extras {
  blur_inactive: boolean;
  night_filter: boolean;
  title_clock: boolean;
}

const LAYER = "position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
const BLUR_ID = "oxalis-blur";
const NIGHT_ID = "oxalis-night";
const NIGHT_START = 21;
const NIGHT_END = 7;
const FOCUS_CHECK_MS = 1000;

let current: Extras | null = null;
let minuteTimer: ReturnType<typeof setTimeout> | undefined;
let focusTimer: ReturnType<typeof setInterval> | undefined;

export function isNight(date: Date): boolean {
  return date.getHours() >= NIGHT_START || date.getHours() < NIGHT_END;
}

function layer(id: string, visible: boolean, css: string): void {
  const existing = document.getElementById(id);
  if (!visible) {
    existing?.remove();
  } else if (!existing) {
    const element = document.createElement("div");
    element.id = id;
    element.style.cssText = LAYER + css;
    document.documentElement.append(element);
  }
}

function refresh(): void {
  if (!current) return;
  layer(BLUR_ID, current.blur_inactive && !document.hasFocus(), "backdrop-filter:blur(20px);");
  layer(NIGHT_ID, current.night_filter && isNight(new Date()), "background:#ffdfbd;mix-blend-mode:multiply;");
  updateClock();
}

function scheduleMinute(): void {
  clearTimeout(minuteTimer);
  if (!current?.night_filter && !current?.title_clock) return;
  minuteTimer = setTimeout(() => {
    refresh();
    scheduleMinute();
  }, 60_000 - (Date.now() % 60_000) + 50);
}

export function applyExtras(extras: Extras): void {
  if (!current) return;
  current = { ...extras };
  setClock(current.title_clock);
  clearInterval(focusTimer);
  if (current.blur_inactive) focusTimer = setInterval(refresh, FOCUS_CHECK_MS);
  scheduleMinute();
  refresh();
}

export function startExtras(load: () => Promise<Extras>): void {
  const run = (): void => {
    current = { blur_inactive: false, night_filter: false, title_clock: false };
    window.addEventListener("focus", refresh);
    window.addEventListener("blur", refresh);
    document.addEventListener("visibilitychange", refresh);
    load().then(applyExtras).catch((error: unknown) => {
      warn("options de confort non appliquées", error);
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

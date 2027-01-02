// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { currentStrings } from "./i18n.ts";
import { fail, invokeOxalis, warn } from "./log.ts";
import { onPageChange } from "./page.ts";
import { store, whenReady } from "./stores.ts";

const TILE = '[id^="quest-tile-"]';
const CLASS = "oxalis-quest";
const DOWNLOAD = "https://discord.com/download";
const DESKTOP_TASKS = ["PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP"];

const CSS = `
${TILE}:has(.${CLASS}) { height: auto; max-height: none; }
.${CLASS} {
  flex: none; display: block; box-sizing: border-box; width: calc(100% - 24px); min-height: 40px; margin: 0 12px 12px; padding: 8px 16px;
  border: 0; border-radius: 8px; background: var(--background-mod-strong, #45464e); color: var(--text-strong, #fbfbfb);
  font: 500 14px/18px var(--font-primary, system-ui, sans-serif); cursor: pointer;
}
.${CLASS}:hover { filter: brightness(1.15); }
.${CLASS}:focus-visible { outline: 2px solid var(--text-link, #00b0f4); outline-offset: 2px; }
.${CLASS}:disabled { opacity: .5; cursor: default; }
`;

export interface Quest {
  config?: { taskConfigV2?: { tasks?: Record<string, unknown> } };
  userStatus?: { completedAt?: string | null } | null;
}

export function questOf(tileId: string): string | null {
  return /^quest-tile-(\d{17,20})(?:-|$)/.exec(tileId)?.[1] ?? null;
}

export function needsDiscordApp(quest: Quest | undefined): boolean {
  const tasks = Object.keys(quest?.config?.taskConfigV2?.tasks ?? {});
  return !quest?.userStatus?.completedAt && !tasks.includes("WATCH_VIDEO") && DESKTOP_TASKS.some((task) => tasks.includes(task));
}

async function openDiscord(button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    if (!await invokeOxalis("open_quests")) window.open(DOWNLOAD, "_blank", "noopener");
  } catch (error) {
    fail("quêtes impossibles à ouvrir dans Discord", error);
  }
  button.disabled = false;
}

function createButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = CLASS;
  button.textContent = currentStrings().text.openQuest;
  button.addEventListener("click", () => void openDiscord(button));
  return button;
}

function update(tile: Element, quest: Quest | undefined): void {
  const button = tile.querySelector(`.${CLASS}`);
  const body = tile.lastElementChild;
  if (!body || !needsDiscordApp(quest)) button?.remove();
  else if (!button || body.lastElementChild !== button) body.append(button ?? createButton());
}

export function startQuests(): void {
  whenReady(() => {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.documentElement.append(style);
    let shown = false;
    onPageChange((has) => {
      if (!shown && !has(TILE)) return;
      const tiles = Array.from(document.querySelectorAll(TILE));
      shown = tiles.length > 0;
      if (!shown) return;
      try {
        const quests = store("QuestStore") as unknown as { getQuest(id: string): Quest | undefined };
        for (const tile of tiles) {
          const id = questOf(tile.id);
          if (id) update(tile, quests.getQuest(id));
        }
      } catch (error) {
        warn("quêtes illisibles", error);
      }
    });
  });
}

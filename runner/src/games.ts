// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { invokeOxalis, warn } from "./log.ts";
import { followShared, hideShared, isShared, resendShared } from "./shared.ts";
import { dispatch, onAction, store, whenReady } from "./stores.ts";

export interface Game {
  id: string;
  name: string;
  started: number;
  pid: number;
}

const CHECK_MS = 15_000;
const SOCKET = "oxalis-games";

let shown = "";
let found: Game | null = null;
let sharing = true;
let timer: ReturnType<typeof setTimeout> | undefined;

function sharesActivity(): boolean {
  const { settings } = store("UserSettingsProtoStore") as unknown as {
    settings?: { status?: { showCurrentGame?: { value?: boolean } } };
  };
  return settings?.status?.showCurrentGame?.value ?? true;
}

async function show(): Promise<void> {
  const game = found && !isShared(found) ? found : null;
  const key = game ? `${game.id}:${game.started}` : "";
  if (key === shown) return;
  await dispatch({
    type: "LOCAL_ACTIVITY_UPDATE",
    socketId: SOCKET,
    pid: game?.pid ?? 1,
    applicationId: game?.id,
    activity: game && { application_id: game.id, name: game.name, type: 0, timestamps: { start: game.started } },
  });
  shown = key;
}

async function check(): Promise<void> {
  clearTimeout(timer);
  try {
    sharing = sharesActivity();
    const game = sharing ? ((await invokeOxalis("current_game")) as Game | null) : null;
    found = sharing ? game : null;
    await show();
  } catch (error) {
    failed(error);
  }
  clearTimeout(timer);
  if (sharing) timer = setTimeout(() => { void check(); }, CHECK_MS);
}

function failed(error: unknown): void {
  warn("activité en cours non affichée", error);
}

function follow(): void {
  void followShared(sharesActivity, () => {
    show().catch(failed);
  });
}

function checkSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => { void check(); }, 0);
}

export function startGames(): void {
  whenReady(() => {
    try {
      onAction("START_SESSION", () => {
        shown = "";
        resendShared().catch(failed);
        checkSoon();
      });
      onAction("USER_SETTINGS_PROTO_UPDATE", () => {
        if (sharesActivity() === sharing) return;
        checkSoon();
        if (sharing) hideShared().catch(failed);
        else follow();
      });
    } catch (error) {
      warn("suivi des réglages de Discord impossible", error);
    }
    void check();
    follow();
  });
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { TAG, fail, warn } from "./log.ts";

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const WINDOW_LABEL = "main";
let cachedInvoke: Invoke | null | undefined;

function getInvoke(): Invoke | null {
  if (cachedInvoke === undefined) {
    const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } })
      .__TAURI_INTERNALS__;
    cachedInvoke = typeof internals?.invoke === "function" ? internals.invoke.bind(internals) : null;
  }
  return cachedInvoke;
}

function call(command: string): void {
  console.debug(`${TAG} commande de fenêtre : ${command}`);
  const invoke = getInvoke();
  if (!invoke) {
    warn(`commandes de fenêtre indisponibles (${command}).`);
    return;
  }
  invoke(`plugin:window|${command}`, { label: WINDOW_LABEL }).catch((error: unknown) => {
    fail(`commande de fenêtre « ${command} » refusée`, error);
  });
}


export const windowControls = {
  startDragging: (): void => call("start_dragging"),
  minimize: (): void => call("minimize"),
  toggleMaximize: (): void => call("toggle_maximize"),
  close: (): void => call("close"),
};

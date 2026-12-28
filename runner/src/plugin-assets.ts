// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { memberCountLabel, pluginTitle } from "./i18n.ts";
import { TAG } from "./log.ts";
import { memberCounts, onMemberCounts } from "./members.ts";
import { onPageChange } from "./page.ts";
import { reportPlugin } from "./report.ts";
import { addServerButton, type ServerButton } from "./server-buttons.ts";
import { dispatch, onAction, store, whenReady } from "./stores.ts";
import { loadUser } from "./users.ts";

export interface PluginAssets {
  id: string;
  style: string | null;
  script: string | null;
}

const API = { dispatch, loadUser, memberCounts, memberCountLabel, onAction, onMemberCounts, onPageChange, store };

function addStyle(id: string, css: string): void {
  const style = document.createElement("style");
  style.setAttribute("data-oxalis-plugin", id);
  style.textContent = css;
  document.documentElement.append(style);
}

function runScript(id: string, code: string): void {
  const problem = (message: string, error?: unknown): void => reportPlugin(id, `plugin « ${id} » : ${message}`, error);
  const guarded = {
    title: () => pluginTitle(id),
    addServerButton: (button: ServerButton) => addServerButton(button, (error) => problem("erreur dans un bouton", error)),
    whenReady: (ready: () => unknown) => whenReady(async () => {
      try {
        await ready();
      } catch (error) {
        problem("erreur au démarrage", error);
      }
    }),
  };
  Function("oxalis", `${code}\n//# sourceURL=oxalis-plugins/${id}/script.js`)(Object.freeze({ ...API, ...guarded, problem }));
}

export function startPluginAssets(plugins: readonly PluginAssets[]): void {
  if (plugins.length === 0) return;
  const run = (): void => {
    for (const { id, style, script } of plugins) {
      try {
        if (style !== null) addStyle(id, style);
        if (script !== null) runScript(id, script);
        console.info(`${TAG} plugin « ${id} » démarré.`);
      } catch (error) {
        reportPlugin(id, `plugin « ${id} » en erreur`, error);
      }
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

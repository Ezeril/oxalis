// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { memberCountLabel } from "./i18n.ts";
import { TAG } from "./log.ts";
import { memberCounts, onMemberCounts } from "./members.ts";
import { reportPlugin } from "./report.ts";
import { loadUser } from "./users.ts";

export interface PluginAssets {
  id: string;
  style: string | null;
  script: string | null;
}

const API = { loadUser, memberCounts, memberCountLabel, onMemberCounts };

function addStyle(id: string, css: string): void {
  const style = document.createElement("style");
  style.setAttribute("data-oxalis-plugin", id);
  style.textContent = css;
  document.documentElement.append(style);
}

function runScript(id: string, code: string): void {
  const problem = (message: string, error?: unknown): void => reportPlugin(id, `plugin « ${id} » : ${message}`, error);
  Function("oxalis", `${code}\n//# sourceURL=oxalis-plugins/${id}/script.js`)(Object.freeze({ ...API, problem }));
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

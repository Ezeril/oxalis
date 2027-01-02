// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { TAG, fail, warn } from "./log.ts";
import { runPatches, validate, type Patch } from "./patch.ts";
import { installContextMenu } from "./context-menu.ts";
import { startExtras } from "./extras.ts";
import { startGames } from "./games.ts";
import { installLayers } from "./layers.ts";
import { startQuests } from "./quests.ts";
import { reportPlugin, startReports } from "./report.ts";
import { installScreenSharePicker } from "./screenshare.ts";
import { startPluginUpdates } from "./plugin-updates.ts";
import { startPluginAssets, type PluginAssets } from "./plugin-assets.ts";
import { installWebpackInterceptor } from "./webpack-interceptor.ts";
import { installSettings, loadGeneral, showPluginUpdates } from "./settings.ts";
import { installTitlebar } from "./titlebar.ts";
import { startUpdates } from "./updates.ts";

export interface Features {
  customTitlebar: boolean;
  screenSharePicker: boolean;
}

export interface Boot {
  version: string;
  safeMode: boolean;
  features: Features;
  patches: Patch[];
  plugins: PluginAssets[];
}

const ALLOWED_HOSTS = new Set(["discord.com", "ptb.discord.com", "canary.discord.com"]);
const STARTED = Symbol.for("oxalis.runner.started");

function safely(name: string, install: () => void): void {
  try {
    install();
  } catch (error) {
    fail(`« ${name} » n'a pas pu démarrer`, error);
  }
}

export function start(boot: Boot): void {
  if (!ALLOWED_HOSTS.has(location.hostname)) return;

  const global = window as unknown as Record<symbol, unknown>;
  if (global[STARTED]) return;
  Object.defineProperty(global, STARTED, { value: true });

  safely("rapport de problème", startReports);

  safely("réglages intégrés", () => installSettings(boot.version));

  if (boot.features.customTitlebar) safely("barre de titre", installTitlebar);

  safely("mises à jour", startUpdates);

  safely("mises à jour des plugins", () => startPluginUpdates(showPluginUpdates));

  if (boot.safeMode) {
    warn("mode sans échec : aucun patch ni fonction optionnelle.");
    return;
  }

  if (boot.features.screenSharePicker) safely("sélecteur de partage d'écran", installScreenSharePicker);

  safely("isolation des listes", installLayers);

  safely("menu du clic droit", installContextMenu);

  safely("options de confort", () => startExtras(loadGeneral));

  safely("détection des jeux", () => startGames());

  safely("quêtes", startQuests);

  safely("styles et scripts des plugins", () => startPluginAssets(boot.plugins));

  const patches = boot.patches.filter((p) => {
    const reason = validate(p);
    if (reason) reportPlugin(p.plugin, `patch refusé (${p.plugin}) : ${reason}`);
    return reason === null;
  });

  console.info(`${TAG} exécutant ${boot.version} chargé, ${patches.length} patch(s) prêt(s).`);
  if (patches.length > 0) {
    safely("intercepteur Webpack", () => installWebpackInterceptor(patches));
  }
}

export { runPatches, validate };

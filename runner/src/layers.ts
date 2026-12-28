// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

const STYLE_ID = "oxalis-layers";

export const LAYERS = ["membersWrap_", "privateChannels_", "nowPlayingColumn_"];

export function installLayers(): void {
  const run = (): void => {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `${LAYERS.map((name) => `[class*="${name}"]`).join(",")}{will-change:opacity}`;
    document.documentElement.append(style);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

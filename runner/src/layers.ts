// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

const STYLE_ID = "oxalis-layers";

export const LAYERS = [
  '[class*="membersWrap_"]',
  '[class*="privateChannels_"]',
  '[class*="nowPlayingColumn_"]',
  '[class*="sidebarList_"]>nav',
];

export function installLayers(): void {
  const run = (): void => {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `${LAYERS.join(",")}{will-change:opacity}`;
    document.documentElement.append(style);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

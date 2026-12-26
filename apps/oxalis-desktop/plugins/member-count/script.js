// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

const KINDS = ["online", "total", "voice"];

const blocks = document.getElementsByClassName("oxalis-member-count");
let listening = false;
let planned = false;

function fill(block) {
  const guild = block.dataset.guild;
  if (!guild) return;
  const counts = oxalis.memberCounts(guild);
  const state = JSON.stringify([counts, document.documentElement.lang]);
  if (block.dataset.state === state) return;
  block.dataset.state = state;

  block.replaceChildren(...KINDS.flatMap((kind) => {
    const count = counts[kind];
    if (count === null || (kind === "voice" && count === 0)) return [];
    const { number, label } = oxalis.memberCountLabel(kind, count);
    const item = document.createElement("span");
    item.className = `oxalis-member-count-${kind}`;
    item.textContent = number;
    item.dataset.label = label;
    item.setAttribute("role", "img");
    item.setAttribute("aria-label", label);
    return [item];
  }));
}

function update() {
  planned = false;
  for (const block of blocks) fill(block);
}

function plan() {
  if (planned || blocks.length === 0) return;
  planned = true;
  requestAnimationFrame(update);
}

const observer = new MutationObserver(() => {
  if (blocks.length === 0) return;
  try {
    if (!listening) {
      oxalis.onMemberCounts(plan);
      listening = true;
    }
    for (const block of blocks) if (!block.dataset.state) fill(block);
  } catch (error) {
    observer.disconnect();
    oxalis.problem("arrêté, Discord a changé", error);
  }
});
observer.observe(document.documentElement, { childList: true, subtree: true });

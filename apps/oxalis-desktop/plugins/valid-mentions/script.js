// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

const PAUSE = 1000;
const RETRY = 30_000;
const MAX_TRIES = 3;

const marked = document.getElementsByClassName("oxalis-unknown");
const watched = new WeakSet();
const visible = new Map();
const tries = new Map();
let running = false;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function next() {
  for (const [element, id] of visible) {
    if (!element.isConnected) visible.delete(element);
    else if ((tries.get(id) ?? 0) < MAX_TRIES) return id;
  }
  return null;
}

async function run() {
  if (running) return;
  running = true;
  for (let id = next(); id !== null; id = next()) {
    let pause = PAUSE;
    tries.set(id, (tries.get(id) ?? 0) + 1);
    try {
      await oxalis.loadUser(id);
      tries.set(id, MAX_TRIES);
    } catch (error) {
      const status = error?.status;
      if (status >= 400 && status < 500 && status !== 429) tries.set(id, MAX_TRIES);
      else pause = RETRY;
    }
    await wait(pause);
  }
  running = false;
}

const viewport = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const id = /\boxalis-unknown-(\d+)/.exec(target.className)?.[1];
    if (isIntersecting && id) visible.set(target, id);
    else visible.delete(target);
  }
  void run();
});

function scan() {
  for (const element of marked) {
    if (watched.has(element)) continue;
    watched.add(element);
    viewport.observe(element);
  }
}

new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
scan();

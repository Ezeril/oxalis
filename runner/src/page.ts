// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type Has = (selector: string) => boolean;
type Listener = (has: Has) => void;

const MAX_ADDED = 64;

const listeners = new Set<Listener>();
let observer: MutationObserver | null = null;
let added: Element[] | null = null;
let scheduled = false;

function run(): void {
  const nodes = added;
  added = [];
  scheduled = false;
  const has: Has = (selector) => nodes === null
    ? document.querySelector(selector) !== null
    : nodes.some((node) => node.isConnected && (node.matches(selector) || node.querySelector(selector) !== null));
  for (const listener of listeners) {
    try {
      listener(has);
    } catch (error) {
      reportError(error);
    }
  }
}

function onMutations(records: MutationRecord[]): void {
  for (const { addedNodes } of records) {
    if (added === null) break;
    if (added.length + addedNodes.length > MAX_ADDED) {
      added = null;
      break;
    }
    for (const node of Array.from(addedNodes)) if (node instanceof Element) added.push(node);
  }
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(run);
}

export function onPageChange(listener: Listener): () => void {
  listeners.add(listener);
  added = null;
  if (!observer) {
    observer = new MutationObserver(onMutations);
    observer.observe(document, { childList: true, subtree: true });
  }
  return () => { listeners.delete(listener); };
}

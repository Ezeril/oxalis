// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { addServerButton } from "../src/server-buttons.ts";

class Node {
  children: Node[] = [];
  parentElement: Node | null = null;
  attributes: Record<string, string> = {};
  listeners: Record<string, () => unknown> = {};
  style: Record<string, string> = {};
  id = "";
  className = "";
  textContent = "";
  disabled = false;
  name: string;
  root: boolean;
  constructor(name = "div", root = false) { this.name = name; this.root = root; }
  get isConnected(): boolean { return this.root || (this.parentElement?.isConnected ?? false); }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  addEventListener(type: string, run: () => unknown): void { this.listeners[type] = run; }
  contains(other: Node): boolean { return this === other || this.children.some((child) => child.contains(other)); }
  remove(): void {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
  insert(index: number, node: Node): void { node.remove(); this.children.splice(index, 0, node); node.parentElement = this; }
  append(...nodes: Node[]): void { for (const node of nodes) this.insert(this.children.length, node); }
  prepend(node: Node): void { this.insert(0, node); }
  after(node: Node): void { this.parentElement!.insert(this.parentElement!.children.indexOf(this) + 1, node); }
  getBoundingClientRect() { return { right: 60, top: 100, height: 40 }; }
  querySelector(): Node | null { return this.children.flatMap((child) => [child, ...child.children]).find(({ name }) => name === "home") ?? null; }
}

function setGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

test("place les boutons sous l'accueil, les remet après un nouveau rendu et les retire", async () => {
  const page = new Node("html", true);
  let list: Node;
  const render = (): void => {
    page.children = [];
    list = new Node("list");
    const first = new Node("item");
    first.append(new Node("home"));
    list.append(first, new Node("serveur"));
    page.append(list);
  };
  render();
  let change = (): void => {};
  setGlobal("Element", Node);
  setGlobal("document", {
    documentElement: page,
    getElementById: (id: string) => page.children.find((child) => child.id === id) ?? null,
    createElement: (name: string) => new Node(name),
    createElementNS: (_: string, name: string) => new Node(name),
    querySelector: () => list,
  });
  setGlobal("requestAnimationFrame", (frame: () => void) => frame());
  setGlobal("MutationObserver", class {
    constructor(callback: (records: object[]) => void) { change = () => callback([{ addedNodes: [] }]); }
    observe() {}
  });

  const problems: unknown[] = [];
  let release = (): void => {};
  const removeA = addServerButton({ label: "A", icon: "M0 0", onClick: () => new Promise<void>((done) => { release = done; }) }, (error) => problems.push(error));
  const removeB = addServerButton({ label: "B", icon: "M0 0", onClick: () => { throw new Error("x"); } }, (error) => problems.push(error));
  const shown = (): string[] => list.children.map((child) => child.children[0]?.attributes["aria-label"] ?? child.name);
  assert.deepEqual(shown(), ["item", "A", "B", "serveur"]);

  render();
  change();
  assert.deepEqual(shown(), ["item", "A", "B", "serveur"]);

  const [a, b] = [list!.children[1]!.children[0]!, list!.children[2]!.children[0]!];
  a.listeners["mouseenter"]!();
  assert.equal(page.children.at(-1)!.textContent, "A");
  const click = a.listeners["click"]!();
  assert.equal(a.disabled, true, "pas de double clic pendant l'action");
  assert.notEqual(page.children.at(-1)!.textContent, "A");
  release();
  await click;
  assert.equal(a.disabled, false);
  await b.listeners["click"]!();
  assert.equal(problems.length, 1);

  removeA();
  removeA();
  assert.deepEqual(shown(), ["item", "B", "serveur"]);
  removeB();
  assert.deepEqual(shown(), ["item", "serveur"]);
  assert.throws(() => addServerButton({ label: "C" } as never, () => {}), /icon/);
});

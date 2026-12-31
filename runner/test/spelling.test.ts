// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { findCorrection, wordAt } from "../src/spelling.ts";

const define = (name: string, value: unknown): void => {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
};

class FakeText {
  isConnected = true;
  data: string;
  constructor(data: string) { this.data = data; }
}

class FakeInputEvent {
  type: string;
  init: { inputType: string; data: string; targetRanges: unknown[] };
  constructor(type: string, init: FakeInputEvent["init"]) { [this.type, this.init] = [type, init]; }
}

class FakeField {
  spellcheck = true;
  focused = 0;
  node: unknown = null;
  events: FakeInputEvent[] = [];
  handled = false;
  focus(): void { this.focused += 1; }
  dispatchEvent(event: FakeInputEvent): boolean {
    this.events.push(event);
    return !this.handled;
  }
  contains(node: unknown): boolean { return node === this.node; }
}

class FakeInput extends FakeField {
  value = "";
  selectionStart: number | null = 0;
  selectionEnd: number | null = 0;
  setSelectionRange(start: number, end: number): void { [this.selectionStart, this.selectionEnd] = [start, end]; }
}

let calls: unknown[][] = [];
let typed: string[] = [];
let selected: unknown[] = [];
let selection = "";
let point: { offsetNode: unknown; offset: number } | null = null;
let answer: () => Promise<unknown> = () => Promise.resolve(null);

const rightClick = { button: 2, clientX: 5, clientY: 5 } as MouseEvent;
const find = (field: FakeField, event = rightClick) => findCorrection(event, field as unknown as HTMLElement);

beforeEach(() => {
  [calls, typed, selected, selection, point] = [[], [], [], "", null];
  define("Text", FakeText);
  define("InputEvent", FakeInputEvent);
  define("StaticRange", class { constructor(range: object) { Object.assign(this, range); } });
  define("HTMLInputElement", FakeInput);
  define("HTMLTextAreaElement", class {});
  define("navigator", { languages: ["fr", "en-US"] });
  define("document", {
    documentElement: { lang: "fr" },
    caretPositionFromPoint: () => point,
    execCommand: (_name: string, _ui: boolean, text: string) => typed.push(text),
  });
  define("getSelection", () => ({
    toString: () => selection,
    focusNode: point?.offsetNode, focusOffset: point?.offset,
    setBaseAndExtent: (...range: unknown[]) => { selected = range; },
  }));
  define("window", { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => {
    calls.push([command, args]);
    return command === "check_spelling" ? answer() : Promise.resolve();
  } } });
});

afterEach(() => { answer = () => Promise.resolve(null); });

test("le mot est trouvé au milieu, au bord et avec une apostrophe", () => {
  const text = "Voila l’abre, bonjuor !";
  assert.deepEqual(wordAt(text, 8, "fr"), { text: "l’abre", start: 6, end: 12 });
  assert.deepEqual(wordAt(text, 12, "fr"), { text: "l’abre", start: 6, end: 12 });
  assert.deepEqual(wordAt(text, 14, "fr"), { text: "bonjuor", start: 14, end: 21 });
  assert.deepEqual(wordAt("bonjuor", 7, ""), { text: "bonjuor", start: 0, end: 7 });
  assert.equal(wordAt(text, 23, "fr"), null);
  assert.equal(wordAt("", 0, "fr"), null);
});

test("la correction remplace seulement le mot cliqué dans un message", async () => {
  const field = new FakeField();
  const node = new FakeText("un bonjuor à tous");
  field.node = node;
  point = { offsetNode: node, offset: 6 };
  answer = () => Promise.resolve(["bonjour", "bonjours"]);

  const correction = await find(field);
  assert.deepEqual(calls, [["check_spelling", { word: "bonjuor", languages: ["fr", "en-US"] }]]);
  assert.deepEqual(correction?.suggestions, ["bonjour", "bonjours"]);
  correction?.replace("bonjour");
  assert.deepEqual(selected, [node, 3, node, 10]);
  assert.deepEqual(typed, ["bonjour"]);
  assert.equal(field.focused, 1);
});

test("l'éditeur de Discord reçoit la correction et l'applique lui-même", async () => {
  const field = new FakeField();
  const node = new FakeText("un bonjuor");
  Object.assign(field, { node, handled: true });
  point = { offsetNode: node, offset: 6 };
  answer = () => Promise.resolve(["bonjour"]);
  (await find(field))?.replace("bonjour");
  const [event] = field.events;
  assert.deepEqual([event?.type, event?.init.inputType, event?.init.data], ["beforeinput", "insertReplacementText", "bonjour"]);
  assert.deepEqual({ ...(event?.init.targetRanges[0] as object) }, { startContainer: node, startOffset: 3, endContainer: node, endOffset: 10 });
  assert.deepEqual(typed, []);
});

test("rien n'est remplacé si le texte a changé entre-temps", async () => {
  const field = new FakeField();
  const node = new FakeText("bonjuor");
  field.node = node;
  point = { offsetNode: node, offset: 2 };
  answer = () => Promise.resolve(["bonjour"]);
  const correction = await find(field);
  node.data = "autre texte";
  correction?.replace("bonjour");
  assert.deepEqual(typed, []);
});

test("un champ simple est corrigé, au clic comme au clavier", async () => {
  const field = new FakeInput();
  field.value = "ami recieve";
  answer = () => Promise.resolve(["receive"]);
  point = { offsetNode: field, offset: 6 };
  (await find(field))?.replace("receive");
  assert.deepEqual([field.selectionStart, field.selectionEnd], [4, 11]);

  [field.selectionStart, field.selectionEnd] = [1, 1];
  await find(field, { button: 0, clientX: 0, clientY: 0 } as MouseEvent);
  assert.deepEqual(calls.map(([, args]) => (args as { word: string }).word), ["recieve", "ami"]);
  assert.deepEqual(typed, ["receive"]);
});

test("aucun mot n'est demandé quand il ne faut pas", () => {
  const field = new FakeField();
  const node = new FakeText("un bonjuor");
  field.node = node;
  point = { offsetNode: node, offset: 5 };
  selection = "un bonjuor";
  assert.equal(find(field), null, "plusieurs mots sélectionnés");
  selection = "";
  field.spellcheck = false;
  assert.equal(find(field), null, "vérification désactivée par Discord");
  field.spellcheck = true;
  field.node = null;
  assert.equal(find(field), null, "clic hors du champ");
  assert.deepEqual(calls, []);
});

test("un mot juste, une erreur ou une attente trop longue n'empêchent pas le menu", async () => {
  const field = new FakeField();
  const node = new FakeText("bonjour");
  field.node = node;
  point = { offsetNode: node, offset: 2 };
  assert.equal(await find(field), null);
  answer = () => Promise.resolve([]);
  assert.deepEqual((await find(field))?.suggestions, []);
  answer = () => new Promise(() => {});
  assert.equal(await find(field), null);
  answer = () => Promise.reject(new Error("absente"));
  assert.equal(await find(field), null);
  assert.ok(!JSON.stringify(calls.filter(([command]) => command === "log_problem")).includes("bonjour"), "le mot n'est jamais noté");
});

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { imageName, installContextMenu, menuGroups, opensBrowserPanel, originalImage, type Context } from "../src/context-menu.ts";

const NOTHING: Context = { link: null, image: null, editable: false, secret: false, selection: false };

test("le menu ne propose que ce qui est possible", () => {
  const groups = (change: Partial<Context>) => menuGroups({ ...NOTHING, ...change });
  assert.deepEqual(groups({}), []);
  assert.deepEqual(groups({ selection: true }), [["copy"]]);
  assert.deepEqual(groups({ image: "https://a/b.png", link: "https://a/" }), [
    ["copyImage", "saveImage", "copyImageLink"], ["openLink", "copyLink"],
  ]);
  assert.deepEqual(groups({ link: "http://a/" }), [["copyLink"]]);
  assert.deepEqual(groups({ editable: true }), [["paste"], ["selectAll"]]);
  assert.deepEqual(groups({ editable: true, selection: true }), [["cut", "copy", "paste"], ["selectAll"]]);
  assert.deepEqual(groups({ editable: true, selection: true, secret: true }), [["paste"], ["selectAll"]]);
});

test("l'image d'origine remplace la miniature, sans perdre la signature", () => {
  assert.equal(
    originalImage("https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&format=webp&quality=lossless&width=400&height=300"),
    "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3",
  );
  for (const src of ["https://cdn.discordapp.com/avatars/1/a.webp?size=80", "https://discordapp.net.evil.example/a.png?width=4"]) {
    assert.equal(originalImage(src), src);
  }
});

test("le nom du fichier est sûr et suit le contenu reçu", () => {
  assert.equal(imageName("https://a/photo.png?x=1", "image/webp"), "photo.webp");
  assert.equal(imageName("https://a/mes%20vacances.jpeg", "image/jpeg"), "mes vacances.jpg");
  assert.equal(imageName("https://a/", "image/svg+xml"), "image.svg");
  assert.equal(imageName("https://a/..%5C..%2Fx%3A.png", "image/png"), ".._.._x_.png");
  assert.equal(imageName("https://a/%E0%A4%A.png", "image/png"), "%E0%A4%A.png");
});

test("seuls les raccourcis ouvrant un panneau du moteur web sont retenus", () => {
  const key = (name: string, ctrlKey = false, altKey = false) => opensBrowserPanel({ key: name, ctrlKey, altKey, metaKey: false });
  for (const name of ["p", "P", "f", "g", "s"]) assert.equal(key(name, true), true, name);
  assert.equal(key("F3"), true);
  assert.equal(key("F7"), true);
  for (const name of ["p", "f", "F5", "F12"]) assert.equal(key(name), false, name);
  for (const name of ["b", "i", "u", "c", "v", "r", ","]) assert.equal(key(name, true), false, name);
  assert.equal(key("p", true, true), false);
});

test("Discord décide toujours en premier, même s'il s'inscrit après nous", () => {
  const capture: (() => void)[] = [];
  let bubble: ((event: unknown) => void)[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener: (type: string, listener: never, options?: unknown) => {
        if (type === "contextmenu") (options === true ? capture : bubble).push(listener);
      },
      removeEventListener: (_type: string, listener: never) => { bubble = bubble.filter((other) => other !== listener); },
    },
  });
  installContextMenu();
  const event = { defaultPrevented: false, prevented: 0, preventDefault() { this.prevented += 1; this.defaultPrevented = true; } };
  bubble.push(() => event.preventDefault());

  for (let i = 0; i < 2; i += 1) {
    Object.assign(event, { defaultPrevented: false, prevented: 0 });
    capture.forEach((listener) => listener());
    [...bubble].forEach((listener) => listener(event));
    assert.equal(event.prevented, 1);
    assert.equal(bubble.length, 2);
  }
});

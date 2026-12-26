// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildConstraints, parseChoice } from "../src/screenshare-options.ts";

test("720p à 30 images/s, sans son", () => {
  const result = buildConstraints(
    { video: { width: 3840, height: 2160 } },
    { resolution: "720", fps: 30, audio: false },
  );
  assert.deepEqual(result, {
    video: { height: { ideal: 720, max: 720 }, frameRate: { ideal: 30, max: 30 } },
    audio: false,
    systemAudio: "exclude",
  });
});

test("source : aucune limite de taille, autres contraintes conservées", () => {
  const original = { video: { displaySurface: "monitor", height: 1080 } } as DisplayMediaStreamOptions;
  const result = buildConstraints(original, { resolution: "source", fps: 60, audio: true });
  assert.deepEqual(result, {
    video: { displaySurface: "monitor", frameRate: { ideal: 60, max: 60 } },
    audio: true,
    systemAudio: "include",
  });
});

test("le son garde les contraintes audio de la page", () => {
  const audio = { echoCancellation: false };
  const result = buildConstraints({ video: true, audio }, { resolution: "1080", fps: 15, audio: true });
  assert.deepEqual(result.audio, audio);
});

test("sans options de la page", () => {
  const result = buildConstraints(undefined, { resolution: "1440", fps: 60, audio: true });
  assert.deepEqual(result.video, { height: { ideal: 1440, max: 1440 }, frameRate: { ideal: 60, max: 60 } });
  assert.equal(result.audio, true);
});

test("valeurs inattendues du formulaire remplacées par défaut", () => {
  assert.deepEqual(parseChoice("4k", "144", false), { resolution: "1080", fps: 30, audio: false });
  assert.deepEqual(parseChoice("720", "60", true), { resolution: "720", fps: 60, audio: true });
});

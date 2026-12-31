// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { invokeOxalis, warn } from "./log.ts";

const WAIT_MS = 500;

export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface Correction {
  suggestions: string[];
  replace: (suggestion: string) => void;
}

interface Spot {
  word: Word;
  select: () => boolean;
  accepts: (suggestion: string) => boolean;
}

export function wordAt(text: string, offset: number, language: string): Word | null {
  const segments = new Intl.Segmenter(language || "en", { granularity: "word" }).segment(text);
  for (const index of [offset, offset - 1]) {
    const found = index < 0 ? undefined : segments.containing(index);
    if (found?.isWordLike) return { text: found.segment, start: found.index, end: found.index + found.segment.length };
  }
  return null;
}

function language(): string {
  return document.documentElement.lang;
}

function spotInInput(field: HTMLInputElement | HTMLTextAreaElement, offset: number): Spot | null {
  const word = wordAt(field.value, offset, language());
  return word && {
    word,
    select: () => {
      if (field.value.slice(word.start, word.end) !== word.text) return false;
      field.setSelectionRange(word.start, word.end);
      return true;
    },
    accepts: () => true,
  };
}

function spotInText(field: HTMLElement, node: Text, offset: number): Spot | null {
  const word = wordAt(node.data, offset, language());
  return word && {
    word,
    select: () => {
      if (!node.isConnected || node.data.slice(word.start, word.end) !== word.text) return false;
      getSelection()?.setBaseAndExtent(node, word.start, node, word.end);
      return true;
    },
    accepts: (suggestion) => field.dispatchEvent(new InputEvent("beforeinput", {
      inputType: "insertReplacementText",
      data: suggestion,
      targetRanges: [new StaticRange({ startContainer: node, startOffset: word.start, endContainer: node, endOffset: word.end })],
      bubbles: true,
      cancelable: true,
      composed: true,
    })),
  };
}

function spotAt(event: MouseEvent, field: HTMLElement): Spot | null {
  const point = event.button === 2 ? document.caretPositionFromPoint(event.clientX, event.clientY) : null;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const { selectionStart: start, selectionEnd: end } = field;
    if (start === null || end === null) return null;
    const spot = spotInInput(field, point?.offsetNode === field ? point.offset : start);
    return spot && fits(field.value.slice(start, end), spot);
  }
  const selection = getSelection();
  const node = event.button === 2 ? point?.offsetNode : selection?.focusNode;
  if (!(node instanceof Text) || !field.contains(node)) return null;
  const spot = spotInText(field, node, (event.button === 2 ? point?.offset : selection?.focusOffset) ?? 0);
  return spot && fits(selection?.toString() ?? "", spot);
}

function fits(selected: string, spot: Spot): Spot | null {
  return selected === "" || selected.trim() === spot.word.text ? spot : null;
}

async function ask(word: string): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const languages = [...new Set([language(), ...navigator.languages])].filter(Boolean);
    const answer = await Promise.race([
      invokeOxalis("check_spelling", { word, languages }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); }),
    ]);
    return Array.isArray(answer) ? answer.filter((item) => typeof item === "string") : null;
  } catch (error) {
    warn("corrections indisponibles", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function findCorrection(event: MouseEvent, field: HTMLElement): Promise<Correction | null> | null {
  const spot = field.spellcheck ? spotAt(event, field) : null;
  if (!spot) return null;
  return ask(spot.word.text).then((suggestions) => suggestions && {
    suggestions,
    replace: (suggestion) => {
      field.focus({ preventScroll: true });
      if (spot.select() && spot.accepts(suggestion)) document.execCommand("insertText", false, suggestion);
    },
  });
}

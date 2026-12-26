// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export interface Replacement {
  pattern: string;
  replace: string;
  global?: boolean;
}

export interface Patch {
  plugin: string;
  find: string;
  replacements: Replacement[];
}

export type PatchStatus =
  | { status: "applied"; module: string }
  | { status: "not_found" }
  | { status: "ambiguous"; modules: string[] }
  | { status: "replacement_failed"; module: string }
  | { status: "invalid"; reason: string };

export type PatchReport = { plugin: string; find: string } & PatchStatus;

export interface Outcome {
  reports: PatchReport[];
  patched: Record<string, string>;
}

export const MAX_GROUPS = 9;

type Piece = string | number;

interface CompiledReplacement {
  search: RegExp;
  replace: RegExp;
  groups: number;
  template: Piece[];
}

class PatchError extends Error {}

const isHex = (c: string | undefined): boolean => c !== undefined && /^[0-9a-fA-F]$/.test(c);
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";
const isAsciiPunct = (c: string): boolean => /^[!-\/:-@\[-`{-~]$/.test(c);

function checkPortable(pattern: string): void {
  const chars = Array.from(pattern);
  const hex = (from: number, count: number): boolean => {
    for (let j = from; j < from + count; j++) if (!isHex(chars[j])) return false;
    return true;
  };
  let inClass = false;
  let i = 0;

  while (i < chars.length) {
    const c = chars[i]!;
    const next = chars[i + 1];

    if (c === "\\") {
      if (next === undefined) throw new PatchError("barre oblique inverse en fin de motif");
      if ("dDwWsSnrtfv".includes(next)) {
      } else if ((next === "b" || next === "B") && !inClass) {
      } else if (next === "x") {
        if (!hex(i + 2, 2)) throw new PatchError("`\\x` doit être suivi de 2 chiffres hexadécimaux");
        i += 2;
      } else if (next === "u") {
 if (!hex(i + 2, 4)) throw new PatchError("`\\u` doit être suivi de 4 chiffres hexadécimaux");
        i += 4;
      } else if (next === "<" || next === ">") {
        throw new PatchError(`échappement \`\\${next}\` ambigu`);
      } else if (!isAsciiPunct(next)) {
        throw new PatchError(`échappement \`\\${next}\` non pris en charge`);
      }
      i += 2;
      continue;
    }

    if (inClass) {
      if (c === "[") throw new PatchError("`[` doit être échappé dans une classe");
      if (c === "]") inClass = false;
      else if ((c === "&" || c === "-" || c === "~") && next === c) {
 throw new PatchError(`\`${c}${c}\` interdit dans une classe`);
      }
      i += 1;
      continue;
    }

    if (c === "[") {
      inClass = true;
      let j = i + 1;
      if (chars[j] === "^") j += 1;
      if (chars[j] === "]") throw new PatchError("une classe ne peut pas commencer par `]`");
      i = j;
      continue;
    }
    if (c === "(" && next === "?") {
      const k = chars[i + 2];
      const ok = k === ":" || (k === "<" && chars[i + 3] !== "=" && chars[i + 3] !== "!");
      if (!ok) throw new PatchError("seuls `(?:…)` et `(?<nom>…)` sont autorisés");
    } else if (c === "{") {
      let j = i + 1;
      const start = j;
      while (isDigit(chars[j])) j += 1;
      if (j === start) throw new PatchError("`{` doit être échappé (`\\{`) hors quantificateur");
      if (chars[j] === ",") {
 j += 1;
        while (isDigit(chars[j])) j += 1;
      }
      if (chars[j] !== "}") throw new PatchError("quantificateur `{…}` mal formé");
      i = j + 1;
      continue;
    } else if (c === "}") {
      throw new PatchError("`}` doit être échappé (`\\}`)");
    }
    i += 1;
  }

  if (inClass) throw new PatchError("classe `[…]` non fermée");
}

function parseTemplate(template: string, groups: number): Piece[] {
  const pieces: Piece[] = [];
  let text = "";
  const chars = Array.from(template);

  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (c !== "$") {
      text += c;
      continue;
    }
    const n = chars[++i];
    let group: number;
    if (n === "$") {
      text += "$";
      continue;
    } else if (n === "&") {
      group = 0;
    } else if (n !== undefined && n >= "1" && n <= "9") {
      group = Number(n);
    } else if (n === undefined) {
      throw new PatchError("`$` final : écrire `$$` pour un dollar");
    } else {
      throw new PatchError(`séquence \`$${n}\` inconnue (autorisées : $1 à $9, $&, $$)`);
    }
    if (group > groups) {
      throw new PatchError(`\`$${group}\` mais le motif n'a que ${groups} groupe(s)`);
    }
    if (text) {
      pieces.push(text);
      text = "";
    }
    pieces.push(group);
  }
  if (text) pieces.push(text);
  return pieces;
}

function compile(patch: Patch): CompiledReplacement[] {
  if (!patch.find) throw new PatchError("le texte `find` est vide");
  if (patch.replacements.length === 0) throw new PatchError("aucun remplacement défini");

  return patch.replacements.map((r, index) => {
    const position = index + 1;
    try {
      checkPortable(r.pattern);
      let search: RegExp;
      try {
        search = new RegExp(r.pattern);
      } catch (e) {
        throw new PatchError(`motif invalide (${(e as Error).message})`);
      }
      const groups = new RegExp(`(?:${r.pattern})|`).exec("")!.length - 1;
      if (groups > MAX_GROUPS) {
        throw new PatchError(`${groups} groupes de capture, maximum ${MAX_GROUPS}`);
      }
      const template = parseTemplate(r.replace, groups);
      const replace = new RegExp(r.pattern, r.global ? "g" : "");
      return { search, replace, groups, template };
    } catch (e) {
      throw new PatchError(`remplacement n°${position} : ${(e as Error).message}`);
    }
  });
}

function apply(source: string, replacements: CompiledReplacement[]): string | null {
  let current = source;
  for (const r of replacements) {
    if (current.search(r.search) === -1) return null;
    r.replace.lastIndex = 0;
    current = current.replace(r.replace, (...args: unknown[]) => {
      let out = "";
      for (const piece of r.template) {
        if (typeof piece === "string") out += piece;
        else out += (args[piece] as string | undefined) ?? "";
      }
      return out;
    });
  }
  return current;
}

export function validate(patch: Patch): string | null {
  try {
    compile(patch);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function runPatches(patches: Patch[], modules: [string, string][]): Outcome {
  const outcome: Outcome = { reports: [], patched: {} };

  for (const patch of patches) {
    let status: PatchStatus;
    let compiled: CompiledReplacement[] | null = null;
    try {
      compiled = compile(patch);
    } catch (e) {
      status = { status: "invalid", reason: (e as Error).message };
    }

    if (compiled) {
      const hits = modules.filter(([, src]) => src.includes(patch.find));
      if (hits.length === 0) {
        status = { status: "not_found" };
      } else if (hits.length > 1) {
 status = { status: "ambiguous", modules: hits.map(([id]) => id) };
      } else {
        const [id, original] = hits[0]!;
        const current = Object.hasOwn(outcome.patched, id) ? outcome.patched[id]! : original;
 const result = apply(current, compiled);
 if (result === null) {
   status = { status: "replacement_failed", module: id };
        } else {
   outcome.patched[id] = result;
   status = { status: "applied", module: id };
 }
      }
    }

    outcome.reports.push({ plugin: patch.plugin, find: patch.find, ...status! });
  }
  return outcome;
}

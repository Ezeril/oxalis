// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const APP = "oxalis-desktop";

const metadata = JSON.parse(execFileSync(
  "cargo",
  ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-msvc"],
  { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 },
));
const packages = new Map(metadata.packages.map((item) => [item.id, item]));
const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));

const used = new Set();
const queue = [metadata.packages.find((item) => item.name === APP).id];
while (queue.length) {
  const id = queue.pop();
  if (used.has(id)) continue;
  used.add(id);
  for (const dep of nodes.get(id).deps) {
    if (dep.dep_kinds.some((kind) => kind.kind === null)) queue.push(dep.pkg);
  }
}

function texts(item) {
  const folder = dirname(item.manifest_path);
  const files = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const mit = files.filter((name) => /mit/i.test(name));
  const kept = mit.length && !/\bAND\b/.test(item.license ?? "") ? mit : files;
  return kept.map((name) => readFileSync(join(folder, name), "utf8").replaceAll("\r\n", "\n").trim()).filter(Boolean);
}

const third = [...used].map((id) => packages.get(id)).filter((item) => item.source)
  .sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
const groups = new Map();
const bare = [];
const own = new Map(third.map((item) => [item.id, texts(item)]));
function borrowed(item) {
  const source = third.find((other) => own.get(other.id).length && other.license === item.license
    && (other.repository === item.repository || item.license === "MPL-2.0"));
  if (source) return own.get(source.id);
  if (item.license !== "MIT") return [];
  const permission = [...own.values()].flat().find((text) => /^Permission is hereby granted/m.test(text));
  return [`MIT License\n\nCopyright (c) ${item.authors.map((name) => name.replace(/\s*<[^>]*>/, "")).join(", ")}\n\n${permission.slice(permission.search(/^Permission is hereby granted/m))}`];
}
for (const item of third) {
  const found = own.get(item.id).length ? own.get(item.id) : borrowed(item);
  if (!found.length) bare.push(item.name);
  for (const text of found) groups.set(text, [...(groups.get(text) ?? []), `${item.name} ${item.version}`]);
}

const line = "=".repeat(78);
const list = third.map((item) => [
  `${item.name} ${item.version} (${item.license ?? "see below"})`,
  item.authors.length ? `  ${item.authors.map((name) => name.replace(/\s*<[^>]*>/, "")).join(", ")}` : null,
  `  ${item.repository ?? `https://crates.io/crates/${item.name}`}`,
].filter(Boolean).join("\n"));
const output = [
  "Oxalis includes the open source components listed below, under their own licenses.",
  "Their source code is available at the address given for each one.",
  "",
  list.join("\n"),
  ...[...groups].map(([text, names]) => `\n${line}\n${names.join(", ")}\n${line}\n\n${text}`),
  "",
].join("\n");
writeFileSync(join(ROOT, "THIRD-PARTY.txt"), output);
console.log(`${third.length} composants, ${groups.size} textes de licence.`);
if (bare.length) {
  console.error(`Sans texte de licence : ${bare.join(", ")}`);
  process.exit(1);
}

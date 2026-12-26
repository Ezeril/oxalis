// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [crate, file, start, end] = process.argv.slice(2);
const meta = JSON.parse(execSync("cargo metadata --format-version 1 --offline", { maxBuffer: 1 << 30 }));
const pkg = meta.packages.find((p) => p.name === crate);
if (!pkg) {
  console.error(`dépendance « ${crate} » introuvable`);
  process.exit(1);
}
const lines = readFileSync(join(dirname(pkg.manifest_path), "src", file), "utf8").split("\n");
const from = Number(start);
lines.slice(from - 1, Number(end)).forEach((l, i) => console.log(`${from + i}: ${l}`));

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { execSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const [crate, pattern] = process.argv.slice(2);
if (!crate || !pattern) {
  console.error("Usage : node tools/find-in-dep.mjs <crate> <regex>");
  process.exit(2);
}

const meta = JSON.parse(execSync("cargo metadata --format-version 1", { maxBuffer: 1 << 30 }));
const pkg = meta.packages.find((p) => p.name === crate);
if (!pkg) {
  console.error(`dépendance « ${crate} » introuvable`);
  process.exit(1);
}

const root = join(dirname(pkg.manifest_path), "src");
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
const re = new RegExp(pattern);

console.log(`${crate} ${pkg.version}`);
for (const file of walk(root).filter((f) => f.endsWith(".rs"))) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (re.test(line)) console.log(`${relative(root, file)}:${i + 1}: ${line.trim()}`);
    });
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function fail(message) {
  console.error(`release : ${message}`);
  process.exit(1);
}

function version() {
  const cargo = readFileSync(new URL("../Cargo.toml", import.meta.url), "utf8");
  const section = cargo.split(/^\[/m).find((part) => part.startsWith("workspace.package]"));
  return section?.match(/^version\s*=\s*"(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)"/m)?.[1]
    ?? fail("version introuvable dans [workspace.package] de Cargo.toml");
}

function config(releases, output) {
  const pubkey = process.env.OXALIS_UPDATE_PUBKEY?.trim();
  if (!pubkey) fail("la variable OXALIS_UPDATE_PUBKEY (clé publique) est vide");
  const decoded = Buffer.from(pubkey, "base64").toString("utf8");
  if (!/^untrusted comment: .*public key/i.test(decoded)) fail("OXALIS_UPDATE_PUBKEY n'est pas une clé publique : copie le contenu du fichier .key.pub");
  writeFileSync(output, JSON.stringify({
    bundle: { createUpdaterArtifacts: true, homepage: releases.replace(/\/releases$/, "") },
    plugins: { updater: { pubkey, endpoints: [`${releases}/latest/download/latest.json`] } },
  }, null, 2));
}

function manifest(releases, folder) {
  const current = version();
  const installers = readdirSync(folder).filter((name) => name.endsWith(`_${current}_x64-setup.exe`));
  if (installers.length !== 1) fail(`un seul installeur ${current} attendu dans ${folder}, ${installers.length} trouvé(s)`);
  const [name] = installers;
  writeFileSync(join(folder, "latest.json"), JSON.stringify({
    version: current,
    pub_date: new Date().toISOString(),
    platforms: {
      "windows-x86_64": {
        signature: readFileSync(join(folder, `${name}.sig`), "utf8").trim(),
        url: `${releases}/download/v${current}/${encodeURIComponent(name)}`,
      },
    },
  }, null, 2));
}

const [command, releases, path] = process.argv.slice(2);
if (command === "version") console.log(version());
else if (command === "config" && releases && path) config(releases, path);
else if (command === "manifest" && releases && path) manifest(releases, path);
else fail("commande attendue : version, config ou manifest");

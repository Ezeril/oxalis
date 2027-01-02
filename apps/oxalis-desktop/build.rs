// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::path::Path;

fn main() {
    let runner = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../runner/dist/oxalis-runner.js");
    println!("cargo:rerun-if-changed={}", runner.display());
    if !runner.exists() {
        panic!(
            "exécutant introuvable : {}\nLance `npm ci` puis `npm run build` dans le dossier `runner/` avant de compiler l'application.",
            runner.display()
        );
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "check_spelling",
            "check_update",
            "current_game",
            "get_config",
            "get_library",
            "get_plugins",
            "get_report",
            "install_plugin",
            "install_update",
            "log_problem",
            "open_plugins_folder",
            "open_quests",
            "remove_plugin",
            "restart_app",
            "save_config",
            "shared_activities",
            "take_problem",
        ]),
    ))
    .expect("échec de génération de l'ACL Tauri");
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Runtime, WebviewWindow};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);

static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize)]
pub struct UpdateView {
    supported: bool,
    version: Option<String>,
}

fn is_supported(config: Option<&serde_json::Value>) -> bool {
    config.is_some_and(|updater| {
        let key = updater["pubkey"].as_str().unwrap_or_default();
        let endpoints = updater["endpoints"].as_array();
        !key.is_empty() && endpoints.is_some_and(|list| !list.is_empty())
    })
}

fn supported<R: Runtime>(app: &AppHandle<R>) -> bool {
    is_supported(app.config().plugins.0.get("updater"))
}

async fn find<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, String> {
    let handle = app.clone();
    app.updater_builder()
        .timeout(CHECK_TIMEOUT)
        .on_before_exit(move || {
            crate::stop_plugins(&handle);
            handle.cleanup_before_exit();
        })
        .build()
        .map_err(crate::command_error)?
        .check()
        .await
        .map_err(crate::command_error)
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateView, String> {
    if !supported(&app) {
        return Ok(UpdateView {
            supported: false,
            version: None,
        });
    }
    let update = find(&app).await?;
    Ok(UpdateView {
        supported: true,
        version: update.map(|update| update.version),
    })
}

fn percent(received: u64, total: Option<u64>) -> Option<u64> {
    let total = total.filter(|total| *total > 0)?;
    Some((received.saturating_mul(100) / total).min(100))
}

async fn install(app: &AppHandle, window: &WebviewWindow) -> Result<(), String> {
    if !supported(app) {
        return Err("mises à jour absentes de cette version".to_owned());
    }
    let mut update = find(app)
        .await?
        .ok_or_else(|| "aucune version plus récente".to_owned())?;
    if update.download_url.scheme() != "https" && !cfg!(debug_assertions) {
        return Err("adresse de téléchargement non sécurisée".to_owned());
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);

    let (mut received, mut shown) = (0u64, None);
    update
        .download_and_install(
            |size, total| {
                received += size as u64;
                let now = percent(received, total);
                if now != shown {
                    shown = now;
                    let detail = serde_json::json!({ "detail": now });
                    let _ = window.eval(format!(
                        "window.dispatchEvent(new CustomEvent('oxalis:update', {detail}))"
                    ));
                }
            },
            || {},
        )
        .await
        .map_err(crate::command_error)
}

#[tauri::command]
pub async fn install_update(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    if INSTALLING.swap(true, Ordering::AcqRel) {
        return Err("mise à jour déjà en cours".to_owned());
    }
    let result = install(&app, &window).await;
    INSTALLING.store(false, Ordering::Release);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_build_without_address_or_key_never_checks() {
        for config in [
            json!({ "pubkey": "", "endpoints": [] }),
            json!({ "pubkey": "cle", "endpoints": [] }),
            json!({ "pubkey": "", "endpoints": ["https://exemple.test/latest.json"] }),
            json!({}),
        ] {
            assert!(!is_supported(Some(&config)), "{config}");
        }
        assert!(!is_supported(None));
        assert!(is_supported(Some(&json!({
            "pubkey": "cle",
            "endpoints": ["https://exemple.test/latest.json"]
        }))));
    }

    #[test]
    fn committed_config_is_neutral_and_strict() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &config["plugins"]["updater"];
        assert!(!is_supported(Some(updater)));
        assert_eq!(updater["requireSignedVersion"], true);
        for option in [
            "dangerousInsecureTransportProtocol",
            "dangerousAcceptInvalidCerts",
            "dangerousAcceptInvalidHostnames",
            "allowDowngrades",
        ] {
            assert!(updater.get(option).is_none(), "{option}");
        }
    }

    #[test]
    fn progress_stays_between_0_and_100() {
        assert_eq!(percent(50, Some(200)), Some(25));
        assert_eq!(percent(300, Some(200)), Some(100));
        assert_eq!(percent(50, Some(0)), None);
        assert_eq!(percent(50, None), None);
    }
}

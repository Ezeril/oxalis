// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use oxalis_config::GeneralConfig;
use oxalis_core::PluginAssets;
use oxalis_core::api::{SettingKind, SettingValue};
use oxalis_patch::Patch;
use serde::Serialize;
use tauri::Url;

pub const ALLOWED_HOSTS: &[&str] = &["discord.com", "ptb.discord.com", "canary.discord.com"];

#[derive(Debug, thiserror::Error)]
pub enum BootError {
    #[error("adresse du client invalide « {0} »")]
    InvalidUrl(String),
    #[error(
        "adresse du client refusée « {0} » : seul HTTPS vers discord.com, ptb.discord.com \
         ou canary.discord.com est autorisé"
    )]
    ForbiddenUrl(String),
    #[error("préparation du script de démarrage impossible : {0}")]
    Json(#[from] serde_json::Error),
}

pub fn is_allowed_url(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

pub fn client_url(raw: &str) -> Result<Url, BootError> {
    let url = Url::parse(raw).map_err(|_| BootError::InvalidUrl(raw.to_owned()))?;
    if is_allowed_url(&url) {
        Ok(url)
    } else {
        Err(BootError::ForbiddenUrl(raw.to_owned()))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Features {
    pub custom_titlebar: bool,
    pub screen_share_picker: bool,
}

impl Features {
    pub fn from_config(general: &GeneralConfig) -> Self {
        Self {
            custom_titlebar: general.custom_titlebar,
            screen_share_picker: general.screen_share_picker,
        }
    }
}

#[derive(Serialize)]
struct Assets<'a> {
    id: &'a str,
    style: Option<&'a str>,
    script: Option<&'a str>,
    settings: Vec<SettingState<'a>>,
}

#[derive(Serialize)]
struct SettingState<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    kind: SettingKind,
    value: &'a SettingValue,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Boot<'a> {
    version: &'a str,
    safe_mode: bool,
    features: Features,
    patches: &'a [Patch],
    plugins: Vec<Assets<'a>>,
}

pub fn init_script(
    runner_js: &str,
    patches: &[Patch],
    plugins: &[PluginAssets],
    safe_mode: bool,
    features: Features,
) -> Result<String, BootError> {
    let boot = serde_json::to_string(&Boot {
        version: env!("CARGO_PKG_VERSION"),
        safe_mode,
        features,
        patches,
        plugins: plugins
            .iter()
            .map(|plugin| Assets {
                id: &plugin.id,
                style: plugin.style.as_deref(),
                script: plugin.script.as_deref(),
                settings: plugin
                    .settings
                    .iter()
                    .map(|(setting, value)| SettingState {
                        id: &setting.id,
                        kind: setting.kind,
                        value,
                    })
                    .collect(),
            })
            .collect(),
    })?;
    Ok(format!(
        "(() => {{\n{runner_js}\n;OxalisRunner.start({boot});\n}})();\n//# sourceURL=oxalis-runner.js\n"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxalis_core::api::Setting;

    #[test]
    fn official_urls_are_allowed() {
        for ok in [
            "https://discord.com/app",
            "https://ptb.discord.com/app",
            "https://canary.discord.com/channels/@me",
        ] {
            assert!(client_url(ok).is_ok(), "{ok}");
        }
    }

    #[test]
    fn other_urls_are_refused() {
        for bad in [
            "http://discord.com/app",
            "https://discord.com.evil.example/app",
            "https://evil.example/?discord.com",
            "https://user@discord.com/app",
            "https://discord.com:8443/app",
            "file:///C:/x.html",
            "pas une url",
        ] {
            assert!(client_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn init_script_embeds_boot_data() {
        let patches = vec![Patch::new("a").replace("a", "b")];
        let features = Features {
            custom_titlebar: true,
            screen_share_picker: false,
        };
        let plugins = [PluginAssets {
            id: "demo".to_owned(),
            style: None,
            script: Some("alert(\"a\")\n// fin".to_owned()),
            settings: vec![(
                Setting {
                    id: "couleur".to_owned(),
                    kind: SettingKind::Color,
                    label: "Couleur".to_owned(),
                    default: SettingValue::Text("#a78bfa".to_owned()),
                },
                SettingValue::Text("#00ccff".to_owned()),
            )],
        }];
        let runner = "var OxalisRunner={start(){}};";
        let script = init_script(runner, &patches, &plugins, true, features).unwrap();
        assert!(script.starts_with("(() => {"));
        assert!(script.contains("\"safeMode\":true"));
        assert!(script.contains("\"customTitlebar\":true"));
        assert!(script.contains("\"screenSharePicker\":false"));
        assert!(script.contains("\"find\":\"a\""));
        assert!(script.contains(r##"{"id":"demo","style":null,"script":"alert(\"a\")\n// fin","settings":[{"id":"couleur","type":"color","value":"#00ccff"}]}"##));
    }
}

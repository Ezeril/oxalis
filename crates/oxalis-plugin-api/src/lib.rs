// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use serde::{Deserialize, Serialize};

pub use oxalis_patch::{Patch, Replacement};
pub use semver;

pub const API_VERSION: semver::Version = semver::Version::new(0, 1, 0);

pub fn current_api_requirement() -> semver::VersionReq {
    semver::VersionReq {
        comparators: vec![semver::Comparator {
            op: semver::Op::Caret,
            major: API_VERSION.major,
            minor: Some(API_VERSION.minor),
            patch: None,
            pre: semver::Prerelease::EMPTY,
        }],
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum Permission {
    ClientPatches,
    Styles,
    Scripts,
    Storage,
    Notifications,
    Clipboard,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Author {
    pub name: String,
    pub discord: Option<String>,
}

impl Author {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            discord: None,
        }
    }

    #[must_use]
    pub fn discord(mut self, id: impl Into<String>) -> Self {
        self.discord = Some(id.into());
        self
    }
}

pub fn is_valid_discord_id(id: &str) -> bool {
    (17..=20).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SettingKind {
    Color,
    Toggle,
    Text,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    untagged,
    expecting = "`default` attend du texte entre guillemets, true ou false"
)]
pub enum SettingValue {
    Toggle(bool),
    Text(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Setting {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: SettingKind,
    pub label: String,
    pub default: SettingValue,
}

const MAX_SETTINGS: usize = 20;
const MAX_LABEL_CHARS: usize = 80;
const MAX_TEXT_CHARS: usize = 500;

fn is_color(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|digits| digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit()))
}

impl Setting {
    pub fn accepts(&self, value: &SettingValue) -> bool {
        match (self.kind, value) {
            (SettingKind::Color, SettingValue::Text(text)) => is_color(text),
            (SettingKind::Text, SettingValue::Text(text)) => text.chars().count() <= MAX_TEXT_CHARS,
            (SettingKind::Toggle, SettingValue::Toggle(_)) => true,
            _ => false,
        }
    }

    pub fn value(&self, saved: Option<&toml::Table>) -> SettingValue {
        let saved = match saved.and_then(|table| table.get(&self.id)) {
            Some(toml::Value::Boolean(on)) => Some(SettingValue::Toggle(*on)),
            Some(toml::Value::String(text)) => Some(SettingValue::Text(text.clone())),
            _ => None,
        };
        saved
            .filter(|value| self.accepts(value))
            .unwrap_or_else(|| self.default.clone())
    }

    fn problem(&self) -> Option<&'static str> {
        if !is_valid_plugin_id(&self.id) {
            return Some("l'identifiant doit être en minuscules, chiffres et tirets");
        }
        if self.label.trim().is_empty() || self.label.chars().count() > MAX_LABEL_CHARS {
            return Some("`label` doit contenir de 1 à 80 caractères");
        }
        if !self.accepts(&self.default) {
            return Some(match self.kind {
                SettingKind::Color => "`default` doit être une couleur comme \"#a78bfa\"",
                SettingKind::Toggle => "`default` doit être true ou false",
                SettingKind::Text => "`default` doit être un texte de 500 caractères au plus",
            });
        }
        None
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub authors: Vec<Author>,
    pub version: semver::Version,
    pub api: semver::VersionReq,
    pub dependencies: Vec<String>,
    pub permissions: Vec<Permission>,
    pub settings: Vec<Setting>,
    pub required: bool,
    pub enabled_by_default: bool,
}

impl PluginManifest {
    pub fn new(id: impl Into<String>, name: impl Into<String>, version: semver::Version) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            description: String::new(),
            authors: Vec::new(),
            version,
            api: current_api_requirement(),
            dependencies: Vec::new(),
            permissions: Vec::new(),
            settings: Vec::new(),
            required: false,
            enabled_by_default: false,
        }
    }

    #[must_use]
    pub fn description(mut self, text: impl Into<String>) -> Self {
        self.description = text.into();
        self
    }

    #[must_use]
    pub fn author(mut self, author: Author) -> Self {
        self.authors.push(author);
        self
    }

    #[must_use]
    pub fn api(mut self, requirement: semver::VersionReq) -> Self {
        self.api = requirement;
        self
    }

    #[must_use]
    pub fn depends_on(mut self, id: impl Into<String>) -> Self {
        self.dependencies.push(id.into());
        self
    }

    #[must_use]
    pub fn permission(mut self, permission: Permission) -> Self {
        if !self.permissions.contains(&permission) {
            self.permissions.push(permission);
        }
        self
    }

    #[must_use]
    pub fn setting(mut self, setting: Setting) -> Self {
        self.settings.push(setting);
        self
    }

    #[must_use]
    pub fn required(mut self) -> Self {
        self.required = true;
        self
    }

    #[must_use]
    pub fn enabled_by_default(mut self, enabled: bool) -> Self {
        self.enabled_by_default = enabled;
        self
    }

    pub fn has_permission(&self, permission: Permission) -> bool {
        self.permissions.contains(&permission)
    }

    pub fn validate(&self) -> Result<(), ManifestError> {
        if !is_valid_plugin_id(&self.id) {
            return Err(ManifestError::InvalidId(self.id.clone()));
        }
        if !self.api.matches(&API_VERSION) {
            return Err(ManifestError::IncompatibleApi {
                id: self.id.clone(),
                required: self.api.clone(),
            });
        }
        for dep in &self.dependencies {
            if dep == &self.id {
                return Err(ManifestError::SelfDependency(self.id.clone()));
            }
            if !is_valid_plugin_id(dep) {
                return Err(ManifestError::InvalidDependency(
                    self.id.clone(),
                    dep.clone(),
                ));
            }
        }
        if self.settings.len() > MAX_SETTINGS {
            return Err(ManifestError::TooManySettings(self.id.clone()));
        }
        for (index, setting) in self.settings.iter().enumerate() {
            let repeated = self.settings[..index]
                .iter()
                .any(|other| other.id == setting.id);
            let problem = if repeated {
                Some("un autre réglage a déjà cet identifiant")
            } else {
                setting.problem()
            };
            if let Some(reason) = problem {
                return Err(ManifestError::InvalidSetting(setting.id.clone(), reason));
            }
        }
        Ok(())
    }
}

pub fn is_valid_plugin_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_lowercase()
        && bytes[bytes.len() - 1] != b'-'
        && !id.contains("--")
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ManifestError {
    #[error("identifiant de plugin invalide « {0} » (attendu : minuscules, chiffres et tirets)")]
    InvalidId(String),
    #[error("le plugin « {id} » vise l'API {required}, incompatible avec l'API {api}", api = API_VERSION)]
    IncompatibleApi {
        id: String,
        required: semver::VersionReq,
    },
    #[error("le plugin « {0} » dépend de lui-même")]
    SelfDependency(String),
    #[error("le plugin « {0} » déclare une dépendance invalide « {1} »")]
    InvalidDependency(String, String),
    #[error("le plugin « {0} » déclare plus de 20 réglages")]
    TooManySettings(String),
    #[error("réglage « {0} » : {1}")]
    InvalidSetting(String, &'static str),
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct PluginError(pub String);

impl PluginError {
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

#[derive(Debug)]
pub struct PluginContext<'a> {
    settings: &'a toml::Table,
}

impl<'a> PluginContext<'a> {
    pub fn new(settings: &'a toml::Table) -> Self {
        Self { settings }
    }

    pub fn settings(&self) -> &toml::Table {
        self.settings
    }
}

pub trait Plugin: Send {
    fn manifest(&self) -> &PluginManifest;

    fn patches(&self) -> Vec<Patch> {
        Vec::new()
    }

    fn style(&self) -> Option<&str> {
        None
    }

    fn script(&self) -> Option<&str> {
        None
    }

    fn start(&mut self, _ctx: &PluginContext<'_>) -> Result<(), PluginError> {
        Ok(())
    }

    fn stop(&mut self) -> Result<(), PluginError> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_ids() {
        for ok in ["a", "message-logger", "x2", "a-b-c"] {
            assert!(is_valid_plugin_id(ok), "{ok}");
        }
        for bad in ["", "A", "1abc", "a--b", "a-", "a_b", "é", &"a".repeat(65)] {
            assert!(!is_valid_plugin_id(bad), "{bad}");
        }
    }

    #[test]
    fn discord_ids() {
        assert!(is_valid_discord_id("638010023087177729"));
        for bad in ["", "123", "63801002308717772a", "638010023087177729/.."] {
            assert!(!is_valid_discord_id(bad), "{bad}");
        }
    }

    #[test]
    fn default_manifest_is_valid() {
        let m = PluginManifest::new("demo", "Démo", semver::Version::new(1, 0, 0));
        assert_eq!(m.validate(), Ok(()));
    }

    #[test]
    fn incompatible_api_is_refused() {
        let m = PluginManifest::new("demo", "Démo", semver::Version::new(1, 0, 0))
            .api(semver::VersionReq::parse("^9").unwrap());
        assert!(matches!(
            m.validate(),
            Err(ManifestError::IncompatibleApi { .. })
        ));
    }

    fn setting(id: &str, kind: SettingKind, default: SettingValue) -> Setting {
        Setting {
            id: id.to_owned(),
            kind,
            label: "Réglage".to_owned(),
            default,
        }
    }

    fn text(value: &str) -> SettingValue {
        SettingValue::Text(value.to_owned())
    }

    #[test]
    fn settings_are_checked() {
        let check = |settings: Vec<Setting>| {
            settings
                .into_iter()
                .fold(
                    PluginManifest::new("demo", "Démo", semver::Version::new(1, 0, 0)),
                    PluginManifest::setting,
                )
                .validate()
        };
        let color = || setting("couleur", SettingKind::Color, text("#A78bfa"));
        let toggle = setting("gras", SettingKind::Toggle, SettingValue::Toggle(true));
        assert_eq!(
            check(vec![
                color(),
                toggle,
                setting("mot", SettingKind::Text, text(""))
            ]),
            Ok(())
        );
        for bad in [
            vec![color(), color()],
            vec![setting("Couleur", SettingKind::Color, text("#a78bfa"))],
            vec![setting("c", SettingKind::Color, text("#fff"))],
            vec![setting("c", SettingKind::Color, text("#a78bf;"))],
            vec![setting("c", SettingKind::Color, SettingValue::Toggle(true))],
            vec![setting("c", SettingKind::Toggle, text("true"))],
            vec![setting("c", SettingKind::Text, text(&"é".repeat(501)))],
            vec![Setting {
                label: " ".to_owned(),
                ..color()
            }],
        ] {
            assert!(
                matches!(check(bad.clone()), Err(ManifestError::InvalidSetting(..))),
                "{bad:?}"
            );
        }
        let many = (0..21)
            .map(|n| setting(&format!("r{n}"), SettingKind::Text, text("")))
            .collect();
        assert_eq!(
            check(many),
            Err(ManifestError::TooManySettings("demo".into()))
        );
    }

    #[test]
    fn unusable_saved_values_fall_back_to_the_default() {
        let color = setting("couleur", SettingKind::Color, text("#a78bfa"));
        let saved: toml::Table = "couleur = \"#00ccff\"".parse().unwrap();
        assert_eq!(color.value(Some(&saved)), text("#00ccff"));
        assert_eq!(color.value(None), text("#a78bfa"));
        for bad in [
            "couleur = \"red\"",
            "couleur = true",
            "couleur = 3",
            "autre = 1",
        ] {
            let saved: toml::Table = bad.parse().unwrap();
            assert_eq!(color.value(Some(&saved)), text("#a78bfa"), "{bad}");
        }
    }

    #[test]
    fn self_dependency_is_refused() {
        let m =
            PluginManifest::new("demo", "Démo", semver::Version::new(1, 0, 0)).depends_on("demo");
        assert_eq!(
            m.validate(),
            Err(ManifestError::SelfDependency("demo".into()))
        );
    }
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const CURRENT_SCHEMA: u32 = 1;

pub const CONFIG_FILE_NAME: &str = "oxalis.toml";

pub const DEFAULT_CLIENT_URL: &str = "https://discord.com/app";

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("accès impossible à {path} : {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("configuration invalide dans {path} : {source}")]
    Parse {
        path: PathBuf,
        #[source]
        source: Box<toml::de::Error>,
    },
    #[error("sérialisation de la configuration impossible : {0}")]
    Serialize(#[from] toml::ser::Error),
    #[error(
        "la configuration utilise le schéma v{found}, plus récent que celui pris en charge \
  (v{supported}) ; mets Oxalis à jour"
    )]
    SchemaTooNew { found: u32, supported: u32 },
    #[error("le champ `schema_version` doit être un entier positif")]
    InvalidSchemaVersion,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub schema_version: u32,
    pub general: GeneralConfig,
    pub plugins: BTreeMap<String, PluginConfig>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_SCHEMA,
            general: GeneralConfig::default(),
            plugins: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct GeneralConfig {
    pub client_url: String,
    pub safe_mode: bool,
    pub start_minimized: bool,
    pub custom_titlebar: bool,
    pub screen_share_picker: bool,
    pub taskbar_badge: bool,
    pub taskbar_flash: bool,
    pub always_on_top: bool,
    pub blur_inactive: bool,
    pub night_filter: bool,
    pub title_clock: bool,
}

impl Default for GeneralConfig {
    fn default() -> Self {
        Self {
            client_url: DEFAULT_CLIENT_URL.to_owned(),
            safe_mode: false,
            start_minimized: false,
            custom_titlebar: true,
            screen_share_picker: true,
            taskbar_badge: true,
            taskbar_flash: true,
            always_on_top: false,
            blur_inactive: false,
            night_filter: false,
            title_clock: false,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PluginConfig {
    pub enabled: bool,
    pub settings: toml::Table,
}

impl Config {
    pub fn plugin_choice(&self, id: &str) -> Option<bool> {
        self.plugins.get(id).map(|p| p.enabled)
    }

    pub fn set_plugin_enabled(&mut self, id: &str, enabled: bool) {
        self.plugins.entry(id.to_owned()).or_default().enabled = enabled;
    }

    pub fn plugin_settings(&self, id: &str) -> Option<&toml::Table> {
        self.plugins.get(id).map(|p| &p.settings)
    }

    pub fn from_toml_str(text: &str) -> Result<Self, ConfigError> {
        parse(text, Path::new("<texte>"))
    }

    pub fn to_toml_string(&self) -> Result<String, ConfigError> {
        Ok(toml::to_string_pretty(self)?)
    }
}

fn parse(text: &str, path: &Path) -> Result<Config, ConfigError> {
    let parse_err = |source: toml::de::Error| ConfigError::Parse {
        path: path.to_owned(),
        source: Box::new(source),
    };

    let mut table: toml::Table = text.parse().map_err(parse_err)?;

    let found = match table.get("schema_version") {
        None => CURRENT_SCHEMA,
        Some(toml::Value::Integer(v)) => {
            u32::try_from(*v).map_err(|_| ConfigError::InvalidSchemaVersion)?
        }
        Some(_) => return Err(ConfigError::InvalidSchemaVersion),
    };
    if found > CURRENT_SCHEMA {
        return Err(ConfigError::SchemaTooNew {
            found,
            supported: CURRENT_SCHEMA,
        });
    }

    migrate(&mut table, found);
    table.insert(
        "schema_version".to_owned(),
        toml::Value::Integer(i64::from(CURRENT_SCHEMA)),
    );

    toml::Value::Table(table).try_into().map_err(parse_err)
}

fn migrate(_table: &mut toml::Table, from: u32) {
    debug_assert!(from <= CURRENT_SCHEMA);
}

#[derive(Debug, Clone)]
pub struct ConfigStore {
    path: PathBuf,
}

impl ConfigStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn load(&self) -> Result<Config, ConfigError> {
        match fs::read_to_string(&self.path) {
            Ok(text) => parse(&text, &self.path),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Config::default()),
            Err(source) => Err(self.io_err(source)),
        }
    }

    pub fn load_or_recover(&self) -> Result<(Config, Option<PathBuf>), ConfigError> {
        match self.load() {
            Ok(config) => Ok((config, None)),
            Err(ConfigError::Parse { .. } | ConfigError::InvalidSchemaVersion) => {
                let backup = self.path.with_extension("toml.broken");
                fs::rename(&self.path, &backup).map_err(|e| self.io_err(e))?;
                Ok((Config::default(), Some(backup)))
            }
            Err(e) => Err(e),
        }
    }

    pub fn save(&self, config: &Config) -> Result<(), ConfigError> {
        let text = config.to_toml_string()?;
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|e| self.io_err(e))?;
        }
        let tmp = self.path.with_extension("toml.tmp");
        {
            let mut file = fs::File::create(&tmp).map_err(|e| self.io_err(e))?;
            file.write_all(text.as_bytes())
                .map_err(|e| self.io_err(e))?;
            file.sync_all().map_err(|e| self.io_err(e))?;
        }
        fs::rename(&tmp, &self.path).map_err(|e| self.io_err(e))
    }

    fn io_err(&self, source: io::Error) -> ConfigError {
        ConfigError::Io {
            path: self.path.clone(),
            source,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, ConfigStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(dir.path().join("sub").join(CONFIG_FILE_NAME));
        (dir, store)
    }

    #[test]
    fn missing_file_gives_defaults() {
        let (_dir, store) = store();
        assert_eq!(store.load().unwrap(), Config::default());
    }

    #[test]
    fn save_then_load_roundtrip() {
        let (_dir, store) = store();
        let mut config = Config::default();
        config.general.safe_mode = true;
        config.set_plugin_enabled("demo", true);
        config
            .plugins
            .get_mut("demo")
            .unwrap()
            .settings
            .insert("volume".into(), toml::Value::Integer(42));

        store.save(&config).unwrap();
        assert_eq!(store.load().unwrap(), config);
        assert!(!store.path().with_extension("toml.tmp").exists());
    }

    #[test]
    fn unknown_fields_and_missing_version_are_tolerated() {
        let config = Config::from_toml_str(
            r#"
     futur_champ = "ignoré"
     [general]
     safe_mode = true
     "#,
        )
        .unwrap();
        assert!(config.general.safe_mode);
        assert_eq!(config.schema_version, CURRENT_SCHEMA);
        assert_eq!(config.general.client_url, DEFAULT_CLIENT_URL);
    }

    #[test]
    fn newer_schema_is_refused() {
        let err = Config::from_toml_str("schema_version = 999").unwrap_err();
        assert!(matches!(err, ConfigError::SchemaTooNew { found: 999, .. }));
    }

    #[test]
    fn invalid_schema_version_is_refused() {
        let err = Config::from_toml_str("schema_version = -1").unwrap_err();
        assert!(matches!(err, ConfigError::InvalidSchemaVersion));
    }

    #[test]
    fn broken_file_is_set_aside() {
        let (_dir, store) = store();
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), "ceci n'est [pas du TOML").unwrap();

        let (config, backup) = store.load_or_recover().unwrap();
        assert_eq!(config, Config::default());
        let backup = backup.expect("une copie doit être faite");
        assert!(backup.exists());
        assert!(!store.path().exists());
    }

    #[test]
    fn newer_schema_is_not_overwritten_by_recovery() {
        let (_dir, store) = store();
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), "schema_version = 999").unwrap();

        assert!(store.load_or_recover().is_err());
        assert!(store.path().exists());
    }

    #[test]
    fn new_options_default_to_enabled_in_old_files() {
        let config = Config::from_toml_str("[general]\nsafe_mode = true").unwrap();
        assert!(config.general.custom_titlebar);
        assert!(config.general.screen_share_picker);
        assert!(config.general.taskbar_badge);
        assert!(config.general.taskbar_flash);
    }

    #[test]
    fn comfort_options_are_off_until_chosen() {
        let general = Config::from_toml_str("[general]\ntitle_clock = true")
            .unwrap()
            .general;
        assert!(general.title_clock);
        assert!(!general.always_on_top && !general.blur_inactive && !general.night_filter);
    }

    #[test]
    fn plugin_choice() {
        let mut config = Config::default();
        assert_eq!(config.plugin_choice("demo"), None);
        config.set_plugin_enabled("demo", false);
        assert_eq!(config.plugin_choice("demo"), Some(false));
    }
}

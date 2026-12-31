// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use oxalis_core::PluginManager;
use oxalis_core::api::semver::Version;
use oxalis_core::api::{is_valid_discord_id, is_valid_plugin_id};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use tokio::sync::Mutex;

use crate::journal::log_warning;
use crate::user_plugins::{self, MAX_FILE_BYTES};
use crate::{AppState, permission_names};

const ADDRESS: &str = "https://oxalis.officiel-dev.workers.dev/catalogue";
const FORMAT: u32 = 1;
const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_AGE: Duration = Duration::from_secs(10 * 60);
const MAX_INDEX_BYTES: u64 = 2 * 1024 * 1024;
const RECORD: &str = "library.json";
const ALLOWED_FILES: [&str; 6] = [
    "plugin.toml",
    "style.css",
    "script.js",
    "README.md",
    "LICENSE",
    "LICENSE.txt",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct SharedFile {
    name: String,
    size: u64,
    sha256: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct SharedAuthor {
    name: String,
    discord: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SharedPlugin {
    id: String,
    name: String,
    version: Version,
    descriptions: BTreeMap<String, String>,
    authors: Vec<SharedAuthor>,
    permissions: BTreeSet<String>,
    #[serde(skip_serializing)]
    files: Vec<SharedFile>,
}

#[derive(Deserialize)]
struct Index {
    format: u32,
    plugins: Vec<serde_json::Value>,
}

#[derive(Default)]
pub struct Library(Mutex<Option<(Instant, Vec<SharedPlugin>)>>);

fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn matches(file: &SharedFile, bytes: &[u8]) -> bool {
    file.size == bytes.len() as u64 && file.sha256 == sha256(bytes)
}

fn is_acceptable(plugin: &SharedPlugin) -> bool {
    let names: BTreeSet<&str> = plugin.files.iter().map(|file| file.name.as_str()).collect();
    is_valid_plugin_id(&plugin.id)
        && names.len() == plugin.files.len()
        && names.contains("plugin.toml")
        && names.iter().all(|name| ALLOWED_FILES.contains(name))
        && plugin.files.iter().all(|file| file.size <= MAX_FILE_BYTES)
        && plugin
            .authors
            .iter()
            .filter_map(|author| author.discord.as_deref())
            .all(is_valid_discord_id)
}

fn parse_index(bytes: &[u8]) -> Result<Vec<SharedPlugin>, String> {
    let index: Index = serde_json::from_slice(bytes).map_err(crate::command_error)?;
    if index.format != FORMAT {
        return Err(format!("format {} inconnu", index.format));
    }
    let mut seen = BTreeSet::new();
    let mut plugins = Vec::new();
    for value in index.plugins {
        match serde_json::from_value::<SharedPlugin>(value) {
            Ok(plugin) if is_acceptable(&plugin) && seen.insert(plugin.id.clone()) => {
                plugins.push(plugin);
            }
            Ok(plugin) => log_warning!("plugin de la bibliothèque ignoré : {}", plugin.id),
            Err(error) => log_warning!("plugin de la bibliothèque illisible : {error}"),
        }
    }
    Ok(plugins)
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .https_only(!cfg!(test))
        .build()
        .map_err(crate::command_error)
}

async fn fetch(client: &reqwest::Client, url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let failed = |error: reqwest::Error| error.without_url().to_string();
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(failed)?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(failed)? {
        if (bytes.len() + chunk.len()) as u64 > limit {
            return Err("réponse trop longue".to_owned());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn download(
    client: &reqwest::Client,
    address: &str,
    plugin: &SharedPlugin,
) -> Result<Vec<Vec<u8>>, String> {
    let mut contents = Vec::new();
    for file in &plugin.files {
        let url = format!("{address}/{}/{}", plugin.id, file.name);
        let bytes = fetch(client, &url, file.size).await?;
        if !matches(file, &bytes) {
            return Err(format!("{} ne correspond pas à la liste", file.name));
        }
        contents.push(bytes);
    }
    Ok(contents)
}

pub fn is_intact(folder: &Path) -> bool {
    let Ok(record) = fs::read(folder.join(RECORD)) else {
        return false;
    };
    let (Ok(files), Ok(entries)) = (
        serde_json::from_slice::<Vec<SharedFile>>(&record),
        fs::read_dir(folder),
    ) else {
        return false;
    };
    let present: BTreeSet<String> = entries
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name != RECORD)
        .collect();
    let expected: BTreeSet<String> = files.iter().map(|file| file.name.clone()).collect();
    present == expected
        && files.iter().all(|file| {
            let path = folder.join(&file.name);
            fs::metadata(&path).is_ok_and(|meta| meta.is_file() && meta.len() == file.size)
                && fs::read(&path).is_ok_and(|bytes| matches(file, &bytes))
        })
}

fn remove_if_present(folder: &Path) -> Result<(), String> {
    if folder.exists() {
        fs::remove_dir_all(folder).map_err(crate::command_error)?;
    }
    Ok(())
}

fn prepare(folder: &Path, plugin: &SharedPlugin, contents: &[Vec<u8>]) -> Result<(), String> {
    fs::create_dir_all(folder).map_err(crate::command_error)?;
    for (file, bytes) in plugin.files.iter().zip(contents) {
        fs::write(folder.join(&file.name), bytes).map_err(crate::command_error)?;
    }
    let record = serde_json::to_vec(&plugin.files).map_err(crate::command_error)?;
    fs::write(folder.join(RECORD), record).map_err(crate::command_error)?;

    let mut trial = PluginManager::new();
    user_plugins::register_plugin(&mut trial, folder, &plugin.id)?;
    let (manifest, _) = trial.plugins().next().ok_or("plugin absent")?;
    let announced: BTreeSet<String> = permission_names(manifest).into_iter().collect();
    if manifest.version != plugin.version || announced != plugin.permissions {
        return Err("plugin.toml ne correspond pas à la liste".to_owned());
    }
    Ok(())
}

fn place(root: &Path, plugin: &SharedPlugin, contents: &[Vec<u8>]) -> Result<(), String> {
    let target = root.join(&plugin.id);
    if target.exists() && !is_intact(&target) {
        return Err("un dossier du même nom existe déjà".to_owned());
    }
    let staging = root.join(format!(".install-{}", plugin.id));
    let previous = root.join(format!(".old-{}", plugin.id));
    remove_if_present(&staging)?;
    remove_if_present(&previous)?;

    let result = prepare(&staging, plugin, contents).and_then(|()| {
        let replaced = target.exists();
        if replaced {
            fs::rename(&target, &previous).map_err(crate::command_error)?;
        }
        fs::rename(&staging, &target).map_err(|error| {
            if replaced && let Err(error) = fs::rename(&previous, &target) {
                log_warning!("ancien plugin impossible à remettre : {error}");
            }
            crate::command_error(error)
        })
    });
    for folder in [&staging, &previous] {
        if let Err(error) = remove_if_present(folder) {
            log_warning!("dossier temporaire impossible à supprimer : {error}");
        }
    }
    result
}

fn take_away(root: &Path, id: &str) -> Result<(), String> {
    let target = root.join(id);
    if !is_valid_plugin_id(id) || !is_intact(&target) {
        return Err("ce plugin ne vient pas de la bibliothèque ou a été modifié".to_owned());
    }
    let previous = root.join(format!(".old-{id}"));
    remove_if_present(&previous)?;
    fs::rename(&target, &previous).map_err(crate::command_error)?;
    if let Err(error) = remove_if_present(&previous) {
        log_warning!("dossier temporaire impossible à supprimer : {error}");
    }
    Ok(())
}

#[tauri::command]
pub async fn get_library(library: State<'_, Library>) -> Result<Vec<SharedPlugin>, String> {
    let mut known = library.0.lock().await;
    if let Some((time, plugins)) = known.as_ref()
        && time.elapsed() < MAX_AGE
    {
        return Ok(plugins.clone());
    }
    let url = format!("{ADDRESS}/index.json");
    let plugins = parse_index(&fetch(&client()?, &url, MAX_INDEX_BYTES).await?)?;
    *known = Some((Instant::now(), plugins.clone()));
    Ok(plugins)
}

#[tauri::command]
pub async fn install_plugin(
    id: String,
    library: State<'_, Library>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let known = library.0.lock().await;
    let plugin = known
        .iter()
        .flat_map(|(_, plugins)| plugins)
        .find(|plugin| plugin.id == id)
        .ok_or("plugin absent de la bibliothèque")?;
    let contents = download(&client()?, ADDRESS, plugin).await?;
    state.add_plugin(&id, |root| place(root, plugin, &contents))
}

#[tauri::command]
pub async fn remove_plugin(
    id: String,
    library: State<'_, Library>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _alone = library.0.lock().await;
    state.forget_plugin(&id, |root| take_away(root, &id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::PathBuf;
    use std::sync::atomic::AtomicBool;
    use std::sync::{Arc, Mutex as StdMutex};

    use oxalis_config::{Config, ConfigStore};
    use oxalis_core::PluginState;

    const TOML: &str = "name = \"Démo\"\nversion = \"1.0.0\"\n";

    fn shared(id: &str, files: &[(&str, &str)]) -> (SharedPlugin, Vec<Vec<u8>>) {
        let has = |name: &str| files.iter().any(|(file, _)| *file == name);
        let permissions = [("style.css", "styles"), ("script.js", "scripts")]
            .into_iter()
            .filter(|(file, _)| has(file))
            .map(|(_, permission)| permission.to_owned())
            .collect();
        let plugin = SharedPlugin {
            id: id.to_owned(),
            name: "Démo".to_owned(),
            version: Version::new(1, 0, 0),
            descriptions: BTreeMap::new(),
            authors: Vec::new(),
            permissions,
            files: files
                .iter()
                .map(|(name, content)| SharedFile {
                    name: (*name).to_owned(),
                    size: content.len() as u64,
                    sha256: sha256(content.as_bytes()),
                })
                .collect(),
        };
        let contents = files
            .iter()
            .map(|(_, content)| content.as_bytes().to_vec())
            .collect();
        (plugin, contents)
    }

    fn state(root: &Path) -> AppState {
        AppState {
            plugins: StdMutex::new(PluginManager::new()),
            config: ConfigStore::new(root.join("config.toml")),
            user_plugins: root.join("plugins"),
            personal: StdMutex::new(crate::Personal {
                ids: Vec::new(),
                broken: Vec::new(),
            }),
            always_on_top: Arc::new(AtomicBool::new(false)),
        }
    }

    fn folders(root: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(root)
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    fn serve(answers: Vec<(&'static str, &'static str)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut request = [0; 2048];
                let size = stream.read(&mut request).unwrap();
                let request = String::from_utf8_lossy(&request[..size]).into_owned();
                let path = request.split(' ').nth(1).unwrap_or_default();
                let found = answers.iter().find(|(known, _)| *known == path);
                let (status, body) = found.map_or(("404 Not Found", ""), |(_, b)| ("200 OK", b));
                let length = body.len();
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
                );
            }
        });
        address
    }

    fn run<T>(future: impl Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(future)
    }

    #[test]
    fn index_keeps_only_safe_plugins() {
        let entry = |id: &str, file: &str| {
            serde_json::json!({
                "id": id, "name": "x", "version": "1.0.0", "descriptions": { "fr": "x" },
                "authors": [{ "name": "a", "discord": null }], "permissions": [],
                "files": [
                    { "name": "plugin.toml", "size": 1, "sha256": "00" },
                    { "name": file, "size": 1, "sha256": "00" }
                ]
            })
        };
        let mut huge = entry("gros", "style.css");
        huge["files"][1]["size"] = (MAX_FILE_BYTES + 1).into();
        let mut author = entry("auteur", "style.css");
        author["authors"][0]["discord"] = "../a".into();
        let index = serde_json::json!({ "format": 1, "plugins": [
            entry("bon", "style.css"), entry("bon", "script.js"), entry("../mal", "style.css"),
            entry("sortie", "../a.css"), entry("programme", "a.exe"), entry("double", "plugin.toml"),
            huge, author, { "id": "vide" }
        ] });
        let plugins = parse_index(index.to_string().as_bytes()).unwrap();
        assert_eq!(plugins.len(), 1);
        assert_eq!(plugins[0].id, "bon");
        assert!(
            serde_json::to_value(&plugins[0])
                .unwrap()
                .get("files")
                .is_none()
        );
        assert!(parse_index(br#"{ "format": 2, "plugins": [] }"#).is_err());
        assert!(parse_index(b"<html>").is_err());
    }

    #[test]
    fn downloaded_files_must_match_the_index() {
        let address = serve(vec![
            ("/demo/plugin.toml", TOML),
            ("/demo/style.css", "a{}"),
            ("/faux/plugin.toml", TOML),
            ("/faux/style.css", "b{}"),
            ("/long/plugin.toml", TOML),
            ("/long/style.css", "a{} a{}"),
        ]);
        let files = [("plugin.toml", TOML), ("style.css", "a{}")];
        run(async {
            let client = client().unwrap();
            let (plugin, contents) = shared("demo", &files);
            assert_eq!(download(&client, &address, &plugin).await, Ok(contents));
            for id in ["faux", "long", "absent"] {
                let (plugin, _) = shared(id, &files);
                assert!(download(&client, &address, &plugin).await.is_err(), "{id}");
            }
        });
    }

    #[test]
    fn plugin_is_installed_off_then_updated_then_removed() {
        let root = tempfile::tempdir().unwrap();
        let state = state(root.path());
        let folder: PathBuf = root.path().join("plugins");
        let mut config = Config::default();
        config.set_plugin_enabled("demo", true);
        state.config.save(&config).unwrap();
        let choice = || state.config.load().unwrap().plugin_choice("demo");

        let (plugin, contents) = shared("demo", &[("plugin.toml", TOML), ("style.css", "a{}")]);
        state
            .add_plugin("demo", |root| place(root, &plugin, &contents))
            .unwrap();
        assert_eq!(choice(), Some(false));
        assert!(is_intact(&folder.join("demo")));
        assert_eq!(
            state.plugins.lock().unwrap().state("demo"),
            Some(&PluginState::Stopped)
        );

        config.set_plugin_enabled("demo", true);
        state.config.save(&config).unwrap();
        let toml = TOML.replace("1.0.0", "1.1.0");
        let (mut plugin, contents) = shared("demo", &[("plugin.toml", &toml), ("script.js", "1")]);
        plugin.version = Version::new(1, 1, 0);
        state
            .add_plugin("demo", |root| place(root, &plugin, &contents))
            .unwrap();
        assert_eq!(choice(), Some(true));
        assert_eq!(
            folders(&folder.join("demo")),
            [RECORD, "plugin.toml", "script.js"]
        );
        assert_eq!(folders(&folder), ["demo", "exemple"]);
        assert_eq!(state.personal.lock().unwrap().ids, ["demo"]);

        state
            .forget_plugin("demo", |root| take_away(root, "demo"))
            .unwrap();
        assert_eq!(choice(), Some(false));
        assert_eq!(folders(&folder), ["exemple"]);
        assert!(state.plugins.lock().unwrap().state("demo").is_none());
    }

    #[test]
    fn personal_or_modified_plugins_are_never_touched() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path();
        let (plugin, contents) = shared("demo", &[("plugin.toml", TOML), ("style.css", "a{}")]);
        let target = root.join("demo");
        let refused = || {
            assert!(!is_intact(&target));
            assert!(place(root, &plugin, &contents).is_err());
            assert!(take_away(root, "demo").is_err());
            assert_eq!(folders(root), ["demo"]);
        };

        fs::create_dir_all(&target).unwrap();
        fs::write(target.join("plugin.toml"), "à moi").unwrap();
        refused();
        fs::remove_dir_all(&target).unwrap();

        place(root, &plugin, &contents).unwrap();
        fs::write(target.join("style.css"), "b{}").unwrap();
        refused();
        fs::write(target.join("style.css"), "a{}").unwrap();
        fs::write(target.join("notes.txt"), "à moi").unwrap();
        refused();
        assert!(take_away(root, "..").is_err());
    }

    #[test]
    fn misleading_plugin_leaves_nothing_behind() {
        let root = tempfile::tempdir().unwrap();
        let files = [("plugin.toml", TOML), ("script.js", "1")];
        let (mut hidden, contents) = shared("demo", &files);
        hidden.permissions.clear();
        assert!(place(root.path(), &hidden, &contents).is_err());

        let (mut version, contents) = shared("demo", &files);
        version.version = Version::new(2, 0, 0);
        assert!(place(root.path(), &version, &contents).is_err());

        let (broken, contents) = shared("demo", &[("plugin.toml", "nom = 1")]);
        assert!(place(root.path(), &broken, &contents).is_err());
        assert!(folders(root.path()).is_empty());
    }

    #[test]
    fn built_in_plugins_cannot_be_replaced() {
        let root = tempfile::tempdir().unwrap();
        let state = state(root.path());
        crate::plugins::register_builtin(&mut state.plugins.lock().unwrap()).unwrap();
        assert!(
            state
                .add_plugin("double-click", |_| panic!("rien ne doit être écrit"))
                .is_err()
        );
    }
}

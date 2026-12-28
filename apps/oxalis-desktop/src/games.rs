// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::State;

use crate::journal::log_warning;

pub const FILE_NAME: &str = "games.json";

const LIST_URL: &str = "https://discord.com/api/v9/applications/detectable";
const LIST_TIMEOUT: Duration = Duration::from_secs(60);
const LIST_MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const RETRY_AFTER: Duration = Duration::from_secs(10 * 60);

const MINECRAFT_MAIN: &str = "net.minecraft.client.main.Main";
const MINECRAFT_SIGNS: [&str; 4] = [
    MINECRAFT_MAIN,
    "--assetIndex",
    "org.prismlauncher.EntryPoint",
    "org.multimc.EntryPoint",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Executable {
    name: String,
    os: String,
    #[serde(default)]
    is_launcher: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    arguments: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Listed {
    id: String,
    name: String,
    #[serde(default)]
    executables: Option<Vec<Executable>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Game {
    id: String,
    name: String,
    started: u64,
}

struct Entry {
    path: String,
    arguments: Option<String>,
    game: usize,
}

struct Index {
    games: Vec<(String, String)>,
    by_file: HashMap<String, Vec<Entry>>,
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn windows_games(list: Vec<Listed>) -> Vec<Listed> {
    list.into_iter()
        .filter_map(|mut game| {
            let executables = game.executables.as_mut()?;
            executables.retain(|exe| exe.os == "win32" && !exe.is_launcher);
            (!executables.is_empty()).then_some(game)
        })
        .collect()
}

impl Index {
    fn new(list: Vec<Listed>) -> Self {
        let mut index = Self {
            games: Vec::with_capacity(list.len()),
            by_file: HashMap::new(),
        };
        for listed in list {
            let game = index.games.len();
            index.games.push((listed.id, listed.name));
            for exe in listed.executables.unwrap_or_default() {
                let path = exe
                    .name
                    .trim_start_matches('>')
                    .replace('\\', "/")
                    .to_lowercase();
                index
                    .by_file
                    .entry(file_name(&path).to_owned())
                    .or_default()
                    .push(Entry {
                        path,
                        arguments: exe.arguments.filter(|text| !text.is_empty()),
                        game,
                    });
            }
        }
        index
    }

    fn find(&self, path: &str, command: impl FnOnce() -> String) -> Option<&(String, String)> {
        let path = path.replace('\\', "/").to_lowercase();
        let file = file_name(&path);
        let java = matches!(file, "java.exe" | "javaw.exe");
        let entries: Vec<&Entry> = self
            .by_file
            .get(file)
            .into_iter()
            .flatten()
            .filter(|entry| {
                path.strip_suffix(&entry.path)
                    .is_some_and(|start| start.is_empty() || start.ends_with('/'))
            })
            .collect();
        if entries.is_empty() && !java {
            return None;
        }

        let needs_command = java || entries.iter().any(|entry| entry.arguments.is_some());
        let command = if needs_command {
            command()
        } else {
            String::new()
        };
        if java && MINECRAFT_SIGNS.iter().any(|sign| command.contains(sign)) {
            return self.minecraft();
        }
        entries
            .into_iter()
            .filter(|entry| {
                entry
                    .arguments
                    .as_ref()
                    .is_none_or(|wanted| command.contains(wanted.as_str()))
            })
            .max_by_key(|entry| (entry.arguments.is_some(), entry.path.len()))
            .map(|entry| &self.games[entry.game])
    }

    fn minecraft(&self) -> Option<&(String, String)> {
        self.by_file
            .get("javaw.exe")?
            .iter()
            .find(|entry| entry.arguments.as_deref() == Some(MINECRAFT_MAIN))
            .map(|entry| &self.games[entry.game])
    }
}

fn command_line(pid: Pid) -> String {
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        false,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
    );
    system.process(pid).map_or_else(String::new, |process| {
        process
            .cmd()
            .iter()
            .map(|part| part.to_string_lossy())
            .collect::<Vec<_>>()
            .join(" ")
    })
}

#[derive(Default)]
struct Watch {
    system: System,
    index: Option<Index>,
    known: HashMap<Pid, (u64, Option<Game>)>,
    retry: Option<Instant>,
}

impl Watch {
    fn scan(&mut self) -> Option<Game> {
        let index = self.index.as_ref()?;
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .without_tasks()
                .with_exe(UpdateKind::OnlyIfNotSet),
        );
        let processes = self.system.processes();
        self.known.retain(|pid, (started, _)| {
            processes
                .get(pid)
                .is_some_and(|process| process.start_time() == *started)
        });
        for (pid, process) in processes {
            self.known.entry(*pid).or_insert_with(|| {
                let path = process.exe().map_or_else(
                    || process.name().to_string_lossy(),
                    |path| path.as_os_str().to_string_lossy(),
                );
                let started = process.start_time();
                let game = index
                    .find(&path, || command_line(*pid))
                    .map(|(id, name)| Game {
                        id: id.clone(),
                        name: name.clone(),
                        started: started * 1000,
                    });
                (started, game)
            });
        }
        self.known
            .values()
            .filter_map(|(_, game)| game.as_ref())
            .max_by_key(|game| game.started)
            .cloned()
    }
}

pub struct Detector {
    file: PathBuf,
    watch: Arc<Mutex<Watch>>,
}

fn read_list(file: &Path) -> Option<Vec<Listed>> {
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}

fn is_recent(file: &Path) -> bool {
    fs::metadata(file)
        .and_then(|data| data.modified())
        .ok()
        .and_then(|date| SystemTime::now().duration_since(date).ok())
        .is_some_and(|age| age < LIST_MAX_AGE)
}

async fn download() -> Result<Vec<Listed>, String> {
    let failed = |error: reqwest::Error| error.without_url().to_string();
    let bytes = reqwest::Client::builder()
        .timeout(LIST_TIMEOUT)
        .https_only(true)
        .build()
        .map_err(failed)?
        .get(LIST_URL)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(failed)?
        .bytes()
        .await
        .map_err(failed)?;
    let list = windows_games(serde_json::from_slice(&bytes).map_err(crate::command_error)?);
    if list.is_empty() {
        return Err("liste vide".to_owned());
    }
    Ok(list)
}

async fn load_index(file: &Path) -> Option<Index> {
    if is_recent(file)
        && let Some(list) = read_list(file)
    {
        return Some(Index::new(list));
    }
    match download().await {
        Ok(list) => {
            let saved = serde_json::to_vec(&list)
                .map_err(crate::command_error)
                .and_then(|text| fs::write(file, text).map_err(crate::command_error));
            if let Err(error) = saved {
                log_warning!("liste des jeux non enregistrée : {error}");
            }
            Some(Index::new(list))
        }
        Err(error) => {
            log_warning!("liste des jeux indisponible : {error}");
            read_list(file).map(Index::new)
        }
    }
}

impl Detector {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            watch: Arc::default(),
        }
    }

    fn should_load(&self) -> Result<bool, String> {
        let mut watch = self.watch.lock().map_err(crate::command_error)?;
        let wait = watch.retry.is_some_and(|date| Instant::now() < date);
        if watch.index.is_some() || wait {
            return Ok(false);
        }
        watch.retry = Some(Instant::now() + RETRY_AFTER);
        Ok(true)
    }
}

#[tauri::command]
pub async fn current_game(detector: State<'_, Detector>) -> Result<Option<Game>, String> {
    if detector.should_load()? {
        let index = load_index(&detector.file).await;
        detector.watch.lock().map_err(crate::command_error)?.index = index;
    }
    let watch = detector.watch.clone();
    tauri::async_runtime::spawn_blocking(move || {
        watch
            .lock()
            .map(|mut watch| watch.scan())
            .map_err(crate::command_error)
    })
    .await
    .map_err(crate::command_error)?
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = r#"[
        {"id":"1","name":"Minecraft","executables":[
            {"name":">java","os":"darwin","arguments":"net.minecraft.client.main.Main"},
            {"name":">javaw.exe","os":"win32","is_launcher":false,"arguments":"net.minecraft.client.main.Main"},
            {"name":"minecraft.windows.exe","os":"win32"}]},
        {"id":"2","name":"Spiral Knights","executables":[{"name":"spiral knights/java_vm/bin/javaw.exe","os":"win32"}]},
        {"id":"3","name":"Half-Life 2","executables":[{"name":"hl2.exe","os":"win32"}]},
        {"id":"4","name":"Garry's Mod","executables":[{"name":"hl2.exe","os":"win32","arguments":"-game garrysmod"}]},
        {"id":"5","name":"Lanceur","executables":[{"name":"launcher.exe","os":"win32","is_launcher":true}]},
        {"id":"6","name":"Sans programme","executables":null},
        {"id":"7","name":"Jeu","executables":[{"name":"win64/jeu.exe","os":"win32"}]}
    ]"#;

    fn index() -> Index {
        Index::new(windows_games(serde_json::from_str(LIST).unwrap()))
    }

    fn found(path: &str, command: &str) -> Option<String> {
        index()
            .find(path, || command.to_owned())
            .map(|(_, name)| name.clone())
    }

    #[test]
    fn minecraft_is_found_whatever_starts_it() {
        for (path, command) in [
            (
                r"C:\Jeux\runtime\bin\javaw.exe",
                "javaw -cp a.jar net.minecraft.client.main.Main --version 1.21",
            ),
            (
                r"C:\Java\bin\javaw.exe",
                "javaw net.fabricmc.loader.impl.launch.knot.KnotClient --assetIndex 17",
            ),
            (
                r"C:\Java\bin\java.exe",
                "java cpw.mods.bootstraplauncher.BootstrapLauncher --assetIndex 5",
            ),
            (
                r"C:\Java\bin\javaw.exe",
                "javaw org.prismlauncher.EntryPoint",
            ),
            (r"C:\Apps\Minecraft.Windows.exe", ""),
        ] {
            assert_eq!(found(path, command).as_deref(), Some("Minecraft"), "{path}");
        }
    }

    #[test]
    fn other_java_programs_are_not_minecraft() {
        for command in [
            "java -jar minecraft_server.jar nogui",
            "javaw -jar editeur.jar",
            "",
        ] {
            assert_eq!(found(r"C:\Java\bin\javaw.exe", command), None, "{command}");
            assert_eq!(found(r"C:\Java\bin\java.exe", command), None, "{command}");
        }
        assert_eq!(
            found(r"D:\Spiral Knights\java_vm\bin\javaw.exe", "javaw").as_deref(),
            Some("Spiral Knights")
        );
    }

    #[test]
    fn arguments_choose_between_games_sharing_a_program() {
        assert_eq!(
            found(r"D:\hl2.exe", "hl2.exe -game garrysmod").as_deref(),
            Some("Garry's Mod")
        );
        assert_eq!(found(r"D:\hl2.exe", "").as_deref(), Some("Half-Life 2"));
    }

    #[test]
    fn only_whole_folder_names_match() {
        assert_eq!(found(r"D:\Win64\Jeu.exe", "").as_deref(), Some("Jeu"));
        assert_eq!(found(r"D:\autre-win64\jeu.exe", ""), None);
        assert_eq!(found(r"D:\jeu.exe", ""), None);
        assert_eq!(found(r"D:\launcher.exe", ""), None);
    }

    #[test]
    fn command_line_is_read_only_when_a_game_needs_it() {
        let index = index();
        for path in [
            r"C:\Windows\explorer.exe",
            r"D:\win64\jeu.exe",
            r"C:\navigateur.exe",
        ] {
            index.find(path, || panic!("commande lue pour {path}"));
        }
    }

    #[test]
    fn saved_list_is_read_back() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join(FILE_NAME);
        assert!(!is_recent(&file) && read_list(&file).is_none());
        let list = windows_games(serde_json::from_str(LIST).unwrap());
        fs::write(&file, serde_json::to_vec(&list).unwrap()).unwrap();
        assert!(is_recent(&file));
        assert_eq!(read_list(&file), Some(list));
    }

    #[test]
    fn scan_sees_a_running_program() {
        let path = std::env::current_exe().unwrap();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let list = serde_json::json!([{ "id": "9", "name": "Test", "executables": [{ "name": name, "os": "win32" }] }]);
        let mut watch = Watch {
            index: Some(Index::new(serde_json::from_value(list).unwrap())),
            ..Watch::default()
        };
        let game = watch.scan().unwrap();
        assert_eq!((game.id.as_str(), game.name.as_str()), ("9", "Test"));
        assert!(game.started > 1_600_000_000_000);
        assert_eq!(watch.scan(), Some(game));
    }
}

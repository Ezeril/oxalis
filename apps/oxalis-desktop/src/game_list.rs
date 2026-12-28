// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

use regex::{Regex, RegexBuilder};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::journal::log_warning;

const GAMES_URL: &str = "https://discord.com/api/v9/applications/detectable";
const EXCLUDED_URL: &str = "https://discord.com/api/v9/games/detectable/exclusions";
const TIMEOUT: Duration = Duration::from_secs(60);
const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const FORMAT: u32 = 2;

const CLEAR_NAME: usize = 7;
const VAGUE_FILES: [&str; 14] = [
    "application",
    "bootstrapper",
    "configurator",
    "gameclient",
    "gamelauncher",
    "installer",
    "launcher",
    "settings",
    "starter",
    "startup",
    "testapp",
    "uninstall",
    "updater",
    "service",
];
const VAGUE_FOLDERS: [&str; 22] = [
    "app", "bin", "bin32", "bin64", "binaries", "build", "client", "data", "exe", "game", "games",
    "launcher", "program", "release", "retail", "system", "win", "win32", "win64", "windows",
    "x64", "x86",
];
const COMMON_WORDS: [&str; 22] = [
    "and",
    "application",
    "client",
    "common",
    "edition",
    "files",
    "for",
    "from",
    "game",
    "games",
    "launcher",
    "local",
    "microsoft",
    "online",
    "program",
    "programs",
    "service",
    "system",
    "the",
    "windows",
    "with",
    "x86",
];

const JAVA_MAIN: &str = "net.minecraft.client.main.Main";
const JAVA_SIGNS: [&str; 4] = [
    JAVA_MAIN,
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
struct Sku {
    distributor: String,
    id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Listed {
    id: String,
    name: String,
    #[serde(default)]
    aliases: Option<Vec<String>>,
    #[serde(default)]
    executables: Option<Vec<Executable>>,
    #[serde(default)]
    third_party_skus: Option<Vec<Sku>>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Excluded {
    #[serde(default)]
    executables: Vec<String>,
    #[serde(default)]
    patterns: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Lists {
    format: u32,
    games: Vec<Listed>,
    excluded: Excluded,
}

struct Known {
    id: String,
    name: String,
    words: HashSet<String>,
}

struct Entry {
    path: String,
    arguments: Option<String>,
    launcher: bool,
    game: usize,
}

pub struct Index {
    games: Vec<Known>,
    by_file: HashMap<String, Vec<Entry>>,
    by_steam: HashMap<String, usize>,
    excluded: HashSet<String>,
    patterns: Vec<Regex>,
    system: Option<String>,
}

pub trait Program {
    fn path(&self) -> &str;
    fn command(&self) -> String;
    fn description(&self) -> String;
    fn steam_id(&self) -> Option<String>;
}

fn normalize(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn words(text: &str) -> impl Iterator<Item = String> {
    let text = text.to_lowercase();
    text.split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| word.chars().count() > 2 && !COMMON_WORDS.contains(word))
        .map(str::to_owned)
        .collect::<Vec<_>>()
        .into_iter()
}

fn folders(path: &str) -> impl Iterator<Item = &str> {
    let mut parts: Vec<&str> = path.split('/').collect();
    parts.pop();
    if let Some(users) = parts.iter().position(|part| *part == "users") {
        parts.drain(..parts.len().min(users + 2));
    }
    parts.into_iter()
}

fn trimmed(games: Vec<Listed>) -> Vec<Listed> {
    games
        .into_iter()
        .filter_map(|mut game| {
            let executables = game.executables.get_or_insert_default();
            executables.retain(|exe| exe.os == "win32");
            let skus = game.third_party_skus.get_or_insert_default();
            skus.retain(|sku| sku.distributor == "steam" && sku.id.is_some());
            (!executables.is_empty() || !skus.is_empty()).then_some(game)
        })
        .collect()
}

impl Entry {
    fn is_clear(&self) -> bool {
        let file = file_name(&self.path);
        let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
        let clear_file = stem.chars().filter(|letter| letter.is_alphabetic()).count() >= CLEAR_NAME
            && !VAGUE_FILES.contains(&stem);
        clear_file
            || folders(&self.path)
                .any(|folder| folder.chars().count() > 3 && !VAGUE_FOLDERS.contains(&folder))
    }
}

impl Index {
    fn new(lists: Lists) -> Self {
        let mut index = Self {
            games: Vec::with_capacity(lists.games.len()),
            by_file: HashMap::new(),
            by_steam: HashMap::new(),
            excluded: lists
                .excluded
                .executables
                .iter()
                .map(|name| name.to_lowercase())
                .collect(),
            patterns: lists
                .excluded
                .patterns
                .iter()
                .filter_map(|pattern| {
                    RegexBuilder::new(pattern)
                        .case_insensitive(true)
                        .build()
                        .ok()
                })
                .collect(),
            system: std::env::var("SystemRoot")
                .ok()
                .map(|folder| normalize(&folder) + "/"),
        };
        for listed in lists.games {
            let game = index.games.len();
            for exe in listed.executables.unwrap_or_default() {
                let path = normalize(exe.name.trim_start_matches('>'));
                index
                    .by_file
                    .entry(file_name(&path).to_owned())
                    .or_default()
                    .push(Entry {
                        path,
                        arguments: exe.arguments.filter(|text| !text.is_empty()),
                        launcher: exe.is_launcher,
                        game,
                    });
            }
            for id in listed
                .third_party_skus
                .unwrap_or_default()
                .into_iter()
                .filter_map(|sku| sku.id)
            {
                index.by_steam.entry(id).or_insert(game);
            }
            let words = listed
                .aliases
                .unwrap_or_default()
                .iter()
                .filter(|alias| alias.contains(' '))
                .chain([&listed.name])
                .flat_map(|name| words(name))
                .collect();
            index.games.push(Known {
                id: listed.id,
                name: listed.name,
                words,
            });
        }
        index
    }

    fn is_excluded(&self, path: &str, file: &str) -> bool {
        self.excluded.contains(file)
            || self.patterns.iter().any(|pattern| pattern.is_match(file))
            || self
                .system
                .as_ref()
                .is_some_and(|folder| path.starts_with(folder))
    }

    pub fn find(&self, program: &impl Program) -> Option<(String, String)> {
        let path = normalize(program.path());
        let file = file_name(&path);
        if self.is_excluded(&path, file) {
            return None;
        }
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
        if entries.iter().any(|entry| entry.launcher) {
            return None;
        }
        let game = program
            .steam_id()
            .and_then(|id| self.by_steam.get(&id).copied())
            .or_else(|| self.find_java(file, program))
            .or_else(|| self.find_entry(&path, &entries, program))?;
        let game = &self.games[game];
        Some((game.id.clone(), game.name.clone()))
    }

    fn find_java(&self, file: &str, program: &impl Program) -> Option<usize> {
        if !matches!(file, "java.exe" | "javaw.exe") {
            return None;
        }
        let command = program.command();
        if !JAVA_SIGNS.iter().any(|sign| command.contains(sign)) {
            return None;
        }
        self.by_file
            .get("javaw.exe")?
            .iter()
            .find(|entry| entry.arguments.as_deref() == Some(JAVA_MAIN))
            .map(|entry| entry.game)
    }

    fn find_entry(&self, path: &str, entries: &[&Entry], program: &impl Program) -> Option<usize> {
        let needs_command = entries.iter().any(|entry| entry.arguments.is_some());
        let command = if needs_command {
            program.command()
        } else {
            String::new()
        };
        let around: HashSet<String> = folders(path).flat_map(words).collect();
        let mut description: Option<HashSet<String>> = None;
        entries
            .iter()
            .filter(|entry| {
                entry
                    .arguments
                    .as_ref()
                    .is_none_or(|wanted| command.contains(wanted.as_str()))
            })
            .filter_map(|entry| {
                let known = &self.games[entry.game].words;
                let shared = known.intersection(&around).count();
                let sure = entry.arguments.is_some()
                    || shared > 0
                    || entry.is_clear()
                    || !known.is_disjoint(
                        description.get_or_insert_with(|| words(&program.description()).collect()),
                    );
                sure.then_some(((entry.arguments.is_some(), shared, entry.path.len()), entry))
            })
            .max_by_key(|(score, _)| *score)
            .map(|(_, entry)| entry.game)
    }
}

pub fn steam_id(path: &str) -> Option<String> {
    let path = path.replace('\\', "/");
    let start = path.to_lowercase().find("/steamapps/common/")?;
    let library = path.get(..start + "/steamapps".len())?;
    let folder = path
        .get(start + "/steamapps/common/".len()..)?
        .split('/')
        .next()?;
    fs::read_dir(library)
        .ok()?
        .filter_map(Result::ok)
        .find_map(|file| {
            let name = file.file_name();
            let id = name
                .to_str()?
                .strip_prefix("appmanifest_")?
                .strip_suffix(".acf")?;
            let text = fs::read_to_string(file.path()).ok()?;
            let installed = text.lines().find_map(|line| {
                line.trim()
                    .strip_prefix("\"installdir\"")
                    .map(|value| value.trim().trim_matches('"'))
            })?;
            (installed.to_lowercase() == folder.to_lowercase()).then(|| id.to_owned())
        })
}

fn read(file: &Path) -> Option<Lists> {
    serde_json::from_slice::<Lists>(&fs::read(file).ok()?)
        .ok()
        .filter(|lists| lists.format == FORMAT)
}

fn is_recent(file: &Path) -> bool {
    fs::metadata(file)
        .and_then(|data| data.modified())
        .ok()
        .and_then(|date| SystemTime::now().duration_since(date).ok())
        .is_some_and(|age| age < MAX_AGE)
}

async fn fetch<T: DeserializeOwned>(client: &reqwest::Client, url: &str) -> Result<T, String> {
    let failed = |error: reqwest::Error| error.without_url().to_string();
    let bytes = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(failed)?
        .bytes()
        .await
        .map_err(failed)?;
    serde_json::from_slice(&bytes).map_err(crate::command_error)
}

async fn download() -> Result<Lists, String> {
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .https_only(true)
        .build()
        .map_err(crate::command_error)?;
    let games = trimmed(fetch(&client, GAMES_URL).await?);
    if games.is_empty() {
        return Err("liste vide".to_owned());
    }
    let excluded = fetch(&client, EXCLUDED_URL).await?;
    Ok(Lists {
        format: FORMAT,
        games,
        excluded,
    })
}

pub async fn load(file: &Path) -> Option<Index> {
    if is_recent(file)
        && let Some(lists) = read(file)
    {
        return Some(Index::new(lists));
    }
    match download().await {
        Ok(lists) => {
            let saved = serde_json::to_vec(&lists)
                .map_err(crate::command_error)
                .and_then(|text| fs::write(file, text).map_err(crate::command_error));
            if let Err(error) = saved {
                log_warning!("liste des jeux non enregistrée : {error}");
            }
            Some(Index::new(lists))
        }
        Err(error) => {
            log_warning!("liste des jeux indisponible : {error}");
            read(file).map(Index::new)
        }
    }
}

#[cfg(test)]
pub fn single(name: &str) -> Index {
    let games = serde_json::json!([{ "id": "9", "name": "Test", "executables": [{ "name": name, "os": "win32" }] }]);
    Index::new(Lists {
        format: FORMAT,
        games: serde_json::from_value(games).unwrap(),
        excluded: Excluded::default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAMES: &str = r#"[
        {"id":"1","name":"Cubes","aliases":[],"executables":[
            {"name":">java","os":"darwin","arguments":"net.minecraft.client.main.Main"},
            {"name":">javaw.exe","os":"win32","is_launcher":false,"arguments":"net.minecraft.client.main.Main"}]},
        {"id":"2","name":"Pixel Knights","executables":[{"name":"pixel knights/java_vm/bin/javaw.exe","os":"win32"}]},
        {"id":"3","name":"Demi Vie","executables":[{"name":"dv2.exe","os":"win32"}],"third_party_skus":[{"distributor":"steam","id":"220"}]},
        {"id":"4","name":"Demi Vie Mod","executables":[{"name":"dv2.exe","os":"win32","arguments":"-game mod"}]},
        {"id":"5","name":"Royaume","executables":[
            {"name":"royaume_start.exe","os":"win32","is_launcher":true},
            {"name":"win64/royaume.exe","os":"win32"}]},
        {"id":"6","name":"Sans programme","executables":null,"third_party_skus":null},
        {"id":"7","name":"Last Hero Standing","aliases":["LHS"],"executables":[{"name":"lhs.exe","os":"win32"}]},
        {"id":"8","name":"Sorceleur","executables":[{"name":"bin/configurator.exe","os":"win32"}]},
        {"id":"9","name":"Steam seulement","executables":[],"third_party_skus":[{"distributor":"steam","id":"777"},{"distributor":"xbox","id":null}]},
        {"id":"10","name":"Installateur","executables":[{"name":"install.exe","os":"win32"},{"name":"vcredist_x64.exe","os":"win32"}]}
    ]"#;

    #[derive(Default)]
    struct Fake<'a> {
        path: &'a str,
        command: &'a str,
        description: &'a str,
        steam: Option<&'a str>,
        silent: bool,
    }

    impl Program for Fake<'_> {
        fn path(&self) -> &str {
            self.path
        }
        fn command(&self) -> String {
            assert!(!self.silent, "commande lue pour {}", self.path);
            self.command.to_owned()
        }
        fn description(&self) -> String {
            self.description.to_owned()
        }
        fn steam_id(&self) -> Option<String> {
            self.steam.map(str::to_owned)
        }
    }

    fn lists() -> Lists {
        Lists {
            format: FORMAT,
            games: trimmed(serde_json::from_str(GAMES).unwrap()),
            excluded: serde_json::from_str(
                r#"{"executables":["install.exe"],"patterns":["vcredist.*\\.exe$","("]}"#,
            )
            .unwrap(),
        }
    }

    fn found(program: Fake) -> Option<String> {
        Index::new(lists()).find(&program).map(|(_, name)| name)
    }

    fn at(path: &str) -> Option<String> {
        found(Fake {
            path,
            ..Fake::default()
        })
    }

    #[test]
    fn a_service_with_a_short_name_is_not_a_game() {
        for path in [
            r"C:\Program Files (x86)\Intel\Management Engine Components\LHS\LHS.exe",
            r"C:\Windows\System32\DriverStore\lhs.inf\LHS.exe",
            "LHS.exe",
            r"C:\Users\Hero\AppData\Local\LHS.exe",
        ] {
            let program = Fake {
                path,
                description: "Local Host Service",
                ..Fake::default()
            };
            assert_eq!(found(program), None, "{path}");
        }
    }

    #[test]
    fn a_short_name_needs_the_right_folder_or_description() {
        let game = Some("Last Hero Standing".to_owned());
        assert_eq!(at(r"D:\Jeux\Last Hero Standing\lhs.exe"), game);
        let program = Fake {
            path: r"D:\Divers\lhs.exe",
            description: "Last Hero Standing Client",
            ..Fake::default()
        };
        assert_eq!(found(program), game);
    }

    #[test]
    fn vague_names_need_the_right_folder() {
        assert_eq!(at(r"C:\Outils\Bin\configurator.exe"), None);
        assert_eq!(
            at(r"D:\Sorceleur\bin\configurator.exe").as_deref(),
            Some("Sorceleur")
        );
    }

    #[test]
    fn excluded_programs_and_launchers_are_ignored() {
        for path in [
            r"D:\Installateur\install.exe",
            r"D:\Installateur\VCRedist_x64.exe",
            r"D:\Royaume\royaume_start.exe",
        ] {
            assert_eq!(at(path), None, "{path}");
        }
    }

    #[test]
    fn steam_number_decides_first() {
        let program = |path, steam| Fake {
            path,
            steam: Some(steam),
            ..Fake::default()
        };
        let path = r"D:\Steam\steamapps\common\X\lhs.exe";
        assert_eq!(
            found(program(path, "777")).as_deref(),
            Some("Steam seulement")
        );
        assert_eq!(found(program(path, "1")), None);
    }

    #[test]
    fn steam_number_is_read_from_the_library() {
        let folder = tempfile::tempdir().unwrap();
        let apps = folder.path().join("SteamApps");
        fs::create_dir(&apps).unwrap();
        for (id, name) in [("220", "Demi Vie"), ("777", "Autre")] {
            let text = format!(
                "\"AppState\"\n{{\n\t\"appid\"\t\t\"{id}\"\n\t\"installdir\"\t\t\"{name}\"\n}}"
            );
            fs::write(apps.join(format!("appmanifest_{id}.acf")), text).unwrap();
        }
        let path = |name: &str| format!(r"{}\common\{name}\bin\jeu.exe", apps.display());
        assert_eq!(steam_id(&path("demi vie")).as_deref(), Some("220"));
        assert_eq!(steam_id(&path("Inconnu")), None);
        assert_eq!(steam_id(r"C:\Jeux\jeu.exe"), None);
    }

    #[test]
    fn java_games_are_found_whatever_starts_them() {
        for (path, command) in [
            (
                r"C:\Jeux\bin\javaw.exe",
                "javaw -cp a.jar net.minecraft.client.main.Main --version 1",
            ),
            (r"C:\Java\bin\javaw.exe", "javaw Chargeur --assetIndex 17"),
            (r"C:\Java\bin\java.exe", "java Autre --assetIndex 5"),
            (
                r"C:\Java\bin\javaw.exe",
                "javaw org.prismlauncher.EntryPoint",
            ),
        ] {
            let program = Fake {
                path,
                command,
                ..Fake::default()
            };
            assert_eq!(found(program).as_deref(), Some("Cubes"), "{command}");
        }
        for command in ["java -jar serveur.jar nogui", "javaw -jar editeur.jar", ""] {
            for path in [r"C:\Java\bin\javaw.exe", r"C:\Java\bin\java.exe"] {
                let program = Fake {
                    path,
                    command,
                    ..Fake::default()
                };
                assert_eq!(found(program), None, "{command}");
            }
        }
        assert_eq!(
            at(r"D:\Pixel Knights\java_vm\bin\javaw.exe").as_deref(),
            Some("Pixel Knights")
        );
    }

    #[test]
    fn arguments_choose_between_games_sharing_a_program() {
        let path = r"D:\Demi Vie\dv2.exe";
        let program = Fake {
            path,
            command: "dv2.exe -game mod",
            ..Fake::default()
        };
        assert_eq!(found(program).as_deref(), Some("Demi Vie Mod"));
        assert_eq!(at(path).as_deref(), Some("Demi Vie"));
    }

    #[test]
    fn only_whole_folder_names_match() {
        assert_eq!(at(r"D:\Win64\Royaume.exe").as_deref(), Some("Royaume"));
        assert_eq!(at(r"D:\autre-win64\royaume.exe"), None);
        assert_eq!(at(r"D:\royaume.exe"), None);
    }

    #[test]
    fn command_line_is_read_only_when_a_game_needs_it() {
        for path in [
            r"C:\Windows\explorer.exe",
            r"D:\win64\royaume.exe",
            r"C:\navigateur.exe",
        ] {
            found(Fake {
                path,
                silent: true,
                ..Fake::default()
            });
        }
    }

    #[test]
    fn saved_list_is_read_back_and_an_old_one_is_not() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("games.json");
        assert!(!is_recent(&file) && read(&file).is_none());
        fs::write(&file, serde_json::to_vec(&lists()).unwrap()).unwrap();
        assert!(is_recent(&file));
        assert_eq!(read(&file), Some(lists()));
        fs::write(&file, GAMES).unwrap();
        assert_eq!(read(&file), None);
    }
}

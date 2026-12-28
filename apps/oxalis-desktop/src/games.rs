// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sysinfo::{Pid, Process, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::State;
use winsafe::{EnumWindows, HVERSIONINFO, HWND};

use crate::game_list::{self, Index, Program};
use crate::journal::log_warning;

pub const FILE_NAME: &str = "games.json";

const RETRY_AFTER: Duration = Duration::from_secs(10 * 60);
const MIN_WINDOW_SIZE: i32 = 100;
const MAX_PARENTS: usize = 8;
const STORE_FRAME: &str = "ApplicationFrameWindow";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Game {
    id: String,
    name: String,
    started: u64,
    pid: u32,
}

struct Running {
    pid: Pid,
    path: String,
}

impl Program for Running {
    fn path(&self) -> &str {
        &self.path
    }

    fn command(&self) -> String {
        command_line(self.pid)
    }

    fn description(&self) -> String {
        file_description(&self.path).unwrap_or_default()
    }

    fn steam_id(&self) -> Option<String> {
        game_list::steam_id(&self.path)
    }
}

fn file_description(path: &str) -> Option<String> {
    let version = HVERSIONINFO::GetFileVersionInfo(path).ok()?;
    let language = *version.langs_and_cps().ok()?.first()?;
    let texts = ["ProductName", "FileDescription"]
        .map(|name| version.str_val(language, name).unwrap_or_default());
    Some(texts.join(" "))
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

fn is_real_window(window: &HWND) -> bool {
    window.IsWindowVisible()
        && (window.IsIconic()
            || window.GetWindowRect().is_ok_and(|area| {
                area.right - area.left >= MIN_WINDOW_SIZE
                    && area.bottom - area.top >= MIN_WINDOW_SIZE
            }))
}

fn programs_with_window() -> HashSet<Pid> {
    let mut programs = HashSet::new();
    let mut add = |window: &HWND| {
        programs.insert(Pid::from_u32(window.GetWindowThreadProcessId().1));
    };
    let result = EnumWindows(|window| {
        if is_real_window(&window) {
            add(&window);
            if window.GetClassName().is_ok_and(|name| name == STORE_FRAME) {
                window.EnumChildWindows(|child| {
                    add(&child);
                    true
                });
            }
        }
        true
    });
    if let Err(error) = result {
        log_warning!("fenêtres ouvertes impossibles à lire : {error}");
    }
    programs
}

fn has_window(pid: Pid, processes: &HashMap<Pid, Process>, with_window: &HashSet<Pid>) -> bool {
    with_window.iter().any(|owner| {
        std::iter::successors(Some(*owner), |child| processes.get(child)?.parent())
            .take(MAX_PARENTS)
            .any(|parent| parent == pid)
    })
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs())
}

#[derive(Default)]
struct Session {
    checked: bool,
    since: Option<u64>,
    absent: bool,
}

impl Session {
    fn update(&mut self, open: bool, program_started: u64, now: u64) -> Option<u64> {
        let first = !std::mem::replace(&mut self.checked, true);
        if open {
            self.absent = false;
            let known = first && (1..=now).contains(&program_started);
            return Some(
                *self
                    .since
                    .get_or_insert(if known { program_started } else { now }),
            );
        }
        if std::mem::replace(&mut self.absent, true) {
            self.since = None;
        }
        None
    }
}

struct Known {
    started: u64,
    game: Option<(String, String)>,
    session: Session,
}

#[derive(Default)]
struct Watch {
    system: System,
    index: Option<Index>,
    known: HashMap<Pid, Known>,
    retry: Option<Instant>,
}

impl Watch {
    fn scan(&mut self, with_window: impl FnOnce() -> HashSet<Pid>) -> Option<Game> {
        let index = self.index.as_ref()?;
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .without_tasks()
                .with_exe(UpdateKind::OnlyIfNotSet),
        );
        let processes = self.system.processes();
        self.known.retain(|pid, known| {
            processes
                .get(pid)
                .is_some_and(|process| process.start_time() == known.started)
        });
        for (pid, process) in processes {
            self.known.entry(*pid).or_insert_with(|| Known {
                started: process.start_time(),
                game: process.exe().and_then(|path| {
                    index.find(&Running {
                        pid: *pid,
                        path: path.to_string_lossy().into_owned(),
                    })
                }),
                session: Session::default(),
            });
        }
        if self.known.values().all(|known| known.game.is_none()) {
            return None;
        }
        let with_window = with_window();
        let now = now();
        let open: Vec<Game> = self
            .known
            .iter_mut()
            .filter_map(|(pid, known)| {
                let (id, name) = known.game.as_ref()?;
                let open = has_window(*pid, processes, &with_window);
                let started = known.session.update(open, known.started, now)?;
                Some(Game {
                    id: id.clone(),
                    name: name.clone(),
                    started: started * 1000,
                    pid: pid.as_u32(),
                })
            })
            .collect();
        let last = open.iter().max_by_key(|game| (game.started, game.pid))?;
        open.iter()
            .filter(|game| game.id == last.id)
            .min_by_key(|game| (game.started, game.pid))
            .cloned()
    }
}

pub struct Detector {
    file: PathBuf,
    watch: Arc<Mutex<Watch>>,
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
        let index = game_list::load(&detector.file).await;
        detector.watch.lock().map_err(crate::command_error)?.index = index;
    }
    let watch = detector.watch.clone();
    tauri::async_runtime::spawn_blocking(move || {
        watch
            .lock()
            .map(|mut watch| watch.scan(programs_with_window))
            .map_err(crate::command_error)
    })
    .await
    .map_err(crate::command_error)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_sees_a_running_program() {
        let path = std::env::current_exe().unwrap();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let mut watch = Watch {
            index: Some(game_list::single(&name)),
            ..Watch::default()
        };
        let me = Pid::from_u32(std::process::id());
        assert_eq!(watch.scan(HashSet::new), None);
        let game = watch.scan(|| HashSet::from([me])).unwrap();
        assert_eq!((game.id.as_str(), game.name.as_str()), ("9", "Test"));
        assert!(game.started > 1_600_000_000_000);
        assert_eq!(watch.scan(|| HashSet::from([me])), Some(game));
        assert_eq!(watch.scan(HashSet::new), None);
    }

    #[test]
    fn a_game_left_in_the_background_is_not_being_played() {
        let mut session = Session::default();
        assert_eq!(session.update(false, 100, 7300), None);
        assert_eq!(session.update(true, 100, 7400), Some(7400));
        assert_eq!(session.update(true, 100, 7415), Some(7400));
        assert_eq!(session.update(false, 100, 7430), None);
        assert_eq!(session.update(true, 100, 7445), Some(7400));
        assert_eq!(session.update(false, 100, 7460), None);
        assert_eq!(session.update(false, 100, 7475), None);
        assert_eq!(session.update(true, 100, 9000), Some(9000));
    }

    #[test]
    fn an_unknown_start_is_never_shown_as_1970() {
        assert_eq!(Session::default().update(true, 0, 7300), Some(7300));
        assert_eq!(Session::default().update(true, 9000, 7300), Some(7300));
    }

    #[test]
    fn a_program_describes_itself() {
        let root = std::env::var("SystemRoot").unwrap();
        let text = file_description(&format!(r"{root}\explorer.exe")).unwrap();
        assert!(text.contains("Windows"), "{text}");
        assert_eq!(file_description(r"C:\absent.exe"), None);
    }

    #[test]
    fn a_game_opened_before_oxalis_keeps_its_time() {
        assert_eq!(Session::default().update(true, 100, 7300), Some(100));
    }
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, MutexGuard, OnceLock, TryLockError};
use std::time::{SystemTime, UNIX_EPOCH};

use oxalis_config::Config;
use regex::{Captures, Regex};
use serde::Serialize;
use tauri::{AppHandle, State};

const FOLDER: &str = "logs";
const FILE: &str = "oxalis.log";
const OLD_FILE: &str = "oxalis.old.log";
const MAX_FILE_BYTES: u64 = 128 * 1024;
const MAX_PER_RUN: usize = 300;
const MAX_MESSAGE_CHARS: usize = 400;
const REPORT_LINES: usize = 120;
const ASKED: &str = "rapport proposé";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Info,
    Warning,
    Error,
}

impl Level {
    fn name(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Warning => "alerte",
            Self::Error => "erreur",
        }
    }
}

macro_rules! log_warning {
    ($($arg:tt)*) => {
        $crate::journal::record($crate::journal::Level::Warning, &format!($($arg)*))
    };
}

macro_rules! log_error {
    ($($arg:tt)*) => {
        $crate::journal::record($crate::journal::Level::Error, &format!($($arg)*))
    };
}

pub(crate) use {log_error, log_warning};

#[derive(Debug, Default)]
struct Asking {
    seen: HashSet<String>,
    pending: bool,
}

impl Asking {
    fn observe(&mut self, line: &str) {
        let Some((_, rest)) = line.split_once(' ') else {
            return;
        };
        if rest.starts_with("erreur ") {
            if self.seen.insert(line.to_owned()) {
                self.pending = true;
            }
        } else if rest.strip_prefix("info ") == Some(ASKED) {
            self.pending = false;
        }
    }
}

#[derive(Debug)]
struct Journal {
    folder: PathBuf,
    home: Option<String>,
    asking: Asking,
    written: HashSet<String>,
    asked: bool,
}

impl Journal {
    fn open(folder: PathBuf, home: Option<String>) -> Self {
        let mut journal = Self {
            folder,
            home,
            asking: Asking::default(),
            written: HashSet::new(),
            asked: false,
        };
        for line in journal.lines() {
            if let Some((_, entry)) = line.split_once(' ') {
                journal.asking.observe(entry);
            }
        }
        journal
    }

    fn lines(&self) -> Vec<String> {
        [OLD_FILE, FILE]
            .iter()
            .filter_map(|name| fs::read(self.folder.join(name)).ok())
            .flat_map(|bytes| {
                String::from_utf8_lossy(&bytes)
                    .lines()
                    .map(str::to_owned)
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    fn add(&mut self, level: Level, message: &str) {
        let entry = format!(
            "{} {} {}",
            env!("CARGO_PKG_VERSION"),
            level.name(),
            clean(message, self.home.as_deref())
        );
        if self.written.len() >= MAX_PER_RUN || !self.written.insert(entry.clone()) {
            return;
        }
        self.asking.observe(&entry);
        if let Err(error) = self.append(&format!("{} {entry}\n", timestamp(SystemTime::now()))) {
            eprintln!("[oxalis] journal impossible à écrire : {error}");
        }
    }

    fn append(&self, line: &str) -> std::io::Result<()> {
        fs::create_dir_all(&self.folder)?;
        let path = self.folder.join(FILE);
        if fs::metadata(&path).is_ok_and(|file| file.len() > MAX_FILE_BYTES) {
            fs::rename(&path, self.folder.join(OLD_FILE))?;
        }
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?
            .write_all(line.as_bytes())
    }

    fn take_problem(&mut self) -> bool {
        if self.asked || !self.asking.pending {
            return false;
        }
        self.asked = true;
        self.written.remove(&format!(
            "{} {} {ASKED}",
            env!("CARGO_PKG_VERSION"),
            Level::Info.name()
        ));
        self.add(Level::Info, ASKED);
        self.asking.pending = false;
        true
    }
}

static JOURNAL: OnceLock<Mutex<Journal>> = OnceLock::new();

fn journal() -> Option<MutexGuard<'static, Journal>> {
    let journal = JOURNAL.get()?;
    Some(
        journal
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()),
    )
}

pub fn open(folder: &Path) {
    let home = std::env::var("USERPROFILE").ok();
    let _ = JOURNAL.set(Mutex::new(Journal::open(folder.join(FOLDER), home)));
}

pub fn record(level: Level, message: &str) {
    eprintln!("[oxalis] {message}");
    if let Some(mut journal) = journal() {
        journal.add(level, message);
    }
}

pub fn watch_panics() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        previous(info);
        let reason = info
            .payload_as_str()
            .unwrap_or("raison inconnue")
            .to_owned();
        let place = info
            .location()
            .map(|place| format!("{}:{}", place.file(), place.line()))
            .unwrap_or_default();
        let guard = JOURNAL.get().map(Mutex::try_lock);
        if let Some(Ok(mut journal)) = guard {
            journal.add(Level::Error, &format!("arrêt brutal ({place}) : {reason}"));
        } else if let Some(Err(TryLockError::Poisoned(poisoned))) = guard {
            poisoned
                .into_inner()
                .add(Level::Error, &format!("arrêt brutal ({place}) : {reason}"));
        }
    }));
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("motif de nettoyage invalide")
}

static ADDRESS: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r#"(?i)\b([a-z][a-z0-9+.-]*://)(?:[^\s/@"'<>]*@)?([^\s/?#@"'<>()]+)(?:[/?#][^\s"'<>()]*)?"#,
    )
});
static USER_FOLDER: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"(?i)\b[a-z]:[\\/]+users[\\/]+[^\\/:*?"<>|\r\n]+"#));
static EMAIL: LazyLock<Regex> = LazyLock::new(|| pattern(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"));
static IP: LazyLock<Regex> = LazyLock::new(|| pattern(r"\b\d{1,3}(?:\.\d{1,3}){3}\b"));
static LONG_WORD: LazyLock<Regex> = LazyLock::new(|| pattern(r"[A-Za-z0-9_.+/=-]{24,}"));
static ID: LazyLock<Regex> = LazyLock::new(|| pattern(r"\d{15,}"));

fn clean(message: &str, home: Option<&str>) -> String {
    let mut text: String = message
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    if let Some(home) = home.filter(|home| home.len() > 3) {
        text = text.replace(home, "%USERPROFILE%");
    }
    let text = USER_FOLDER.replace_all(&text, "%USERPROFILE%");
    let text = ADDRESS.replace_all(&text, "$1$2");
    let text = EMAIL.replace_all(&text, "<courriel>");
    let text = IP.replace_all(&text, "<ip>");
    let text = LONG_WORD.replace_all(&text, |found: &Captures<'_>| {
        if found[0].contains(|c: char| c.is_ascii_digit()) {
            "<masqué>".to_owned()
        } else {
            found[0].to_owned()
        }
    });
    let text = ID.replace_all(&text, "<id>");
    match text.char_indices().nth(MAX_MESSAGE_CHARS) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.into_owned(),
    }
}

fn timestamp(now: SystemTime) -> String {
    let seconds = now
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    let (day, time) = (seconds / 86_400, seconds % 86_400);
    let z = day + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{:02}T{:02}:{:02}:{:02}Z",
        doy - (153 * mp + 2) / 5 + 1,
        time / 3_600,
        time / 60 % 60,
        time % 60
    )
}

fn issues_url(updater: Option<&serde_json::Value>) -> Option<String> {
    let endpoint = updater?["endpoints"].as_array()?.first()?.as_str()?;
    let path = endpoint.strip_prefix("https://github.com/")?;
    let mut parts = path.split('/');
    let (owner, name) = (parts.next()?, parts.next()?);
    (!owner.is_empty() && !name.is_empty() && parts.next() == Some("releases"))
        .then(|| format!("https://github.com/{owner}/{name}/issues/new"))
}

fn describe(config: &Config, personal: &[String]) -> String {
    let general = &config.general;
    let client = match general.client_url.as_str() {
        "https://discord.com/app" => "stable",
        "https://ptb.discord.com/app" => "ptb",
        "https://canary.discord.com/app" => "canary",
        _ => "adresse personnalisée",
    };
    let options = serde_json::to_value(general)
        .ok()
        .and_then(|value| {
            let on = value.as_object()?.iter();
            Some(
                on.filter(|(_, value)| value.as_bool() == Some(true))
                    .map(|(name, _)| name.as_str())
                    .collect::<Vec<_>>()
                    .join(", "),
            )
        })
        .unwrap_or_default();
    let (own, built_in): (Vec<_>, Vec<_>) = config
        .plugins
        .iter()
        .filter(|(_, plugin)| plugin.enabled)
        .map(|(id, _)| id.as_str())
        .partition(|id| personal.iter().any(|own| own == id));
    format!(
        "Discord : {client}\nOptions activées : {options}\nPlugins activés : {}\nPlugins personnels activés : {}",
        built_in.join(", "),
        own.len()
    )
}

#[derive(Debug, Serialize)]
pub struct ReportView {
    text: String,
    issues: Option<String>,
}

#[tauri::command]
pub fn log_problem(message: String, serious: bool) {
    record(
        if serious {
            Level::Error
        } else {
            Level::Warning
        },
        &message,
    );
}

#[tauri::command]
pub fn take_problem() -> bool {
    journal().is_some_and(|mut journal| journal.take_problem())
}

#[tauri::command]
pub fn get_report(app: AppHandle, state: State<'_, crate::AppState>) -> Result<ReportView, String> {
    let config = state.config.load().map_err(crate::command_error)?;
    let engine = tauri::webview_version().unwrap_or_else(|_| "inconnu".to_owned());
    let lines = journal().map(|journal| journal.lines()).unwrap_or_default();
    let recent = &lines[lines.len().saturating_sub(REPORT_LINES)..];
    let journal = if recent.is_empty() {
        "aucun problème noté".to_owned()
    } else {
        recent.join("\n")
    };
    let personal = state.personal.lock().map_err(crate::command_error)?;
    Ok(ReportView {
        text: format!(
            "Oxalis {}\nWebView2 : {engine}\n{}\n\nJournal :\n{journal}",
            env!("CARGO_PKG_VERSION"),
            describe(&config, &personal.ids),
        ),
        issues: issues_url(app.config().plugins.0.get("updater")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn private_data_is_removed() {
        let home = Some(r"C:\Users\Zoé Martin");
        for (message, expected) in [
            (
                "lien https://discord.com/channels/123/456?x=1 refusé",
                "lien https://discord.com refusé",
            ),
            (
                "voir https://moi:secret@exemple.fr/a (ici)",
                "voir https://exemple.fr (ici)",
            ),
            (
                r"C:\Users\Zoé Martin\AppData\x.toml illisible",
                r"%USERPROFILE%\AppData\x.toml illisible",
            ),
            (r"C:\Users\autre\x", r"%USERPROFILE%\x"),
            ("compte 638010023087177729 absent", "compte <id> absent"),
            (
                concat!(
                    "jeton MTIzNDU2Nzg5MDEyMzQ1Njc4",
                    ".",
                    "GabcdE",
                    ".",
                    "abcdefghijklmnopqrstuvwxyz0123456789 !"
                ),
                "jeton <masqué> !",
            ),
            ("à zoe.martin@exemple.fr", "à <courriel>"),
            ("depuis 192.168.1.20", "depuis <ip>"),
            ("deux\nlignes", "deux lignes"),
        ] {
            assert_eq!(clean(message, home), expected);
        }
    }

    #[test]
    fn useful_messages_are_kept() {
        for message in [
            "patch à mettre à jour (member-count) : le module 913077 a changé.",
            "TypeError: Cannot read properties of undefined (reading 'getMemberCount')",
            "erreur inattendue (oxalis-plugins/valid-mentions/script.js:12)",
        ] {
            assert_eq!(clean(message, None), message);
        }
        assert_eq!(clean(&"é".repeat(1000), None).chars().count(), 401);
    }

    #[test]
    fn dates_are_utc() {
        for (seconds, expected) in [
            (0, "1970-01-01T00:00:00Z"),
            (951_782_400, "2000-02-29T00:00:00Z"),
            (1_798_308_245, "2026-12-26T18:04:05Z"),
        ] {
            assert_eq!(
                timestamp(UNIX_EPOCH + Duration::from_secs(seconds)),
                expected
            );
        }
    }

    #[test]
    fn a_problem_is_offered_once() {
        let folder = tempfile::tempdir().unwrap();
        let open = || Journal::open(folder.path().join(FOLDER), None);

        let mut first = open();
        first.add(Level::Warning, "détail");
        assert!(!first.take_problem(), "une alerte ne dérange pas");
        first.add(Level::Error, "panne");
        first.add(Level::Error, "panne");
        assert_eq!(first.lines().len(), 2, "un message n'est noté qu'une fois");
        assert!(first.take_problem());
        first.add(Level::Error, "autre panne");
        assert!(!first.take_problem(), "une seule question par lancement");

        assert!(open().take_problem());
        let mut third = open();
        third.add(Level::Error, "panne");
        assert!(!third.take_problem(), "problème déjà proposé");
    }

    #[test]
    fn a_problem_noted_before_a_crash_is_offered_next_time() {
        let folder = tempfile::tempdir().unwrap();
        Journal::open(folder.path().into(), None).add(Level::Error, "arrêt brutal");
        assert!(Journal::open(folder.path().into(), None).take_problem());
        assert!(!Journal::open(folder.path().into(), None).take_problem());
    }

    #[test]
    fn the_journal_stays_small() {
        let folder = tempfile::tempdir().unwrap();
        let mut journal = Journal::open(folder.path().into(), None);
        for i in 0..MAX_PER_RUN + 50 {
            journal.add(Level::Warning, &format!("message {i}"));
        }
        assert_eq!(journal.lines().len(), MAX_PER_RUN);

        fs::write(
            folder.path().join(FILE),
            "x".repeat(MAX_FILE_BYTES as usize + 1),
        )
        .unwrap();
        journal.append("neuf\n").unwrap();
        assert_eq!(
            fs::read_to_string(folder.path().join(FILE)).unwrap(),
            "neuf\n"
        );
        assert!(folder.path().join(OLD_FILE).exists());
    }

    #[test]
    fn the_report_goes_to_the_update_repository() {
        let updater = |endpoint: &str| serde_json::json!({ "endpoints": [endpoint] });
        assert_eq!(
            issues_url(Some(&updater(
                "https://github.com/exemple/oxalis/releases/latest/download/latest.json"
            )))
            .as_deref(),
            Some("https://github.com/exemple/oxalis/issues/new")
        );
        for other in ["https://exemple.fr/a/b/releases/x", "https://github.com/a"] {
            assert_eq!(issues_url(Some(&updater(other))), None);
        }
        assert_eq!(
            issues_url(Some(&serde_json::json!({ "endpoints": [] }))),
            None
        );
        assert_eq!(issues_url(None), None);
    }

    #[test]
    fn the_description_has_no_personal_name() {
        let mut config = Config::default();
        config.set_plugin_enabled("double-click", true);
        config.set_plugin_enabled("dossier-de-zoe", true);
        config.general.client_url = "https://discord.com/channels/1/2".to_owned();
        let text = describe(&config, &["dossier-de-zoe".to_owned()]);
        assert!(text.contains("double-click") && text.contains("personnels activés : 1"));
        assert!(text.contains("custom_titlebar"));
        assert!(!text.contains("zoe") && !text.contains("channels"));
    }
}

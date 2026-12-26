// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::path::{Path, PathBuf};

use tauri::Webview;
use tauri::webview::DownloadEvent;

use crate::journal::log_warning;

fn free_path(path: &Path, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path
        .extension()
        .map(|extension| format!(".{}", extension.to_string_lossy()))
        .unwrap_or_default();
    std::iter::once(path.to_path_buf())
        .chain((1..).map(|n| path.with_file_name(format!("{stem} ({n}){extension}"))))
        .find(|candidate| !taken(candidate))
        .unwrap_or_else(|| path.to_path_buf())
}

fn finished_script(path: Option<&Path>) -> String {
    let name = path
        .and_then(Path::file_name)
        .map(|name| name.to_string_lossy());
    let detail = serde_json::json!({ "detail": name });
    format!("window.dispatchEvent(new CustomEvent('oxalis:download', {detail}))")
}

pub fn on_download(webview: &Webview, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { destination, .. } => {
            *destination = free_path(destination, |path| path.exists());
        }
        DownloadEvent::Finished { path, success, .. } => {
            let script = finished_script(path.as_deref().filter(|_| success));
            if let Err(error) = webview.eval(script) {
                log_warning!("fin de téléchargement non affichée : {error}");
            }
        }
        _ => {}
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_files_are_never_replaced() {
        let folder = Path::new("dossier");
        let pick = |name: &str, existing: &[&str]| {
            free_path(&folder.join(name), |path| {
                existing.iter().any(|other| path == folder.join(other))
            })
        };
        assert_eq!(pick("a.png", &[]), folder.join("a.png"));
        assert_eq!(pick("a.png", &["a.png"]), folder.join("a (1).png"));
        assert_eq!(
            pick("a.png", &["a.png", "a (1).png"]),
            folder.join("a (2).png")
        );
        assert_eq!(pick("notes", &["notes"]), folder.join("notes (1)"));
    }

    #[test]
    fn file_names_cannot_run_code() {
        assert!(finished_script(None).contains(r#"{"detail":null}"#));
        let script = finished_script(Some(Path::new(r#"a"}));alert(1);(({"b.png"#)));
        assert!(script.contains(r#""a\"}));alert(1);(({\"b.png""#));
    }
}

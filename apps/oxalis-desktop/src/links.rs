// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::io;
use std::path::PathBuf;
use std::process::Command;

use tauri::Url;
use winsafe::{HKEY, co};

use crate::journal::log_warning;

const QUESTS: &str = "discord://-/quest-home";
const DISCORD_COMMAND: &str = r"discord\shell\open\command";

fn is_external_link(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
}

pub fn open_external(url: &Url) {
    let site = url.host_str().unwrap_or("sans site");
    if !is_external_link(url) {
        log_warning!("lien refusé : {} ({site})", url.scheme());
        return;
    }
    if let Err(err) = open_with_windows(url.as_str()) {
        log_warning!("ouverture du lien impossible ({site}) : {err}");
    }
}

fn open_with_windows(address: &str) -> io::Result<()> {
    let system = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    Command::new(PathBuf::from(system).join(r"System32\rundll32.exe"))
        .arg("url.dll,FileProtocolHandler")
        .arg(address)
        .spawn()
        .map(drop)
}

#[tauri::command]
pub fn open_quests() -> Result<bool, String> {
    let installed = HKEY::CLASSES_ROOT
        .RegOpenKeyEx(
            Some(DISCORD_COMMAND),
            co::REG_OPTION::default(),
            co::KEY::READ,
        )
        .is_ok();
    if installed {
        open_with_windows(QUESTS).map_err(|err| err.to_string())?;
    }
    Ok(installed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accepted(raw: &str) -> bool {
        is_external_link(&Url::parse(raw).unwrap())
    }

    #[test]
    fn https_links_are_opened() {
        for ok in [
            "https://support.discord.com/hc/fr",
            "https://example.com/page?a=1&b=deux%20mots#ancre",
            "https://example.com:8443/",
        ] {
            assert!(accepted(ok), "{ok}");
        }
    }

    #[test]
    fn other_links_are_refused() {
        for bad in [
            "http://example.com/",
            "about:blank",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "data:text/html,x",
            "ms-settings:privacy",
            "discord://app",
            "https://discord.com@evil.example/",
            "https://user:secret@example.com/",
        ] {
            assert!(!accepted(bad), "{bad}");
        }
    }
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::path::PathBuf;
use std::process::Command;

use tauri::Url;

use crate::journal::log_warning;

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
    let system = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let rundll32 = PathBuf::from(system).join(r"System32\rundll32.exe");
    if let Err(err) = Command::new(rundll32)
        .arg("url.dll,FileProtocolHandler")
        .arg(url.as_str())
        .spawn()
    {
        log_warning!("ouverture du lien impossible ({site}) : {err}");
    }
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

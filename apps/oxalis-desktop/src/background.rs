// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};

use tauri::{Webview, WebviewWindow, WindowEvent};

use crate::journal::log_warning;

pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,IntensiveWakeUpThrottling --disable-quic --autoplay-policy=no-user-gesture-required";

const REVEAL_AFTER: Duration = Duration::from_millis(1500);

pub fn reveal(window: &WebviewWindow) {
    if !window.is_visible().unwrap_or(false)
        && let Err(error) = window.show()
    {
        log_warning!("fenêtre impossible à afficher : {error}");
    }
}

pub fn reveal_later(window: WebviewWindow) {
    thread::spawn(move || {
        thread::sleep(REVEAL_AFTER);
        reveal(&window);
    });
}

pub fn follow_window(window: &WebviewWindow) {
    let handle = window.clone();
    let hidden = AtomicBool::new(false);
    window.on_window_event(move |event| {
        if !matches!(event, WindowEvent::Resized(_)) {
            return;
        }
        let minimized = handle.is_minimized().unwrap_or(false);
        if hidden.swap(minimized, Ordering::Relaxed) == minimized {
            return;
        }
        let page: &Webview = handle.as_ref();
        let result = if minimized { page.hide() } else { page.show() };
        if let Err(error) = result {
            log_warning!("affichage de la page impossible à changer : {error}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_args_keep_what_wry_sets_by_default() {
        assert!(BROWSER_ARGS.contains("--autoplay-policy=no-user-gesture-required"));
        for feature in ["msWebOOUI", "msPdfOOUI", "msSmartScreenProtection"] {
            assert!(BROWSER_ARGS.contains(feature), "{feature}");
        }
        assert_eq!(BROWSER_ARGS.matches("--disable-features=").count(), 1);
    }

    #[test]
    fn images_never_wait_for_a_stalled_http3_connection() {
        assert!(
            BROWSER_ARGS
                .split_whitespace()
                .any(|arg| arg == "--disable-quic")
        );
    }
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod background;
mod badge;
mod boot;
mod downloads;
mod game_list;
mod games;
mod journal;
mod library;
mod links;
mod plugins;
mod shared;
mod spelling;
mod updates;
mod user_plugins;

use std::error::Error;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use oxalis_config::{CONFIG_FILE_NAME, CURRENT_SCHEMA, Config, ConfigStore};
use oxalis_core::api::{Author, Permission, PluginManifest, Setting, SettingValue};
use oxalis_core::{PluginManager, PluginState};
use serde::Serialize;
use tauri::menu::{MenuBuilder, PredefinedMenuItem};
use tauri::webview::NewWindowResponse;
use tauri::{
    Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use journal::{log_error, log_warning};

const RUNNER_JS: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../runner/dist/oxalis-runner.js"
));

struct AppState {
    plugins: Mutex<PluginManager>,
    config: ConfigStore,
    user_plugins: PathBuf,
    personal: Mutex<Personal>,
    always_on_top: Arc<AtomicBool>,
}

struct Personal {
    ids: Vec<String>,
    broken: Vec<user_plugins::Broken>,
}

impl Personal {
    fn forget(&mut self, manager: &mut PluginManager, id: &str) -> Result<(), String> {
        if self.ids.iter().any(|known| known == id) {
            manager.unregister(id).map_err(command_error)?;
        }
        self.ids.retain(|known| known != id);
        self.broken.retain(|broken| broken.folder != id);
        Ok(())
    }
}

impl AppState {
    fn switch_off(&self, id: &str) -> Result<(), String> {
        let mut config = self.config.load().map_err(command_error)?;
        if config.plugin_choice(id) == Some(true) {
            config.set_plugin_enabled(id, false);
            self.config.save(&config).map_err(command_error)?;
        }
        Ok(())
    }

    fn add_plugin(
        &self,
        id: &str,
        place: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut manager = self.plugins.lock().map_err(command_error)?;
        let mut personal = self.personal.lock().map_err(command_error)?;
        let folder = self.user_plugins.join(id);
        if manager.state(id).is_some() && !personal.ids.iter().any(|known| known == id) {
            return Err("ce plugin est fourni avec Oxalis".to_owned());
        }
        std::fs::create_dir_all(&self.user_plugins).map_err(command_error)?;
        if !folder.exists() {
            self.switch_off(id)?;
        }
        place(&self.user_plugins)?;
        personal.forget(&mut manager, id)?;
        user_plugins::register_plugin(&mut manager, &folder, id)?;
        personal.ids.push(id.to_owned());
        Ok(())
    }

    fn forget_plugin(
        &self,
        id: &str,
        remove: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut manager = self.plugins.lock().map_err(command_error)?;
        let mut personal = self.personal.lock().map_err(command_error)?;
        remove(&self.user_plugins)?;
        personal.forget(&mut manager, id)?;
        self.switch_off(id)
    }
}

fn update_always_on_top(window: &WebviewWindow, wanted: bool) {
    let on_top = wanted && !window.is_maximized().unwrap_or(false);
    if window.is_always_on_top().unwrap_or(!on_top) != on_top
        && let Err(error) = window.set_always_on_top(on_top)
    {
        log_warning!("premier plan impossible à changer : {error}");
    }
}

fn command_error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[derive(Debug, Serialize)]
struct SettingView {
    #[serde(flatten)]
    setting: Setting,
    value: SettingValue,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PluginView {
    id: String,
    name: String,
    description: String,
    authors: Vec<Author>,
    version: String,
    dependencies: Vec<String>,
    permissions: Vec<String>,
    settings: Vec<SettingView>,
    required: bool,
    enabled: bool,
    state: String,
    error: Option<String>,
    forced_by_dependency: bool,
    personal: bool,
    library: bool,
    broken: bool,
}

fn permission_names(manifest: &PluginManifest) -> Vec<String> {
    manifest
        .permissions
        .iter()
        .map(|permission| match permission {
            Permission::ClientPatches => "client_patches",
            Permission::Styles => "styles",
            Permission::Scripts => "scripts",
            Permission::Storage => "storage",
            Permission::Notifications => "notifications",
            Permission::Clipboard => "clipboard",
            _ => "unknown",
        })
        .map(str::to_owned)
        .collect()
}

fn broken_view(broken: &user_plugins::Broken, folder: &Path) -> PluginView {
    PluginView {
        id: format!("!{}", broken.folder),
        name: broken.folder.clone(),
        description: String::new(),
        authors: Vec::new(),
        version: String::new(),
        dependencies: Vec::new(),
        permissions: Vec::new(),
        settings: Vec::new(),
        required: false,
        enabled: false,
        state: "failed".to_owned(),
        error: Some(broken.reason.clone()),
        forced_by_dependency: false,
        personal: true,
        library: library::is_intact(&folder.join(&broken.folder)),
        broken: true,
    }
}

fn plugin_view(
    manager: &PluginManager,
    config: &Config,
    personal: &Personal,
    folder: &Path,
) -> Vec<PluginView> {
    manager
        .plugins()
        .map(|(manifest, state)| {
            let is_personal = personal.ids.contains(&manifest.id);
            let (state, error) = match state {
                PluginState::Stopped => ("stopped".to_owned(), None),
                PluginState::Running => ("running".to_owned(), None),
                PluginState::Failed(reason) => ("failed".to_owned(), Some(reason.clone())),
            };
            PluginView {
                id: manifest.id.clone(),
                name: manifest.name.clone(),
                description: manifest.description.clone(),
                authors: manifest.authors.clone(),
                version: manifest.version.to_string(),
                dependencies: manifest.dependencies.clone(),
                permissions: permission_names(manifest),
                settings: manifest
                    .settings
                    .iter()
                    .map(|setting| SettingView {
                        value: setting.value(config.plugin_settings(&manifest.id)),
                        setting: setting.clone(),
                    })
                    .collect(),
                required: manifest.required,
                enabled: manifest.required
                    || config
                        .plugin_choice(&manifest.id)
                        .unwrap_or(manifest.enabled_by_default),
                forced_by_dependency: !manifest.required
                    && !config
                        .plugin_choice(&manifest.id)
                        .unwrap_or(manifest.enabled_by_default)
                    && manager.plugins().any(|(other, other_state)| {
                        *other_state == PluginState::Running
                            && other
                                .dependencies
                                .iter()
                                .any(|dependency| dependency == &manifest.id)
                    }),
                state,
                error,
                personal: is_personal,
                library: is_personal && library::is_intact(&folder.join(&manifest.id)),
                broken: false,
            }
        })
        .chain(
            personal
                .broken
                .iter()
                .map(|broken| broken_view(broken, folder)),
        )
        .collect()
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> Result<Config, String> {
    state.config.load().map_err(command_error)
}

#[tauri::command]
fn get_plugins(state: State<'_, AppState>) -> Result<Vec<PluginView>, String> {
    let config = state.config.load().map_err(command_error)?;
    let manager = state
        .plugins
        .lock()
        .map_err(|_| "verrou des plugins indisponible".to_owned())?;
    let personal = state.personal.lock().map_err(command_error)?;
    Ok(plugin_view(
        &manager,
        &config,
        &personal,
        &state.user_plugins,
    ))
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.request_restart();
}

#[tauri::command]
fn open_plugins_folder(state: State<'_, AppState>) -> Result<(), String> {
    user_plugins::open_folder(&state.user_plugins).map_err(command_error)
}

#[tauri::command]
fn save_config(
    config: Config,
    state: State<'_, AppState>,
    window: WebviewWindow,
) -> Result<(), String> {
    if config.schema_version > CURRENT_SCHEMA {
        return Err(format!(
            "schéma de configuration v{} non pris en charge (maximum v{})",
            config.schema_version, CURRENT_SCHEMA
        ));
    }
    boot::client_url(&config.general.client_url).map_err(command_error)?;
    state.config.save(&config).map_err(command_error)?;

    let on_top = config.general.always_on_top;
    state.always_on_top.store(on_top, Ordering::Relaxed);
    update_always_on_top(&window, on_top);
    Ok(())
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn Error>> {
    let folder = app.path().app_config_dir()?;
    journal::open(&folder);
    let store = ConfigStore::new(folder.join(CONFIG_FILE_NAME));
    let (config, broken) = store.load_or_recover()?;
    if let Some(path) = broken {
        log_error!("configuration illisible, mise de côté : {}", path.display());
    }

    let mut manager = PluginManager::new();
    plugins::register_builtin(&mut manager)?;
    let user_plugins = folder.join(user_plugins::FOLDER_NAME);
    if config.plugin_choice(user_plugins::OLD_EXAMPLE) != Some(true)
        && let Err(error) = user_plugins::remove_old_example(&user_plugins)
    {
        log_warning!("ancien plugin d'exemple impossible à retirer : {error}");
    }
    let (user_ids, broken) = user_plugins::register_folder(&mut manager, &user_plugins);
    for plugin in &broken {
        log_warning!("plugin « {} » refusé : {}", plugin.folder, plugin.reason);
    }
    let report = manager.start_enabled(&config);
    for (id, reason) in &report.failed {
        if user_ids.contains(id) {
            log_warning!("plugin personnel « {id} » non démarré : {reason}");
        } else {
            log_error!("plugin « {id} » non démarré : {reason}");
        }
    }

    let url = boot::client_url(&config.general.client_url)?;
    let features = boot::Features::from_config(&config.general);
    let script = boot::init_script(
        RUNNER_JS,
        &manager.active_patches(),
        &manager.active_assets(&config),
        config.general.safe_mode,
        features,
    )?;

    let quit = PredefinedMenuItem::quit(app, Some("Quitter"))?;
    let menu = MenuBuilder::new(app).item(&quit).build()?;
    app.set_menu(menu)?;

    let taskbar = badge::Taskbar::new(config.general.taskbar_badge, config.general.taskbar_flash);
    let on_title = taskbar.clone();

    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title("Oxalis")
        .inner_size(1280.0, 800.0)
        .min_inner_size(940.0, 500.0)
        .always_on_top(config.general.always_on_top)
        .decorations(!features.custom_titlebar)
        .background_color(tauri::window::Color(18, 18, 20, 255))
        .shadow(!features.custom_titlebar)
        .resizable(!features.custom_titlebar)
        .on_document_title_changed(move |window, title| {
            if let Some(taskbar) = &on_title {
                taskbar.title_changed(&window, &title);
            }
        })
        .on_navigation(|url| {
            let allowed = boot::is_allowed_url(url);
            if !allowed {
                let site = url.host_str().unwrap_or("sans site");
                log_warning!("navigation bloquée : {} ({site})", url.scheme());
            }
            allowed
        })
        .on_new_window(|url, _| {
            links::open_external(&url);
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| downloads::on_download(&webview, event))
        .disable_drag_drop_handler()
        .general_autofill_enabled(false)
        .additional_browser_args(background::BROWSER_ARGS)
        .initialization_script(&script)
        .build()?;
    if let Some(taskbar) = taskbar {
        let handle = window.clone();
        window.on_window_event(move |event| taskbar.window_event(&handle, event));
    }
    let always_on_top = Arc::new(AtomicBool::new(config.general.always_on_top));
    {
        let (handle, wanted) = (window.clone(), always_on_top.clone());
        window.on_window_event(move |event| {
            if let WindowEvent::Resized(_) = event {
                update_always_on_top(&handle, wanted.load(Ordering::Relaxed));
            }
        });
    }
    if features.custom_titlebar {
        window.set_shadow(true)?;
        window.set_resizable(true)?;
    }
    background::follow_window(&window);
    if config.general.start_minimized {
        window.minimize()?;
    }

    app.manage(games::Detector::new(folder.join(games::FILE_NAME)));
    app.manage(shared::start(config.general.safe_mode));
    app.manage(library::Library::default());
    app.manage(AppState {
        plugins: Mutex::new(manager),
        config: store,
        user_plugins,
        personal: Mutex::new(Personal {
            ids: user_ids,
            broken,
        }),
        always_on_top,
    });
    Ok(())
}

fn stop_plugins<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(state) = app.try_state::<AppState>()
        && let Ok(mut manager) = state.plugins.lock()
    {
        for (id, err) in manager.stop_all().errors {
            log_warning!("arrêt du plugin « {id} » : {err}");
        }
    }
}

fn show_existing_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_minimized().unwrap_or(false)
        && let Err(error) = window.unminimize()
    {
        log_warning!("fenêtre impossible à restaurer : {error}");
    }
    if let Err(error) = window.set_focus() {
        log_warning!("fenêtre impossible à ramener devant : {error}");
    }
}

fn main() {
    journal::watch_panics();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _folder| {
            show_existing_window(app);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            games::current_game,
            get_config,
            get_plugins,
            journal::get_report,
            journal::log_problem,
            journal::take_problem,
            library::get_library,
            library::install_plugin,
            library::remove_plugin,
            links::open_quests,
            open_plugins_folder,
            restart_app,
            save_config,
            shared::shared_activities,
            spelling::check_spelling,
            updates::check_update,
            updates::install_update
        ])
        .setup(setup)
        .build(tauri::generate_context!())
        .expect("échec du démarrage d'Oxalis");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop_plugins(handle);
        }
    });
}

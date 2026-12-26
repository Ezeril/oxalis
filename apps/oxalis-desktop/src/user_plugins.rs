// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use oxalis_core::PluginManager;
use oxalis_core::api::semver::{Version, VersionReq};
use oxalis_core::api::{
    Author, Patch, Permission, Plugin, PluginManifest, is_valid_discord_id, is_valid_plugin_id,
};
use serde::Deserialize;

pub const FOLDER_NAME: &str = "plugins";
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

const EXAMPLE: [(&str, &str); 2] = [
    ("plugin.toml", include_str!("../plugin-example/plugin.toml")),
    ("style.css", include_str!("../plugin-example/style.css")),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Broken {
    pub folder: String,
    pub reason: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Description {
    name: String,
    version: Version,
    #[serde(default)]
    description: String,
    #[serde(default)]
    authors: Vec<AuthorField>,
    api: Option<VersionReq>,
    #[serde(default)]
    dependencies: Vec<String>,
    #[serde(default)]
    patches: Vec<Patch>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum AuthorField {
    Name(String),
    Full {
        name: String,
        discord: Option<String>,
    },
}

struct UserPlugin {
    manifest: PluginManifest,
    patches: Vec<Patch>,
    style: Option<String>,
    script: Option<String>,
}

impl Plugin for UserPlugin {
    fn manifest(&self) -> &PluginManifest {
        &self.manifest
    }

    fn patches(&self) -> Vec<Patch> {
        self.patches.clone()
    }

    fn style(&self) -> Option<&str> {
        self.style.as_deref()
    }

    fn script(&self) -> Option<&str> {
        self.script.as_deref()
    }
}

fn read(path: &Path) -> Result<Option<String>, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    match fs::metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("{name} : {e}")),
        Ok(meta) if meta.len() > MAX_FILE_BYTES => {
            return Err(format!("{name} dépasse 2 Mo"));
        }
        Ok(_) => {}
    }
    let text = fs::read_to_string(path).map_err(|e| format!("{name} : {e}"))?;
    Ok(Some(text.trim_start_matches('\u{feff}').to_owned()))
}

fn toml_error(text: &str, error: &toml::de::Error) -> String {
    let line = error
        .span()
        .and_then(|span| text.get(..span.start))
        .map_or(1, |before| before.matches('\n').count() + 1);
    format!("plugin.toml, ligne {line} : {}", error.message())
}

fn read_plugin(dir: &Path, id: &str) -> Result<UserPlugin, String> {
    if !is_valid_plugin_id(id) {
        return Err("le nom du dossier doit être en minuscules, chiffres et tirets".to_owned());
    }
    let text = read(&dir.join("plugin.toml"))?.ok_or("plugin.toml est absent")?;
    let description: Description = toml::from_str(&text).map_err(|e| toml_error(&text, &e))?;
    let style = read(&dir.join("style.css"))?;
    let script = read(&dir.join("script.js"))?;

    let mut manifest = PluginManifest::new(id, description.name, description.version)
        .description(description.description);
    for author in description.authors {
        let (name, discord) = match author {
            AuthorField::Name(name) => (name, None),
            AuthorField::Full { name, discord } => (name, discord),
        };
        let mut author = Author::new(name);
        if let Some(id) = discord {
            if !is_valid_discord_id(&id) {
                return Err(format!("identifiant Discord invalide « {id} »"));
            }
            author = author.discord(id);
        }
        manifest = manifest.author(author);
    }
    if let Some(api) = description.api {
        manifest = manifest.api(api);
    }
    for dependency in description.dependencies {
        manifest = manifest.depends_on(dependency);
    }
    for (present, permission) in [
        (!description.patches.is_empty(), Permission::ClientPatches),
        (style.is_some(), Permission::Styles),
        (script.is_some(), Permission::Scripts),
    ] {
        if present {
            manifest = manifest.permission(permission);
        }
    }
    Ok(UserPlugin {
        manifest,
        patches: description.patches,
        style,
        script,
    })
}

pub fn register_folder(manager: &mut PluginManager, dir: &Path) -> (Vec<String>, Vec<Broken>) {
    let (mut added, mut broken) = (Vec::new(), Vec::new());
    let mut folders: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(entries) => entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.is_dir())
            .collect(),
        Err(_) => Vec::new(),
    };
    folders.sort();
    for path in folders {
        let id = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        if id.starts_with('.') {
            continue;
        }
        let result = read_plugin(&path, &id).and_then(|plugin| {
            manager
                .register(Box::new(plugin))
                .map_err(|e| e.to_string())
        });
        match result {
            Ok(()) => added.push(id),
            Err(reason) => broken.push(Broken { folder: id, reason }),
        }
    }
    (added, broken)
}

fn create_folder(dir: &Path) -> io::Result<()> {
    if dir.exists() {
        return Ok(());
    }
    let example = dir.join("exemple");
    fs::create_dir_all(&example)?;
    for (name, content) in EXAMPLE {
        fs::write(example.join(name), content)?;
    }
    Ok(())
}

pub fn open_folder(dir: &Path) -> io::Result<()> {
    create_folder(dir)?;
    let system = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    Command::new(PathBuf::from(system).join("explorer.exe"))
        .arg(dir)
        .spawn()
        .map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxalis_config::Config;

    fn add(root: &Path, folder: &str, files: &[(&str, &str)]) {
        let dir = root.join(folder);
        fs::create_dir_all(&dir).unwrap();
        for (name, content) in files {
            fs::write(dir.join(name), content).unwrap();
        }
    }

    const MINIMAL: &str = "name = \"Démo\"\nversion = \"1.2.3\"\n";

    #[test]
    fn complete_plugin_is_loaded_but_stays_off() {
        let root = tempfile::tempdir().unwrap();
        let toml = r#"
            name = "Démo"
            version = "1.0.0"
            authors = ["Alice", { name = "Nexon", discord = "1257084693787181067" }]
            [[patches]]
            find = "abc"
            replacements = [{ pattern = "a", replace = "b" }]
        "#;
        let files = [
            ("plugin.toml", toml),
            ("style.css", "a{}"),
            ("script.js", "1"),
        ];
        add(root.path(), "demo", &files);
        let mut manager = PluginManager::new();
        let (added, broken) = register_folder(&mut manager, root.path());
        assert_eq!((added, broken), (vec!["demo".to_owned()], vec![]));

        let mut config = Config::default();
        manager.start_enabled(&config);
        assert!(manager.active_assets().is_empty() && manager.active_patches().is_empty());

        config.set_plugin_enabled("demo", true);
        manager.start_enabled(&config);
        assert_eq!(manager.active_patches().len(), 1);
        let assets = manager.active_assets();
        assert_eq!(assets[0].style.as_deref(), Some("a{}"));
        assert_eq!(assets[0].script.as_deref(), Some("1"));
        let (manifest, _) = manager.plugins().next().unwrap();
        assert_eq!(manifest.authors[0], Author::new("Alice"));
        assert_eq!(
            manifest.authors[1].discord.as_deref(),
            Some("1257084693787181067")
        );
    }

    #[test]
    fn bad_plugins_do_not_block_the_others() {
        let root = tempfile::tempdir().unwrap();
        let bom = format!("\u{feff}{MINIMAL}");
        add(root.path(), "bon", &[("plugin.toml", &bom)]);
        add(root.path(), "vide", &[]);
        add(root.path(), "Mal Nomme", &[("plugin.toml", MINIMAL)]);
        add(root.path(), "faute", &[("plugin.toml", "nmae = \"x\"")]);
        add(root.path(), "double-click", &[("plugin.toml", MINIMAL)]);
        let author = format!("{MINIMAL}authors = [{{ name = \"x\", discord = \"../a\" }}]");
        add(root.path(), "auteur", &[("plugin.toml", &author)]);
        let patch = format!("{MINIMAL}[[patches]]\nfind = \"\"\nreplacements = []");
        add(root.path(), "patch", &[("plugin.toml", &patch)]);
        fs::write(root.path().join("note.txt"), "ignoré").unwrap();

        let mut manager = PluginManager::new();
        crate::plugins::register_builtin(&mut manager).unwrap();
        let (added, broken) = register_folder(&mut manager, root.path());
        assert_eq!(added, ["bon"]);
        let mut refused: Vec<&str> = broken.iter().map(|b| b.folder.as_str()).collect();
        refused.sort_unstable();
        assert_eq!(
            refused,
            [
                "Mal Nomme",
                "auteur",
                "double-click",
                "faute",
                "patch",
                "vide"
            ]
        );
    }

    #[test]
    fn toml_errors_name_the_line() {
        let root = tempfile::tempdir().unwrap();
        let toml = format!("{MINIMAL}auteur = 1\n");
        add(root.path(), "faute", &[("plugin.toml", &toml)]);
        let (_, broken) = register_folder(&mut PluginManager::new(), root.path());
        let reason = &broken[0].reason;
        assert!(
            reason.starts_with("plugin.toml, ligne 3 : unknown field `auteur`"),
            "{reason}"
        );
        assert!(!reason.contains('\n'));
    }

    #[test]
    fn example_is_valid_and_never_overwritten() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join(FOLDER_NAME);
        create_folder(&dir).unwrap();
        let mut manager = PluginManager::new();
        assert_eq!(
            register_folder(&mut manager, &dir),
            (vec!["exemple".to_owned()], vec![])
        );

        fs::remove_dir_all(dir.join("exemple")).unwrap();
        create_folder(&dir).unwrap();
        assert!(!dir.join("exemple").exists());
    }
}

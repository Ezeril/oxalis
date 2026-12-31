// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::any::Any;
use std::collections::{BTreeMap, BTreeSet};
use std::panic::{self, AssertUnwindSafe};

use oxalis_config::Config;
use oxalis_plugin_api::{
    Patch, Permission, Plugin, PluginContext, PluginManifest, Setting, SettingValue,
};

use crate::CoreError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PluginState {
    Stopped,
    Running,
    Failed(String),
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct StartReport {
    pub started: Vec<String>,
    pub failed: BTreeMap<String, String>,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct StopReport {
    pub stopped: Vec<String>,
    pub errors: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginAssets {
    pub id: String,
    pub style: Option<String>,
    pub script: Option<String>,
    pub settings: Vec<(Setting, SettingValue)>,
}

struct Entry {
    plugin: Box<dyn Plugin>,
    state: PluginState,
}

#[derive(Default)]
pub struct PluginManager {
    entries: BTreeMap<String, Entry>,
    running_order: Vec<String>,
}

impl PluginManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, plugin: Box<dyn Plugin>) -> Result<(), CoreError> {
        let manifest = plugin.manifest();
        manifest.validate()?;
        if self.entries.contains_key(&manifest.id) {
            return Err(CoreError::Duplicate(manifest.id.clone()));
        }

        let patches = plugin.patches();
        if !patches.is_empty() && !manifest.has_permission(Permission::ClientPatches) {
            return Err(CoreError::MissingPatchPermission(manifest.id.clone()));
        }
        for (provided, permission, name) in [
            (plugin.style().is_some(), Permission::Styles, "styles"),
            (plugin.script().is_some(), Permission::Scripts, "scripts"),
        ] {
            if provided && !manifest.has_permission(permission) {
                return Err(CoreError::MissingPermission {
                    plugin: manifest.id.clone(),
                    permission: name,
                });
            }
        }
        for patch in &patches {
            oxalis_patch::validate(patch).map_err(|source| CoreError::InvalidPatch {
                plugin: manifest.id.clone(),
                source,
            })?;
        }

        let id = manifest.id.clone();
        self.entries.insert(
            id,
            Entry {
                plugin,
                state: PluginState::Stopped,
            },
        );
        Ok(())
    }

    pub fn unregister(&mut self, id: &str) -> Result<StopReport, CoreError> {
        let report = self.stop_plugin(id)?;
        self.entries.remove(id);
        Ok(report)
    }

    pub fn plugins(&self) -> impl Iterator<Item = (&PluginManifest, &PluginState)> + '_ {
        self.entries
            .values()
            .map(|e| (e.plugin.manifest(), &e.state))
    }

    pub fn state(&self, id: &str) -> Option<&PluginState> {
        self.entries.get(id).map(|e| &e.state)
    }

    fn is_running(&self, id: &str) -> bool {
        self.state(id) == Some(&PluginState::Running)
    }

    pub fn start_enabled(&mut self, config: &Config) -> StartReport {
        let wanted: Vec<String> = self
            .entries
            .values()
            .map(|e| e.plugin.manifest())
            .filter(|m| m.required || config.plugin_choice(&m.id).unwrap_or(m.enabled_by_default))
            .map(|m| m.id.clone())
            .collect();
        self.start_many(&wanted, config)
    }

    pub fn start_plugin(&mut self, id: &str, config: &Config) -> Result<StartReport, CoreError> {
        if !self.entries.contains_key(id) {
            return Err(CoreError::UnknownPlugin(id.to_owned()));
        }
        Ok(self.start_many(&[id.to_owned()], config))
    }

    fn start_many(&mut self, ids: &[String], config: &Config) -> StartReport {
        let mut report = StartReport::default();
        let mut done: BTreeSet<String> = self.running_order.iter().cloned().collect();
        let mut order = Vec::new();
        for id in ids {
            self.visit(
                id,
                &mut Vec::new(),
                &mut done,
                &mut order,
                &mut report.failed,
            );
        }

        for id in order {
            if self.is_running(&id) {
                continue;
            }
            let deps = self.entries[&id].plugin.manifest().dependencies.clone();
            if let Some(dep) = deps.iter().find(|d| !self.is_running(d)) {
                let reason = format!("dépendance « {dep} » non démarrée");
                self.entries.get_mut(&id).expect("plugin connu").state =
                    PluginState::Failed(reason.clone());
                report.failed.insert(id, reason);
                continue;
            }
            match self.start_one(&id, config) {
                Ok(()) => report.started.push(id),
                Err(reason) => {
                    report.failed.insert(id, reason);
                }
            }
        }
        report
    }

    fn visit(
        &self,
        id: &str,
        stack: &mut Vec<String>,
        done: &mut BTreeSet<String>,
        order: &mut Vec<String>,
        failed: &mut BTreeMap<String, String>,
    ) -> bool {
        if done.contains(id) {
            return true;
        }
        if failed.contains_key(id) {
            return false;
        }
        if stack.iter().any(|s| s == id) {
            failed.insert(
                id.to_owned(),
                format!("cycle de dépendances : {} → {id}", stack.join(" → ")),
            );
            return false;
        }
        let Some(entry) = self.entries.get(id) else {
            failed.insert(id.to_owned(), "plugin introuvable".to_owned());
            return false;
        };

        let deps = entry.plugin.manifest().dependencies.clone();
        stack.push(id.to_owned());
        for dep in &deps {
            if !self.visit(dep, stack, done, order, failed) {
                stack.pop();
                failed
                    .entry(id.to_owned())
                    .or_insert_with(|| format!("dépendance « {dep} » indisponible"));
                return false;
            }
        }
        stack.pop();
        done.insert(id.to_owned());
        order.push(id.to_owned());
        true
    }

    fn start_one(&mut self, id: &str, config: &Config) -> Result<(), String> {
        let empty = toml::Table::new();
        let settings = config.plugin_settings(id).unwrap_or(&empty);
        let entry = self.entries.get_mut(id).ok_or("plugin introuvable")?;
        let ctx = PluginContext::new(settings);

        let outcome = match panic::catch_unwind(AssertUnwindSafe(|| entry.plugin.start(&ctx))) {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => Err(e.to_string()),
            Err(payload) => Err(format!("panique : {}", panic_message(payload.as_ref()))),
        };
        match &outcome {
            Ok(()) => {
                entry.state = PluginState::Running;
                self.running_order.push(id.to_owned());
            }
            Err(reason) => entry.state = PluginState::Failed(reason.clone()),
        }
        outcome
    }

    pub fn stop_plugin(&mut self, id: &str) -> Result<StopReport, CoreError> {
        if !self.entries.contains_key(id) {
            return Err(CoreError::UnknownPlugin(id.to_owned()));
        }
        let mut to_stop = Vec::new();
        self.collect_dependents(id, &mut to_stop);
        if let Some(required) = to_stop
            .iter()
            .find(|i| self.entries[i.as_str()].plugin.manifest().required)
        {
            return Err(CoreError::Required(required.clone()));
        }

        let mut report = StopReport::default();
        for i in to_stop {
            self.stop_one(&i, &mut report);
        }
        Ok(report)
    }

    fn collect_dependents(&self, id: &str, out: &mut Vec<String>) {
        if out.iter().any(|o| o == id) {
            return;
        }
        for (other, entry) in &self.entries {
            if entry.state == PluginState::Running
                && entry.plugin.manifest().dependencies.iter().any(|d| d == id)
            {
                self.collect_dependents(other, out);
            }
        }
        if !out.iter().any(|o| o == id) {
            out.push(id.to_owned());
        }
    }

    pub fn stop_all(&mut self) -> StopReport {
        let mut report = StopReport::default();
        for id in self.running_order.clone().into_iter().rev() {
            self.stop_one(&id, &mut report);
        }
        report
    }

    fn stop_one(&mut self, id: &str, report: &mut StopReport) {
        let Some(entry) = self.entries.get_mut(id) else {
            return;
        };
        if entry.state != PluginState::Running {
            return;
        }
        let result = panic::catch_unwind(AssertUnwindSafe(|| entry.plugin.stop()));
        entry.state = PluginState::Stopped;
        self.running_order.retain(|r| r != id);
        report.stopped.push(id.to_owned());
        match result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                report.errors.insert(id.to_owned(), e.to_string());
            }
            Err(payload) => {
                report.errors.insert(
                    id.to_owned(),
                    format!("panique : {}", panic_message(payload.as_ref())),
                );
            }
        }
    }

    pub fn active_patches(&self) -> Vec<Patch> {
        let mut patches = Vec::new();
        for id in &self.running_order {
            let entry = &self.entries[id];
            if !entry
                .plugin
                .manifest()
                .has_permission(Permission::ClientPatches)
            {
                continue;
            }
            for mut patch in entry.plugin.patches() {
                if oxalis_patch::validate(&patch).is_ok() {
                    patch.plugin.clone_from(id);
                    patches.push(patch);
                }
            }
        }
        patches
    }

    pub fn active_assets(&self, config: &Config) -> Vec<PluginAssets> {
        self.running_order
            .iter()
            .map(|id| {
                let plugin = &self.entries[id].plugin;
                let saved = config.plugin_settings(id);
                PluginAssets {
                    id: id.clone(),
                    style: plugin.style().map(str::to_owned),
                    script: plugin.script().map(str::to_owned),
                    settings: plugin
                        .manifest()
                        .settings
                        .iter()
                        .map(|setting| (setting.clone(), setting.value(saved)))
                        .collect(),
                }
            })
            .filter(|assets| assets.style.is_some() || assets.script.is_some())
            .collect()
    }
}

fn panic_message(payload: &(dyn Any + Send)) -> String {
    if let Some(s) = payload.downcast_ref::<&str>() {
        (*s).to_owned()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "raison inconnue".to_owned()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use oxalis_plugin_api::semver::{Version, VersionReq};
    use oxalis_plugin_api::{PluginError, PluginManifest};

    use super::*;

    type Log = Arc<Mutex<Vec<String>>>;

    #[derive(Default, Clone, Copy)]
    enum Behavior {
        #[default]
        Ok,
        Fail,
        Panic,
    }

    struct TestPlugin {
        manifest: PluginManifest,
        behavior: Behavior,
        patches: Vec<Patch>,
        log: Log,
    }

    impl Plugin for TestPlugin {
        fn manifest(&self) -> &PluginManifest {
            &self.manifest
        }
        fn patches(&self) -> Vec<Patch> {
            self.patches.clone()
        }
        fn start(&mut self, _ctx: &PluginContext<'_>) -> Result<(), PluginError> {
            match self.behavior {
                Behavior::Ok => {
                    self.log
                        .lock()
                        .unwrap()
                        .push(format!("start:{}", self.manifest.id));
                    Ok(())
                }
                Behavior::Fail => Err(PluginError::new("échec volontaire")),
                Behavior::Panic => panic!("panique volontaire"),
            }
        }
        fn stop(&mut self) -> Result<(), PluginError> {
            self.log
                .lock()
                .unwrap()
                .push(format!("stop:{}", self.manifest.id));
            Ok(())
        }
    }

    fn manifest(id: &str) -> PluginManifest {
        PluginManifest::new(id, id, Version::new(1, 0, 0)).enabled_by_default(true)
    }

    fn plugin(log: &Log, manifest: PluginManifest) -> Box<dyn Plugin> {
        with(log, manifest, Behavior::Ok, Vec::new())
    }

    fn with(
        log: &Log,
        manifest: PluginManifest,
        behavior: Behavior,
        patches: Vec<Patch>,
    ) -> Box<dyn Plugin> {
        Box::new(TestPlugin {
            manifest,
            behavior,
            patches,
            log: Arc::clone(log),
        })
    }

    fn entries(log: &Log) -> Vec<String> {
        log.lock().unwrap().clone()
    }

    #[test]
    fn dependencies_start_first() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a").depends_on("b")))
            .unwrap();
        m.register(plugin(&log, manifest("b"))).unwrap();

        let report = m.start_enabled(&Config::default());
        assert_eq!(report.started, ["b", "a"]);
        assert_eq!(entries(&log), ["start:b", "start:a"]);
    }

    #[test]
    fn enabled_plugin_pulls_disabled_dependency() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a").depends_on("b")))
            .unwrap();
        m.register(plugin(&log, manifest("b"))).unwrap();
        let mut config = Config::default();
        config.set_plugin_enabled("b", false);

        let report = m.start_enabled(&config);
        assert_eq!(report.started, ["b", "a"]);
    }

    #[test]
    fn disabled_plugin_is_not_started() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a"))).unwrap();
        m.register(plugin(&log, manifest("b").enabled_by_default(false)))
            .unwrap();
        let mut config = Config::default();
        config.set_plugin_enabled("a", false);

        assert!(m.start_enabled(&config).started.is_empty());
        assert_eq!(m.state("a"), Some(&PluginState::Stopped));
    }

    #[test]
    fn cycle_disables_only_the_cycle() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a").depends_on("b")))
            .unwrap();
        m.register(plugin(&log, manifest("b").depends_on("a")))
            .unwrap();
        m.register(plugin(&log, manifest("c"))).unwrap();

        let report = m.start_enabled(&Config::default());
        assert_eq!(report.started, ["c"]);
        assert!(report.failed.contains_key("a"));
        assert!(report.failed.contains_key("b"));
    }

    #[test]
    fn missing_dependency_fails_the_dependent() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a").depends_on("ghost")))
            .unwrap();

        let report = m.start_enabled(&Config::default());
        assert!(report.started.is_empty());
        assert!(report.failed["a"].contains("ghost"));
    }

    #[test]
    fn failure_and_panic_are_isolated() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(with(&log, manifest("broken"), Behavior::Fail, vec![]))
            .unwrap();
        m.register(with(&log, manifest("panicky"), Behavior::Panic, vec![]))
            .unwrap();
        m.register(plugin(&log, manifest("needs-broken").depends_on("broken")))
            .unwrap();
        m.register(plugin(&log, manifest("fine"))).unwrap();

        let report = m.start_enabled(&Config::default());
        assert_eq!(report.started, ["fine"]);
        assert_eq!(report.failed["broken"], "échec volontaire");
        assert!(report.failed["panicky"].starts_with("panique"));
        assert!(report.failed["needs-broken"].contains("broken"));
        assert!(matches!(m.state("panicky"), Some(PluginState::Failed(_))));
    }

    #[test]
    fn stopping_cascades_to_dependents() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("base"))).unwrap();
        m.register(plugin(&log, manifest("mid").depends_on("base")))
            .unwrap();
        m.register(plugin(&log, manifest("top").depends_on("mid")))
            .unwrap();
        m.register(plugin(&log, manifest("other"))).unwrap();
        m.start_enabled(&Config::default());

        let report = m.stop_plugin("base").unwrap();
        assert_eq!(report.stopped, ["top", "mid", "base"]);
        assert!(m.is_running("other"));
    }

    #[test]
    fn required_plugin_cannot_be_stopped() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("core").required()))
            .unwrap();
        let mut config = Config::default();
        config.set_plugin_enabled("core", false);

        assert_eq!(m.start_enabled(&config).started, ["core"]);
        assert!(matches!(m.stop_plugin("core"), Err(CoreError::Required(_))));
    }

    #[test]
    fn unregistered_plugin_can_come_back() {
        let log = Log::default();
        let mut manager = PluginManager::new();
        manager.register(plugin(&log, manifest("a"))).unwrap();
        manager
            .register(plugin(&log, manifest("b").depends_on("a")))
            .unwrap();
        let mut config = Config::default();
        config.set_plugin_enabled("b", true);
        manager.start_enabled(&config);
        assert_eq!(manager.unregister("a").unwrap().stopped, ["b", "a"]);
        assert!(manager.state("a").is_none());
        assert!(manager.active_assets(&config).is_empty());
        manager.register(plugin(&log, manifest("a"))).unwrap();
        assert_eq!(manager.state("a"), Some(&PluginState::Stopped));

        manager
            .register(plugin(&log, manifest("sys").required()))
            .unwrap();
        manager.start_enabled(&Config::default());
        assert!(manager.unregister("sys").is_err());
        assert!(manager.state("sys").is_some());
    }

    #[test]
    fn stop_all_is_reverse_order() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a").depends_on("b")))
            .unwrap();
        m.register(plugin(&log, manifest("b"))).unwrap();
        m.start_enabled(&Config::default());

        assert_eq!(m.stop_all().stopped, ["a", "b"]);
        assert_eq!(entries(&log), ["start:b", "start:a", "stop:a", "stop:b"]);
    }

    #[test]
    fn registration_checks() {
        let log = Log::default();
        let mut m = PluginManager::new();
        m.register(plugin(&log, manifest("a"))).unwrap();
        assert!(matches!(
            m.register(plugin(&log, manifest("a"))),
            Err(CoreError::Duplicate(_))
        ));
        assert!(matches!(
            m.register(plugin(&log, manifest("Bad"))),
            Err(CoreError::Manifest(_))
        ));
        assert!(matches!(
            m.register(plugin(
                &log,
                manifest("old").api(VersionReq::parse("^9").unwrap())
            )),
            Err(CoreError::Manifest(_))
        ));
        let patch = Patch::new("x").replace("x", "y");
        assert!(matches!(
            m.register(with(
                &log,
                manifest("nopatchperm"),
                Behavior::Ok,
                vec![patch]
            )),
            Err(CoreError::MissingPatchPermission(_))
        ));
        let bad = Patch::new("x").replace("(?i)x", "y");
        assert!(matches!(
            m.register(with(
                &log,
                manifest("badpatch").permission(Permission::ClientPatches),
                Behavior::Ok,
                vec![bad]
            )),
            Err(CoreError::InvalidPatch { .. })
        ));
    }

    #[test]
    fn active_patches_are_tagged() {
        let log = Log::default();
        let mut m = PluginManager::new();
        let patch = Patch::new("x").replace("x", "y");
        m.register(with(
            &log,
            manifest("patcher").permission(Permission::ClientPatches),
            Behavior::Ok,
            vec![patch],
        ))
        .unwrap();
        assert!(m.active_patches().is_empty(), "plugin pas encore démarré");

        m.start_enabled(&Config::default());
        let patches = m.active_patches();
        assert_eq!(patches.len(), 1);
        assert_eq!(patches[0].plugin, "patcher");
    }
}

// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use oxalis_core::api::semver::Version;
use oxalis_core::api::{Author, Patch, Permission, Plugin, PluginError, PluginManifest};
use oxalis_core::{CoreError, PluginManager};

fn creators() -> [Author; 2] {
    [
        Author::new("Ezeril").discord("638010023087177729"),
        Author::new("Nexon").discord("1257084693787181067"),
    ]
}

struct OxalisInfoPlugin {
    manifest: PluginManifest,
}

impl OxalisInfoPlugin {
    fn new() -> Self {
        Self {
            manifest: PluginManifest::new(
                "oxalis-info",
                "Informations Oxalis",
                Version::new(0, 1, 0),
            )
            .description(
                "Plugin système affichant l'état de l'architecture Oxalis dans les réglages.",
            )
            .author(Author::new("Contributeurs d'Oxalis"))
            .enabled_by_default(true),
        }
    }
}

impl Plugin for OxalisInfoPlugin {
    fn manifest(&self) -> &PluginManifest {
        &self.manifest
    }

    fn start(&mut self, _ctx: &oxalis_core::api::PluginContext<'_>) -> Result<(), PluginError> {
        Ok(())
    }

    fn stop(&mut self) -> Result<(), PluginError> {
        Ok(())
    }
}

struct ScriptPlugin {
    manifest: PluginManifest,
    patches: Vec<Patch>,
    script: &'static str,
    style: Option<&'static str>,
}

impl ScriptPlugin {
    fn new(manifest: PluginManifest, script: &'static str) -> Self {
        Self {
            manifest: manifest.permission(Permission::Scripts),
            patches: Vec::new(),
            script,
            style: None,
        }
    }

    fn with_patch(mut self, patch: Patch) -> Self {
        self.manifest = self.manifest.permission(Permission::ClientPatches);
        self.patches.push(patch);
        self
    }

    fn with_style(mut self, style: &'static str) -> Self {
        self.manifest = self.manifest.permission(Permission::Styles);
        self.style = Some(style);
        self
    }
}

impl Plugin for ScriptPlugin {
    fn manifest(&self) -> &PluginManifest {
        &self.manifest
    }

    fn patches(&self) -> Vec<Patch> {
        self.patches.clone()
    }

    fn script(&self) -> Option<&str> {
        Some(self.script)
    }

    fn style(&self) -> Option<&str> {
        self.style
    }
}

fn double_click() -> ScriptPlugin {
    let [first, second] = creators();
    ScriptPlugin::new(
        PluginManifest::new(
            "double-click",
            "Répondre d'un double-clic",
            Version::new(0, 1, 0),
        )
        .description("Double-clic sur un message : y répondre, ou modifier le sien.")
        .author(first)
        .author(second),
        include_str!("../plugins/double-click/script.js"),
    )
    .with_patch(
        Patch::new(r#".key.toLowerCase()){case"backspace":"#).replace(
            r"if\(!([\w$]+\.current)\|\|([\w$]+)\.target!==([\w$]+)\.currentTarget\)return;",
            r"if(!$1&&$2.isTrusted||$2.target!==$3.currentTarget)return;",
        ),
    )
}

fn valid_mentions() -> ScriptPlugin {
    let [ezeril, _] = creators();
    ScriptPlugin::new(
        PluginManifest::new(
            "valid-mentions",
            "Réparer les mentions inconnues",
            Version::new(0, 1, 0),
        )
        .description("Affiche le vrai nom à la place de @utilisateur-inconnu.")
        .author(ezeril),
        include_str!("../plugins/valid-mentions/script.js"),
    )
    .with_patch(
        Patch::new(r#"showInaccessibleLinkModal)({kind:"user"})"#)
            .replace(
                r"userId:([\w$]+),channelId:([\w$]+),parsedUserId:([\w$]+),([^\}]*)\}=([\w$]+),([\w$]+)=([\w$]+)\.useRef\(null\)",
                r"userId:$1,channelId:$2,parsedUserId:$3,$4}=$5,$6=($1=$1??$3,$7.useRef(null))",
            )
            .replace(
                r"if\(null==([\w$]+)\)return(.{1,40})\{userId:([\w$]+),className:([\w$]+),",
                r#"if(null==$1)return$2{userId:$3,className:$4+" oxalis-unknown oxalis-unknown-"+$3,"#,
            ),
    )
}

fn member_count() -> ScriptPlugin {
    let [_, nexon] = creators();
    ScriptPlugin::new(
        PluginManifest::new(
            "member-count",
            "Afficher le nombre de membres",
            Version::new(0, 1, 0),
        )
        .description("Personnes en ligne, sur le serveur et en vocal, au-dessus de la liste.")
        .author(nexon),
        include_str!("../plugins/member-count/script.js"),
    )
    .with_patch(
        Patch::new("memberStoreProps:{groups:").replace(
            r"children:\[(\(0,[\w$]+\.jsx\))(\([\w$]+,\{guildId:([\w$]+)\.guild_id\}\),)",
            r#"children:[$1("div",{className:"oxalis-member-count","data-guild":$3.guild_id},$3.guild_id),$1$2"#,
        ),
    )
    .with_style(include_str!("../plugins/member-count/style.css"))
}

fn read_all() -> ScriptPlugin {
    ScriptPlugin::new(
        PluginManifest::new(
            "read-all",
            "Marquer tous les serveurs comme lus",
            Version::new(0, 1, 0),
        )
        .description("Un bouton en haut de la liste des serveurs marque tout comme lu.")
        .author(Author::new("DJEDJE").discord("1302072936458485843")),
        include_str!("../plugins/read-all/script.js"),
    )
}

pub fn register_builtin(manager: &mut PluginManager) -> Result<(), CoreError> {
    manager.register(Box::new(OxalisInfoPlugin::new()))?;
    manager.register(Box::new(double_click()))?;
    manager.register(Box::new(valid_mentions()))?;
    manager.register(Box::new(member_count()))?;
    manager.register(Box::new(read_all()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxalis_config::Config;
    use oxalis_patch::run;

    fn patches(config: &Config) -> Vec<Patch> {
        let mut manager = PluginManager::new();
        register_builtin(&mut manager).unwrap();
        assert!(manager.start_enabled(config).failed.is_empty());
        manager.active_patches()
    }

    #[test]
    fn double_click_is_off_until_chosen() {
        let mut manager = PluginManager::new();
        register_builtin(&mut manager).unwrap();
        manager.start_enabled(&Config::default());
        assert!(
            manager.active_patches().is_empty()
                && manager.active_assets(&Config::default()).is_empty()
        );

        let mut config = Config::default();
        config.set_plugin_enabled("double-click", true);
        assert_eq!(patches(&config).len(), 1);
    }

    #[test]
    fn double_click_opens_shortcuts_to_simulated_keys_only() {
        let mut config = Config::default();
        config.set_plugin_enabled("double-click", true);
        let message = r#"1(e,t,n){let b=n=>{if(!l.current||n.target!==n.currentTarget)return;let i=!n.altKey;switch(n.key.toLowerCase()){case"backspace":i&&d()}}}"#;
        let other = r#"2(e,t,n){if(!l.current||n.target!==n.currentTarget)return;}"#;
        let outcome = run(&patches(&config), &[("1", message), ("2", other)]);
        assert_eq!(outcome.reports[0].status.kind(), "applied");
        assert_eq!(outcome.patched.len(), 1);
        assert!(outcome.patched["1"].contains(
            "if(!l.current&&n.isTrusted||n.target!==n.currentTarget)return;let i=!n.altKey"
        ));
    }

    #[test]
    fn valid_mentions_follows_the_missing_profile() {
        let mut config = Config::default();
        config.set_plugin_enabled("valid-mentions", true);
        let mention = r#"1(e,t,n){function m(e){(0,d.showInaccessibleLinkModal)({kind:"user"})}n.d(t,{},{A:function(e){let{className:t,userId:n,channelId:d,parsedUserId:g,content:T,inlinePreview:S=!1,viewingChannelId:N}=e,C=r.useRef(null),R=h.default.getUser(n);if(null==R)return(0,i.jsx)(m,{userId:g,className:t,children:T});}})}"#;
        let outcome = run(&patches(&config), &[("1", mention)]);
        assert_eq!(outcome.reports[0].status.kind(), "applied");
        let patched = &outcome.patched["1"];
        assert!(patched.contains("viewingChannelId:N}=e,C=(n=n??g,r.useRef(null)),R="));
        assert!(patched.contains(
            r#"(0,i.jsx)(m,{userId:g,className:t+" oxalis-unknown oxalis-unknown-"+g,children:T})"#
        ));
    }

    #[test]
    fn member_count_adds_a_block_to_the_member_list() {
        let mut config = Config::default();
        config.set_plugin_enabled("member-count", true);
        let list = r#"1(e,t,n){function x(e){let{memberStoreProps:{groups:n,rows:t}}=e}return(0,l.jsxs)("div",{ref:p,className:a()(ec.kL,t),children:[(0,l.jsx)(u7,{guildId:n.guild_id}),(0,l.jsx)(j.hD,{navigator:E})]})}"#;
        let outcome = run(&patches(&config), &[("1", list)]);
        assert_eq!(outcome.reports[0].status.kind(), "applied");
        assert!(outcome.patched["1"].contains(
            r#"children:[(0,l.jsx)("div",{className:"oxalis-member-count","data-guild":n.guild_id},n.guild_id),(0,l.jsx)(u7,{guildId:n.guild_id}),(0,l.jsx)(j.hD,"#
        ));
    }

    #[test]
    fn each_plugin_is_credited_to_its_author() {
        let [ezeril, nexon] = creators();
        assert_eq!(valid_mentions().manifest.authors, [ezeril]);
        assert_eq!(member_count().manifest.authors, [nexon]);
        assert_eq!(read_all().manifest.authors[0].name, "DJEDJE");
    }

    #[test]
    fn read_all_runs_a_script_without_touching_the_client_code() {
        let mut config = Config::default();
        config.set_plugin_enabled("read-all", true);
        assert!(patches(&config).is_empty());
        assert_eq!(read_all().manifest.permissions, [Permission::Scripts]);
    }
}

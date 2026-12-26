// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

mod manager;

pub use manager::{PluginAssets, PluginManager, PluginState, StartReport, StopReport};
pub use oxalis_plugin_api as api;

#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error(transparent)]
    Manifest(#[from] api::ManifestError),
    #[error("un plugin « {0} » est déjà enregistré")]
    Duplicate(String),
    #[error("le plugin « {0} » fournit des patchs sans la permission `client_patches`")]
    MissingPatchPermission(String),
    #[error("le plugin « {plugin} » fournit un contenu sans la permission `{permission}`")]
    MissingPermission {
        plugin: String,
        permission: &'static str,
    },
    #[error("patch invalide dans le plugin « {plugin} » : {source}")]
    InvalidPatch {
        plugin: String,
        #[source]
        source: oxalis_patch::PatchError,
    },
    #[error("plugin inconnu « {0} »")]
    UnknownPlugin(String),
    #[error("le plugin « {0} » est indispensable et ne peut pas être arrêté")]
    Required(String),
}

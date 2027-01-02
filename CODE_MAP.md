# Carte du code

Ce fichier indique où se trouve chaque élément. À mettre à jour dès qu'un fichier est ajouté, déplacé ou supprimé.

## Racine

| Fichier | Rôle |
|---|---|
| `Cargo.toml` | Version d'Oxalis (seul endroit à changer), workspace : membres, versions des dépendances, lints, profil release |
| `LICENSE` | Texte officiel de la PolyForm Noncommercial 1.0.0, précédé de la mention des créateurs |
| `ARCHITECTURE.md` | Architecture, règles de sécurité, spécification des patchs |
| `CHANGELOG.md` | Historique des versions |

## `crates/oxalis-config`

| Fichier | Contenu |
|---|---|
| `src/lib.rs` | `Config`, `GeneralConfig`, `PluginConfig`, `ConfigStore` (`load`, `load_or_recover`, `save`), `parse` et `migrate`, tests |

## `crates/oxalis-patch`

| Fichier | Contenu |
|---|---|
| `src/lib.rs` | `Patch`, `Replacement`, `PatchError`, `compile` et `validate`, `check_portable` (syntaxe portable), `parse_template` et `expand` (modèles), `run` (implémentation de référence), `PatchStatus`, `PatchReport`, `Outcome`, tests |
| `tests/parity.rs` | Exécute `fixtures/patch-cases.json` côté Rust |

## `crates/oxalis-plugin-api`

| Fichier | Contenu |
|---|---|
| `src/lib.rs` | `API_VERSION`, `Permission`, `Setting` (type, valeur acceptée ou par défaut), `PluginManifest` (constructeur et `validate`), `is_valid_plugin_id`, `ManifestError`, `PluginError`, `PluginContext`, trait `Plugin`, tests |

## `crates/oxalis-core`

| Fichier | Contenu |
|---|---|
| `src/lib.rs` | `CoreError`, réexportations |
| `src/manager.rs` | `PluginManager` (`register`, `start_enabled`, `start_plugin`, `stop_plugin`, `unregister`, `stop_all`, `active_patches`, `active_assets`), `PluginState`, `StartReport`, `StopReport`, parcours des dépendances (`visit`), isolation des paniques, tests |

## `apps/oxalis-desktop`

| Fichier | Contenu |
|---|---|
| `src/main.rs` | Démarrage Tauri, commandes (`get_config`, `get_plugins`, `open_plugins_folder`, `restart_app`, `save_config`), création de la fenêtre principale, navigation limitée aux domaines officiels, fenêtre unique et arrêt propre sur `RunEvent::Exit` |
| `src/boot.rs` | `client_url` (liste des adresses autorisées), `init_script` (exécutant et données de démarrage), tests |
| `src/downloads.rs` | Téléchargements sans panneau natif : nom libre, message envoyé à la page, tests |
| `src/game_list.rs` | Listes publiques de Discord (`load`) et reconnaissance d'un programme (`Index::find`), numéro Steam (`steam_id`), tests |
| `src/games.rs` | Programmes et fenêtres ouverts, temps de jeu (`Session`), commande `current_game`, tests |
| `src/shared.rs` | Canal local des applications qui partagent leur activité (`start`), contrôle des champs (`checked`), commande `shared_activities`, tests |
| `src/spelling.rs` | Corrections d'un mot par le correcteur de Windows : langues (`choose`), propositions (`suggestions`), commande `check_spelling`, tests |
| `src/links.rs` | `open_external` : liens externes HTTPS ouverts dans le navigateur par défaut ; `open_quests` : page Quêtes de l'application Discord ; tests |
| `src/updates.rs` | Mise à jour signée : `check_update`, `install_update`, progression, tests |
| `src/journal.rs` | Journal local des problèmes : `log_warning!`, `log_error!`, `clean` (données privées), `watch_panics`, commandes `log_problem`, `take_problem`, `get_report`, tests |
| `src/background.rs` | Consommation : arguments du moteur web, page masquée quand la fenêtre est réduite, test |
| `src/badge.rs` | Pastille des mentions : `parse_title`, proportions officielles (constantes, `Placement`), `render_mentions`, `render_unread`, chiffres de secours (`glyph`, `vector_layout`), `Taskbar` (titre de la page, retour au premier plan, changement d'échelle), clignotement (`mention_arrived`), tests |
| `src/plugins.rs` | `register_builtin` : plugin système `oxalis-info` et plugins `double-click`, `valid-mentions`, `member-count` et `read-all`, `creators` : créateurs d'Oxalis, tests |
| `src/user_plugins.rs` | Plugins personnels : `register_folder` (lecture du dossier), `register_plugin` (un seul plugin), `open_folder` (création et ouverture), tests |
| `src/library.rs` | Bibliothèque de plugins : liste (`parse_index`), téléchargement vérifié, mise en place (`place`), `is_intact`, commandes `get_library`, `install_plugin`, `remove_plugin`, tests |
| `plugins/*/script.js` | Scripts des plugins intégrés |
| `tests/old-example/` | Ancien plugin d'exemple, pour tester son retrait |
| `build.rs` | Vérifie que l'exécutant est compilé, puis lance `tauri_build` |
| `tauri.conf.json` | Identité, CSP de l'interface locale, installateur NSIS sans droits administrateur |
| `capabilities/local-ui.json` | Droits IPC d'une interface locale ; aucune fenêtre ne l'utilise actuellement |
| `capabilities/discord-window.json` | Droits de la page du client web : quatre commandes de fenêtre (D8), configuration et liste des plugins (D13), ouverture de leur dossier (D15), redémarrage (D16), mise à jour (D17), journal et rapport (D21), jeu en cours (D24), activités des applications (D28), bibliothèque de plugins (D30), corrections orthographiques (D32) |
| `installer/` | Images de l'installeur et description affichée au début, en 22 langues |
| `icons/` | Icônes générées depuis `assets/oxalis-icon-source.png` |

## `runner/` (TypeScript)

| Fichier | Contenu |
|---|---|
| `src/index.ts` | `start(boot)` : vérifie le domaine, empêche un double démarrage, gère le mode sans échec, revalide les patchs |
| `src/patch.ts` | Copie fidèle de `oxalis-patch` : `validate` et `runPatches` |
| `src/log.ts` | Messages de console et du journal (`warn`, `fail`), appel des commandes d'Oxalis (`invokeOxalis`) |
| `src/notices.ts` | Messages flottants empilés en bas à droite (`setNotice`) |
| `src/report.ts` | Rapport de problème : proposition, fenêtre, copie, ticket GitHub, exceptions non rattrapées (`startReports`, `openReport`) |
| `src/page.ts` | Suivi des changements de la page, partagé par la barre, les réglages et les plugins (`onPageChange`) ; `test/page.test.ts` |
| `src/layers.ts` | Isolation des listes et du panneau des salons pour une page plus fluide (`installLayers`) ; `test/layers.test.ts` |
| `src/window-controls.ts` | Appels des quatre commandes de fenêtre autorisées |
| `src/titlebar.ts` | Boutons de fenêtre (Shadow DOM) placés dans la barre du client : `syncLayout` réserve leur place, `dragOnMove` déplace la fenêtre |
| `src/screenshare.ts` | Fenêtre de choix avant le partage d'écran et remplacement de `getDisplayMedia` |
| `src/screenshare-options.ts` | Logique pure : `parseChoice`, `buildConstraints` |
| `src/webpack-interceptor.ts` | Interception des modules de Discord (groupes et table principale) et transformation des factories avant exécution, retour à l'original en cas d'échec |
| `src/settings.ts` | Catégorie Oxalis dans les réglages Discord et ses pages (`PAGES`), rubriques et options (`SECTIONS`), cartes des plugins (`pluginCard`) et leurs réglages (`pluginOptions`), créateurs (`CREATORS`), enregistrement immédiat, raccourci `Ctrl+,` |
| `src/library.ts` | Cartes de la bibliothèque : plugins installés et à installer réunis (`shelf`), recherche (`isFound`), description selon la langue, lien vers le code ; `test/library.test.ts` |
| `src/games.ts` | Jeu en cours affiché sur le profil (`startGames`), selon le réglage de Discord ; `test/games.test.ts` |
| `src/shared.ts` | Activités partagées par les applications, avec leurs images (`followShared`) ; `test/shared.test.ts` |
| `src/stores.ts` | Données et actions internes de Discord pour les plugins (`store`, `dispatch`, `onAction`, `whenReady`) ; `test/stores.test.ts` |
| `src/server-buttons.ts` | Boutons des plugins dans la liste des serveurs (`addServerButton`) ; `test/server-buttons.test.ts` |
| `src/plugin-assets.ts` | Styles et scripts des plugins actifs (`startPluginAssets`) |
| `src/color-picker.ts` | Palette de couleur des réglages de plugins (`createColorPicker`) ; `test/color-picker.test.ts` |
| `src/quests.ts` | Bouton des quêtes de jeu vers l'application Discord (`startQuests`) ; `test/quests.test.ts` |
| `src/plugin-settings.ts` | Valeurs des réglages de plugins, données au script et au style, changées sans redémarrer (`startPluginSettings`, `changeSetting`, `onSetting`) ; `test/plugin-settings.test.ts` |
| `src/plugin-updates.ts` | Avis de nouvelle version des plugins de la bibliothèque (`startPluginUpdates`, `checkPluginUpdates`, `pluginUpdatesSeen`) ; `test/plugin-updates.test.ts` |
| `src/members.ts` | Nombres de membres lus dans la mémoire du client (`memberCounts`, `onMemberCounts`) ; `test/members.test.ts` |
| `src/users.ts` | Profils publics et photos actuelles, demandés à la fonction interne du client (`loadUser`, `currentPhoto`) |
| `src/context-menu.ts` | Menu du clic droit, message de téléchargement, raccourcis du moteur web (`installContextMenu`) |
| `src/spelling.ts` | Mot cliqué dans un champ, corrections et remplacement (`findCorrection`, `wordAt`) ; `test/spelling.test.ts` |
| `src/extras.ts` | Options de confort : flou en arrière-plan, filtre du soir, heure (`startExtras`, `applyExtras`) |
| `src/updates.ts` | Recherche des mises à jour, message en bas à droite, état repris dans « À propos » (`startUpdates`, `updateText`) |
| `src/i18n.ts` | Liste des textes et des langues, choix selon Discord (`pickLanguage`, `currentStrings`), textes des plugins intégrés (`PLUGIN_TEXTS`, `pluginTitle`), nombres de membres accordés (`memberCountLabel`) ; `test/i18n.test.ts` |
| `src/locales/` | Un fichier par langue, avec tous les textes d'Oxalis |
| `test/screenshare.test.ts` | Tests des contraintes de partage d'écran |
| `test/webpack-interceptor.test.ts` | Tests avec un faux chargeur écrit comme celui de Discord : deux chemins, échec d'un module, patch périmé |
| `test/settings.test.ts` | Raccourci, recherche, pages de la catégorie, présence de chaque option de `GeneralConfig` et de chaque plugin intégré |
| `test/double-click.test.ts`, `test/valid-mentions.test.ts`, `test/member-count.test.ts`, `test/read-all.test.ts` | Scripts des plugins intégrés |
| `test/updates.test.ts` | États de la mise à jour, échec discret ou affiché, « Plus tard », une seule installation à la fois |
| `test/report.test.ts` | Journal, origine des erreurs, plugins personnels, longueur de l'adresse GitHub |
| `test/users.test.ts` | Recherche de la fonction de Discord, photo changée, échec |
| `test/plugin-assets.test.ts` | Démarrage des plugins personnels, isolation des erreurs |
| `test/context-menu.test.ts` | Contenu du menu, priorité à Discord, nom et adresse des images, raccourcis |
| `test/extras.test.ts` | Options de confort : horaires du filtre, flou selon le focus, format de l'heure |
| `test/startup.test.ts` | Démarrage avant que la page ait une racine, mode sans échec, domaines autorisés |
| `test/titlebar.test.ts` | Déplacement de la fenêtre et mesures de la barre |
| `test/patch.test.ts` | Exécute `fixtures/patch-cases.json` côté TypeScript |
| `dist/oxalis-runner.js` | Version compilée (générée, non versionnée) |

## Autres

| Fichier | Contenu |
|---|---|
| `fixtures/patch-cases.json` | Cas de test communs à Rust et TypeScript |
| `ui/index.html`, `ui/settings.js` | Ancienne interface locale. Tauri a besoin du dossier (`frontendDist`), mais aucune fenêtre ne l'affiche ; les réglages sont dans `runner/src/settings.ts` |
| `.github/workflows/ci.yml` | Contrôles à chaque envoi |
| `.github/workflows/release.yml` | Publication lancée à la main : tests, installeur signé, brouillon de version |
| `tools/release.mjs` | Version à publier, configuration de publication et `latest.json` |
| `tools/licences.mjs`, `THIRD-PARTY.txt` | Licences des composants, installées avec l'application ; à relancer si `Cargo.lock` change |
| `README.md`, `README.en.md`, `.github/images/` | Page d'accueil du dépôt et ses images |
| `PLUGINS.md`, `PUBLICATION.md` | Guides : créer un plugin, publier une version |
| `RELEASE_NOTES.md` | Nouveautés affichées sur la page GitHub de la version |
| `tools/make-icon.mjs` | Génère l'icône source sans dépendance |
| `tools/find-in-dep.mjs`, `tools/show-dep.mjs` | Recherche et lecture dans les sources d'une dépendance Cargo |
| `assets/oxalis-icon-source.png` | Logo officiel d'Oxalis (trèfle violet, 1024×1024), source de toutes les icônes : `npx @tauri-apps/cli icon assets/oxalis-icon-source.png -o apps/oxalis-desktop/icons` |

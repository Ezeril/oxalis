# Architecture d'Oxalis

Ce document décrit l'architecture **telle qu'elle est implémentée**. Il doit être mis à jour dans le même commit que tout changement d'architecture.

## 1. Vue d'ensemble

```
┌──────────────────────────── oxalis-desktop (Tauri 2) ─────────────────────────────┐
│        │
│  ┌──────────────┐   ┌───────────────┐   ┌──────────────────┐   ┌────────────────┐  │
│  │ oxalis-config│──▶│  oxalis-core  │──▶│ boot.rs    │──▶│ Fenêtre `main` │  │
│  │  (TOML)      │   │ PluginManager │   │ URL autorisée +    │   │ discord.com    │  │
│  └──────────────┘   └───────┬───────┘   │ script d'init      │   │ + exécutant TS │  │
│ │           └──────────────────┘   │ (IPC restreint)│  │
│     ┌─────────▼────────┐            └────────────────┘  │
│     │ oxalis-plugin-api│◀── plugins Rust intégrés       │
│     └─────────┬────────┘    │
│     ┌─────────▼────────┐           │
│     │  oxalis-patch    │  validation + implémentation de référence    │
│            └──────────────────┘    │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

Graphe de dépendances des crates, sans cycle :

```
oxalis-patch ◀── oxalis-plugin-api ◀── oxalis-core ◀── oxalis-desktop
oxalis-config ◀───────────────────────┘      │
oxalis-config, oxalis-patch ◀──────────────────────────────┘
```

## 2. Démarrage

1. **Configuration.** `ConfigStore::load_or_recover` lit `%APPDATA%\org.oxalis.desktop\oxalis.toml`. Si le fichier est illisible, il est renommé en `.broken` et la configuration par défaut est utilisée. Si son schéma est plus récent que celui de l'application, le démarrage est refusé pour ne jamais écraser une configuration d'une version plus récente.
2. **Plugins.** Les plugins intégrés sont enregistrés, puis `start_enabled` démarre ceux qui sont activés, dépendances d'abord.
3. **Patchs.** `active_patches()` rassemble les patchs des plugins démarrés.
4. **Adresse.** `boot::client_url` n'accepte que `https://discord.com`, `ptb.discord.com` ou `canary.discord.com` : pas d'autre domaine, pas de port, pas d'identifiants dans l'URL.
5. **Script d'initialisation.** `boot::init_script` assemble l'exécutant compilé (`runner/dist`, embarqué avec `include_str!`) et les données de démarrage en JSON, le tout dans une fonction anonyme pour ne rien exposer dans la portée globale de la page.
6. **Fenêtre.** La fenêtre `main` charge le client web avec ce script. Avec la barre Oxalis, elle est créée sans ombre ni redimensionnement, rétablis juste après et dans cet ordre (D14).
7. **Réglages intégrés.** Discord ouvre ses réglages dans une fenêtre modale, sans changer l'adresse : le runner observe donc le DOM, ajoute la catégorie Oxalis au menu et affiche ses pages dans la zone de contenu (voir § 8). Il ne crée pas de fenêtre séparée.
8. **Interception Webpack.** Si des patchs sont actifs, le runner se place avant les scripts de la page, sans minuterie. Les modules de Discord arrivent par deux chemins : les groupes déposés dans `webpackChunkdiscord_app`, dont `push` devient un accesseur, et la table privée du fichier principal, vue quand le chargeur écrit `chargeur.m = table` (accesseur temporaire sur `Function.prototype`, retiré à l'évènement `load`). Les factories sont transformées avant leur première exécution. Une factory qui ne peut pas être reconstruite reste inchangée ; un module patché qui échoue est remplacé par l'original. La règle « unique ou désactivé » est vérifiée dans la table principale, puis dans chaque groupe. La reconstruction utilise `Function`, que la CSP de Discord autorise (`unsafe-eval`).
9. **Fermeture.** `RunEvent::Exit` appelle `stop_all()`, qui arrête les plugins dans l'ordre inverse du démarrage.

## 3. Règles de sécurité

| Règle | Où elle est appliquée |
|---|---|
| La page web n'a accès qu'aux commandes strictement nécessaires | `capabilities/discord-window.json` : commandes de déplacement, réduction, agrandissement, fermeture et lecture/sauvegarde de la configuration, uniquement sur `main` et les domaines officiels. Les réglages Oxalis sont rendus dans la page Discord, sans fenêtre locale séparée. |
| La fenêtre ne quitte pas les domaines autorisés | `on_navigation` bloque toute navigation de premier niveau vers une autre adresse (`boot::is_allowed_url`). |
| Aucune seconde fenêtre n'est ouverte | `on_new_window` refuse toujours ; un lien HTTPS sans identifiants est confié au navigateur par défaut (`links.rs`). |
| Les adresses ne sont pas journalisées en entier | Seuls le schéma et le site apparaissent dans les messages (navigation bloquée, lien refusé). |
| La page ne reçoit que le nécessaire | Les données de démarrage sont intégrées au script d'initialisation. Le seul canal de retour est la configuration, revalidée par `save_config` (schéma et adresse du client). |
| Seuls les domaines officiels sont chargés | `boot::client_url` dans l'application et `ALLOWED_HOSTS` dans l'exécutant. |
| Pas de code `unsafe` dans les crates Oxalis | `unsafe_code = "forbid"` dans `[workspace.lints]`. |
| Une mise à jour vient forcément de nous | `updates.rs` : signature vérifiée avec la clé publique compilée dans l'application, numéro de version signé (`requireSignedVersion`), HTTPS obligatoire en version publiée. La page ne choisit ni l'adresse ni le fichier, et les commandes du module Tauri lui restent fermées. |
| Aucun rapport ne part sans accord | `journal.rs` écrit seulement sur l'ordinateur ; aucune fonction n'envoie le rapport. La personne le lit, puis le copie ou publie elle-même le ticket GitHub. `clean` retire adresses complètes, jetons, identifiants, courriels, adresses IP et dossier personnel avant l'écriture. |
| Pas de droits administrateur | Installateur NSIS en `installMode: currentUser`. |
| Pas d'injection, de certificat ni de proxy | Décision d'architecture (addendum 1 du dossier de phase 1). |

## 4. Système de patch

### 4.1 Principe

Un patch cible **un seul** module du client web :

- `find` : texte littéral qui doit apparaître dans **exactement un** module ;
- `replacements` : liste ordonnée de couples motif/modèle appliqués à ce module.

**Règle « unique ou désactivé ».** Si `find` n'apparaît dans aucun module (`not_found`) ou dans plusieurs (`ambiguous`), seul ce patch est désactivé. Le reste du client fonctionne normalement.

**Atomicité.** Chaque remplacement doit trouver au moins une correspondance, sinon *aucun* remplacement du patch n'est appliqué (`replacement_failed`).

**Ordre.** `find` est toujours cherché dans le code d'origine des modules. Les remplacements, eux, s'appliquent au code courant, qui inclut les patchs précédents sur le même module.

États possibles : `applied`, `not_found`, `ambiguous`, `replacement_failed`, `invalid`.

### 4.2 Deux implémentations, une seule spécification

| | Rust (`oxalis-patch`) | TypeScript (`runner/src/patch.ts`) |
|---|---|---|
| Rôle | **Référence** : valide les patchs à l'enregistrement, servira au diagnostic hors ligne | Applique les patchs dans la page |
| Moteur | crate `regex` | `RegExp` |

Les deux implémentations sont testées sur les **mêmes cas** (`fixtures/patch-cases.json`). Toute modification des règles doit être faite des deux côtés, avec un cas ajouté au fichier commun.

### 4.3 Syntaxe portable des motifs

Seules les constructions qui ont **le même sens** en Rust et en JavaScript sont acceptées :

| Autorisé | Refusé (raison) |
|---|---|
| Littéraux, `.`, `^`, `$`, `\|`, `*`, `+`, `?`, quantificateurs non gourmands | `(?i)` et autres drapeaux en ligne (absents de JS) |
| `{n}`, `{n,}`, `{n,m}` | `{` ou `}` non échappés (littéral en JS, erreur en Rust) |
| `(…)`, `(?:…)`, `(?<nom>…)` | `(?=…)`, `(?!…)`, `(?<=…)` (non pris en charge par `regex`) |
| `\d \D \w \W \s \S \b \B \n \r \t \f \v` | `\pL`, `\A`, `\z`, `\Q`… (absents de JS ou de sens différent) |
| `\xHH`, `\uHHHH`, ponctuation échappée | `\<`, `\>` (limites de mot en Rust, caractères en JS) |
| Classes `[…]`, `[^…]` | `[` non échappé dans une classe, `&&`, `--`, `~~`, `[:alpha:]` (ensembles Rust) |
| Jusqu'à 9 groupes de capture | Plus de 9 (`$12` a un sens différent selon le moteur) |

**Écart connu.** En Rust, `\d`, `\w`, `\s` et `\b` reconnaissent aussi les caractères Unicode, alors qu'en JavaScript ils se limitent à l'ASCII. Le code minifié du client est presque entièrement en ASCII, mais un motif qui vise du texte accentué peut se comporter différemment.

**Modèle de remplacement :** `$1` à `$9`, `$&` (correspondance entière) et `$$` (dollar). Toute autre séquence `$…` est refusée, y compris `$0`, `$<nom>`, `` $` `` et `$'`. Un groupe non capturé est remplacé par une chaîne vide.

**Remplacement global :** par défaut, seule la première correspondance est remplacée. `global: true` les remplace toutes.

## 5. Plugins

### 5.1 Niveaux prévus

| Niveau | Technologie | État |
|---|---|---|
| 1 | Plugins Rust intégrés (trait `Plugin`) | ✅ API et gestionnaire en place |
| 2 | Plugins WASM isolés (wasmtime) | Phase 4 |
| 3 | Plugins personnels : style, script et patchs lus dans un dossier (§5.5) | ✅ En place |

### 5.2 Manifeste

`id` (minuscules, chiffres, tirets, 64 caractères au plus), `name`, `description`, `authors`, `version` (SemVer), `api` (exigence SemVer, `^0.1` par défaut), `dependencies`, `permissions`, `required`, `enabled_by_default`.

Un auteur a un nom et, au choix, son identifiant Discord, qui sert à ouvrir son profil. Sa photo est demandée au client Discord à l'ouverture de la page (`users.ts`) : le client répond de mémoire, ou charge ce profil public s'il ne le connaît pas. Oxalis ne lit pas le jeton et n'appelle pas l'API lui-même. Si la fonction interne change, l'initiale reste affichée.

Permissions actuelles : `client_patches`, `styles`, `scripts`, `storage`, `notifications`, `clipboard`. Un plugin qui fournit des patchs, un style ou un script sans la permission correspondante est refusé à l'enregistrement.

### 5.3 Cycle de vie

- **Enregistrement** (`register`) : validation du manifeste, de la compatibilité d'API, de l'unicité de l'identifiant, des permissions et de **chaque patch**. Rien n'est démarré.
- **Activation** : un plugin est actif s'il est `required`, sinon selon le choix de l'utilisateur, sinon selon `enabled_by_default`. Activer un plugin démarre aussi ses dépendances, même si elles sont désactivées dans la configuration.
- **Ordre** : parcours en profondeur, les dépendances passent d'abord. Un cycle, une dépendance manquante ou une dépendance en échec n'affecte que les plugins concernés.
- **Isolation** : `start` et `stop` sont exécutés dans `catch_unwind`, donc une panique met seulement le plugin en échec. C'est pourquoi le profil release garde `panic = "unwind"`.
- **Arrêt** : `stop_plugin(id)` arrête d'abord les plugins qui dépendent de `id`, et refuse si l'un d'eux est `required`. `stop_all` arrête tout dans l'ordre inverse du démarrage.

### 5.4 Compatibilité de l'API

L'API suit SemVer. Tant qu'elle est en `0.x`, une version mineure peut casser les plugins, d'où l'exigence `^0.1`, qui n'accepte que les `0.1.x`.

### 5.5 Plugins personnels

`user_plugins.rs` lit au démarrage `%APPDATA%\org.oxalis.desktop\plugins`, un sous-dossier par plugin : `plugin.toml`, puis `style.css` et `script.js` au choix.

- L'identifiant est le nom du dossier. Les permissions sont déduites du contenu et affichées sur la carte du plugin.
- Un plugin personnel est toujours désactivé au départ et ne peut pas se déclarer `required` : `plugin.toml` n'a pas ces champs, et un champ inconnu est refusé.
- Un dossier refusé (fichier illisible, plus de 2 Mo, identifiant déjà pris, patch invalide) apparaît dans la page Plugins avec la raison ; les autres plugins démarrent normalement.
- Le dossier est créé à la première ouverture depuis la page Plugins. Un plugin présent n'est jamais modifié, sauf s'il vient de la bibliothèque et n'a pas été touché. L'exemple fourni jusqu'à la 0.1.3 est retiré au démarrage si son contenu est intact et s'il n'est pas activé.
- `runner/src/plugin-assets.ts` ajoute les styles puis exécute les scripts une fois la page prête, chacun isolé des erreurs des autres. Le mode sans échec n'en exécute aucun. Un script reçoit la variable `oxalis`, avec `loadUser(id)` : profil public d'un compte, demandé au client Discord ; `onPageChange(fonction)` : changements de la page (§8) ; `memberCounts(serveur)` et `onMemberCounts(fonction)` : nombres de membres lus dans la mémoire du client ; `memberCountLabel(sorte, nombre)` : leur texte dans la langue de Discord. `store(nom)`, `dispatch(action)`, `onAction(type, fonction)` : données et actions internes du client (`stores.ts`) ; `whenReady(fonction)` : client connecté ; `addServerButton({ label, icon, onClick })` : bouton sous l'accueil (`server-buttons.ts`), replacé après chaque nouveau rendu ; `title()` : nom d'un plugin intégré dans la langue de Discord, ou identifiant d'un plugin personnel. `store` refuse `AuthenticationStore`, qui contient la session : c'est un garde-fou contre les erreurs, pas une protection (voir plus bas).

**Réglages.** `[[settings]]` dans `plugin.toml` déclare au plus 20 réglages (`color`, `toggle`, `text`), vérifiés par `PluginManifest::validate`. Les valeurs sont gardées dans `plugins.<id>.settings` de `oxalis.toml` ; une valeur qui ne convient plus au type est remplacée par celle par défaut. `runner/src/plugin-settings.ts` les donne au script (`oxalis.setting`, `oxalis.onSetting`) et au style, dans une feuille par plugin réécrite à chaque changement. `--oxalis-<réglage>` devient `--oxalis-<plugin>--<réglage>` dans `style.css`, donc deux plugins ne se gênent pas. Un texte y est échappé.

**Bibliothèque.** `library.rs` lit `catalogue/index.json` sur le site d'Oxalis à l'ouverture de la page Plugins et le garde 10 minutes. Les fichiers sont préparés dans un dossier `.install-<id>`, lus comme n'importe quel plugin, puis mis en place par un renommage : un téléchargement interrompu ne laisse rien. `library.json`, dans le dossier du plugin, garde la taille et l'empreinte de ses fichiers. S'ils ont changé, ou si un fichier a été ajouté, le plugin devient personnel : Oxalis ne propose plus de le mettre à jour ni de le supprimer (`is_intact`). Un plugin installé est enregistré aussitôt, désactivé, donc un seul redémarrage suffit après l'activation. Si un plugin de la bibliothèque est installé, `runner/src/plugin-updates.ts` relit la liste 20 secondes après le démarrage, puis toutes les six heures, et affiche un avis quand une version diffère. Rien n'est mis à jour sans un clic : le code d'un plugin peut avoir changé.

**Ce n'est pas un bac à sable** : un script ou un patch a les mêmes droits que la page, donc accès au compte connecté et aux commandes IPC accordées. La page Plugins le rappelle.

## 6. Configuration

Fichier TOML, schéma v1 :

```toml
schema_version = 1

[general]
client_url = "https://discord.com/app"
safe_mode = false # true : ni patch, ni réglages de partage d'écran
start_minimized = false
custom_titlebar = true
screen_share_picker = true
taskbar_badge = true
taskbar_flash = true
always_on_top = false
blur_inactive = false
night_filter = false
title_clock = false

[plugins.exemple]
enabled = true
[plugins.exemple.settings]
cle = "valeur"
```

Chaque option booléenne de `[general]` doit être proposée dans la page Paramètres (`SECTIONS` dans `settings.ts`, textes dans `i18n.ts`) : un test compare les deux listes. Les options s'appliquent au démarrage suivant, sauf celles de la liste `LIVE` de `settings.ts`, prises en compte aussitôt.

Les champs inconnus sont ignorés, ce qui permet de lire un fichier écrit par une version plus récente tant que le schéma ne change pas. Toute évolution incompatible du format demande d'incrémenter `CURRENT_SCHEMA` et d'ajouter une étape dans `migrate()`.

## 7. Décisions

| # | Décision | Raison |
|---|---|---|
| D1 | Tauri 2 + client web officiel | Option A, retenue en phase 1 |
| D2 | Système de patch écrit par nous, sans code Vencord | Choix utilisateur ; laisse libre le choix de la licence (Vencord est sous GPL) |
| D3 | Rust comme référence pour les patchs, TS comme simple exécutant | Garder un maximum de logique en Rust tout en agissant dans la page |
| D4 | Données de démarrage passées dans le script d'initialisation plutôt que par l'IPC | Surface IPC limitée aux exceptions D8, D13, D15, D16, D17, D21, D24, D28, D30, D32 et D34 |
| D5 | Sous-ensemble portable des expressions régulières | Garantir le même comportement en Rust et en JS |
| D6 | `rust-version = 1.92` | Version minimale demandée par Tauri 2.13 |
| D7 | Bibliothèques dans `default-members`, application à part | `cargo test` reste rapide ; Tauri se compile seulement quand c'est nécessaire |
| D8 | Exception IPC : quatre commandes de fenêtre pour la page | Barre de titre Oxalis (validée par l'utilisateur). Risque accepté : au pire, une page compromise peut déplacer, réduire, agrandir ou fermer la fenêtre. |
| D10 | Pastille des mentions lue dans le titre de la page, côté Rust (`on_document_title_changed`), et affichée avec `set_overlay_icon` | Aucun accès IPC ajouté pour la page ; mécanisme standard de Windows. `set_badge_count` de Tauri ne fait rien sous Windows (vérifié dans `tauri-runtime-wry`). Dessin vectoriel lissé en Rust, sans dépendance. |
| D12 | Pastille dessinée à la taille exacte affichée (16 px × échelle) avec Segoe UI Semibold, lue sur le poste, aux proportions du client officiel (mesurées, images non copiées) ; dépendance `ab_glyph` (Rust pur, sans `unsafe` exposé) | Une image de 32 px réduite par Windows est floue et déformée. La police n'est pas redistribuée ; des chiffres vectoriels servent de secours. |
| D11 | Pas de logo Discord comme icône d'Oxalis | Marque déposée : risque de confusion avec l'application officielle |
| D9 | Partage d'écran en deux étapes : fenêtre Oxalis, puis sélecteur natif | WebView2 ne permet pas à l'application de fournir la source capturée. Option B retenue ; une capture native en Rust (option C) reste possible après la phase 5. |
| D13 | Exception IPC : lecture et sauvegarde de la configuration, lecture de la liste des plugins | Réglages Oxalis intégrés à ceux de Discord, sans fenêtre séparée. Risque accepté : une page compromise peut modifier les options, mais pas charger un autre site. |
| D14 | Fenêtre créée sans ombre ni redimensionnement, puis `set_shadow(true)` et `set_resizable(true)` | Quand la barre des tâches se masque automatiquement, tao laisse 1 px hors de la zone cliente en mode agrandi : il gardait des pixels blancs de la création. L'ordre compte : les poignées de redimensionnement doivent être créées après l'ombre. |
| D15 | Exception IPC : `open_plugins_folder`, sans paramètre | Ouvre dans l'Explorateur le seul dossier des plugins, au chemin fixé par Oxalis. La page ne peut ni choisir un chemin, ni lire ou écrire dans ce dossier. |
| D16 | Exception IPC : `restart_app`, sans paramètre | Bouton « Redémarrer » après un changement. Fermeture normale (`request_restart`), puis relance du même exécutable. Risque accepté : une page compromise peut relancer Oxalis. |
| D17 | Mise à jour intégrée avec `tauri-plugin-updater` (TLS de Windows) ; exception IPC : `check_update` et `install_update`, sans paramètre | Passer à une nouvelle version sans désinstaller. Adresse et clé publique sont ajoutées par `tools/release.mjs` à la publication : le dépôt n'en contient pas, et une version compilée à la main ne contacte personne. Installation silencieuse (`quiet`), car la page affiche déjà la progression. Risque accepté : une page compromise peut déclencher l'installation d'une version signée plus récente. |
| D18 | Page masquée (`Webview::hide`) quand la fenêtre est réduite, et `IntensiveWakeUpThrottling` désactivée | WebView2 n'est pas prévenu de la réduction et continue à dessiner. La limite des réveils à un par minute est retirée pour garder les notifications à l'heure. Essayés sans gain net, donc écartés : limite de mémoire graphique, `--optimize-for-size`, mode « petit appareil ». `MemoryUsageTargetLevel` demanderait du code `unsafe` pour environ 10 Mo. |
| D19 | Une seule fenêtre, avec `tauri-plugin-single-instance` | Un second lancement ajoutait environ 350 Mo. Le verrou porte l'identifiant de l'application et se libère avant un redémarrage ou une mise à jour. |
| D20 | Textes écrits dans Oxalis, un fichier par langue de Discord | Les textes internes de Discord portent des noms illisibles qui changent, et la plupart des phrases d'Oxalis n'y existent pas. Chaque langue est une fonction : seule celle affichée est créée en mémoire. TypeScript refuse un texte oublié, et un test compare la liste à celle de Discord. |
| D21 | Journal local et partage volontaire, sans serveur ni clé d'envoi | Une clé cachée dans l'application serait vite extraite, et un envoi automatique priverait la personne du choix. Trois commandes limitées à la page : `log_problem`, `take_problem`, `get_report`. Le dépôt vient de l'adresse des mises à jour : rien à configurer. |
| D22 | `will-change: opacity` sur `membersWrap_`, `privateChannels_` et `nowPlayingColumn_` (`layers.ts`) | Chaque avatar porte un masque SVG. Avec beaucoup de serveurs, Chromium passait 8 à 9 ms par image à répartir la page en couches (« Layerize »), moins de 2 ms ainsi. `opacity` plutôt que `transform`, qui change le lissage du texte. Écart d'image de 4 sur 255 au plus. Essayés sans gain net, donc écartés : même réglage sur les serveurs et les salons, `content-visibility`, `contain`, `isolation`. |
| D23 | HTTP/3 désactivé (`--disable-quic`) | Discord ferme une connexion HTTP/3 après 29 s de silence, et la suivante peut rester bloquée : 80 images ont attendu 15 s d'un coup. Mesuré avec des images publiques dans le même moteur, après 30 à 50 s de pause : 1 blocage sur 28 en HTTP/3, aucun sur 27 en HTTP/2, qui n'est pas plus lent. La voix ne passe pas par là. |
| D24 | Détection des jeux en Rust (`games.rs`, `game_list.rs`), avec `sysinfo` et `reqwest` ; exception IPC : `current_game`, sans paramètre | Le client web n'a pas le module natif qui détecte les jeux. Les deux listes publiques de Discord (jeux et exclusions) sont téléchargées par Rust, sans compte, puis gardées 7 jours. La page reçoit seulement le nom, l'identifiant, l'heure de début et le numéro de processus d'un jeu de cette liste : ni les autres programmes, ni les chemins. La commande d'un programme n'est lue que si la liste l'exige ou pour Java, car elle peut contenir un jeton : elle n'est ni gardée, ni notée, ni transmise. |
| D25 | `no_redirection_bitmap` essayé en 0.1.1, puis retiré | Le redimensionnement gagnait (62 à 70 tailles par seconde avant, 86 à 91 après), mais Windows ne peignait plus le pixel laissé libre pour une barre des tâches masquée : on voyait à travers, ce qui annulait D14. À revérifier avec une barre masquée automatiquement avant tout nouvel essai. |
| D26 | Un jeu n'est affiché que si lui, ou un programme qu'il a lancé, a une vraie fenêtre (`winsafe`, appels sûrs, sans `unsafe` chez nous) | Des jeux restent en arrière-plan après leur fermeture et étaient affichés plusieurs heures. Seuls l'identifiant du programme et la taille de la fenêtre sont lus, jamais son titre. Le temps part de l'ouverture de la fenêtre, ou du programme si le jeu tournait déjà avant Oxalis. |
| D27 | `will-change: opacity` aussi sur le panneau des salons (`[class*="sidebarList_"]>nav`) | D22 n'avait été mesuré que dans les messages privés. Sur un serveur, « Layerize » prenait 16 à 26 ms par image, à cause des masques des serveurs et du texte des salons ; 0,2 à 3 ms ainsi. Le panneau et non `#channels` : le même réglage sur la liste seule change le lissage du texte. Écart d'image de 5 sur 255, sur 2 pixels. Sans effet : liste des serveurs seule, `content-visibility`, `contain`, `isolation`. Mesurer toujours les deux pages, au repos, à la souris et en défilement. |
| D28 | Canal local des applications (`shared.rs`, `tokio`) ; exception IPC : `shared_activities`, avec un seul nombre | Les applications cherchent le canal `\\.\pipe\discord-ipc-0` à `9` ouvert par l'application officielle. Oxalis prend le premier libre et n'accepte que le partage d'activité : aucune commande ne lit ni ne modifie le compte. Connexions distantes refusées, 32 applications et 64 Ko par message au plus. Chaque champ est contrôlé avec les limites de Discord ; le reste est ignoré, dont les invitations à rejoindre une partie. L'application reçoit un utilisateur neutre, pas l'identité de la personne. Le serveur web local de l'application officielle n'est pas repris : il serait joignable par n'importe quel site. |
| D29 | Un nom de programme court ou vague doit être confirmé | 1 900 noms de la liste n'ont pas de dossier, dont 200 très courts : un service pilote d'Intel et un outil bureautique portent le nom de jeux. Il faut un mot commun entre le nom du jeu et le dossier ou la description du fichier. Le numéro Steam, lu dans `appmanifest_*.acf`, passe avant le nom. Un programme dont le chemin est illisible est ignoré. Vérifié sur 3 455 programmes d'un vrai PC : seuls les vrais jeux ressortent. |
| D30 | Installation depuis la bibliothèque officielle (`library.rs`, `sha2`) ; exception IPC : `get_library`, sans paramètre, `install_plugin` et `remove_plugin`, avec un identifiant | La page ne choisit ni l'adresse, ni le contenu, ni le chemin : Rust télécharge depuis une adresse HTTPS fixe, sans redirection, et n'accepte que les plugins de la liste. Taille et empreinte SHA-256 de chaque fichier, version et permissions annoncées sont vérifiées avant de poser le dossier. Risque accepté : une page compromise peut installer un plugin de cette liste. La liste n'est pas signée : la confiance repose sur le site d'Oxalis, et l'empreinte garantit seulement que les fichiers sont ceux de la liste. |
| D31 | Réglages de plugins déclarés dans `plugin.toml` et affichés par Oxalis, enregistrés par `save_config` | Un créateur n'écrit ni interface ni stockage, et tous les plugins ont la même présentation. Aucune nouvelle commande IPC. Trois types suffisent pour commencer ; en ajouter un ne casse pas les plugins existants. Les versions antérieures à la 0.1.3 refusent un `plugin.toml` avec `settings`. |
| D32 | Corrections orthographiques avec le correcteur de Windows (`spelling.rs`, `spellkit`) ; exception IPC : `check_spelling`, avec un mot et une liste de langues | Le moteur web ne donne pas ses propositions à la page, et les lire demanderait du code `unsafe`. `spellkit` contient les appels à Windows ; sa version est fixée, car son code a été relu. Des dictionnaires intégrés pèseraient lourd et auraient chacun leur licence. Un mot de 64 caractères au plus, 4 langues, 5 propositions : la meilleure de chaque langue, puis celles de la première, qui est celle de Discord ; un mot juste dans une langue n'est pas corrigé. La réponse part avant la fermeture des dictionnaires, qui prend 200 ms par langue contre 30 ms pour chercher. Rien n'est noté ni envoyé, et la page ne peut pas modifier le dictionnaire. Sans dictionnaire Windows pour la langue, le menu s'ouvre sans proposition. |
| D33 | Glisser-déposer laissé à la page (`disable_drag_drop_handler`) | Sous Windows, celui de Tauri remplace celui de WebView2 et bloque le glisser-déposer HTML5, donc les rôles et les salons. Oxalis n'utilise pas ses évènements. Un fichier déposé hors d'une zone prévue ne s'ouvre pas : `on_navigation` refuse `file:`. |
| D34 | Quêtes de jeu renvoyées vers l'application Discord ; exception IPC : `open_quests`, sans paramètre | Discord réserve ces quêtes à son application. Oxalis ne se fait pas passer pour elle : il ouvre sa page Quêtes avec l'adresse fixe `discord://-/quest-home`. Le lien ne peut pas viser une quête précise, car l'application n'en garde que le chemin. Si aucune application n'est enregistrée pour `discord:`, la page de téléchargement s'ouvre dans le navigateur. |
| D35 | Palette de couleur écrite pour Oxalis (`color-picker.ts`) | Celle du moteur web ne suit ni le thème ni la langue de Discord. `popover` et le placement par ancre de CSS évitent une bibliothèque et tout calcul de position. |

## 8. Fonctions de l'exécutant

Ces fonctions s'activent dans `[general]` de la configuration. Les deux premières sont transmises à l'exécutant dans `Boot.features` ; la pastille et le clignotement sont gérés côté Rust.

| Fonction | Option | Par défaut | Mode sans échec |
|---|---|---|---|
| Barre de titre Oxalis (`titlebar.ts`) | `custom_titlebar` | activée | **reste active** : sans elle, la fenêtre n'aurait plus de boutons |
| Réglages avant le partage d'écran (`screenshare.ts`) | `screen_share_picker` | activé | désactivé |
| Pastille des mentions (`badge.rs`) | `taskbar_badge` | activée | reste active |
| Clignotement de l'icône à chaque mention (`badge.rs`) | `taskbar_flash` | activé | reste actif |
| Menu du clic droit, panneaux du moteur web (`context-menu.ts`) | aucune | actif | désactivé |
| Fenêtre au premier plan (`main.rs`) | `always_on_top` | désactivée | reste active |
| Flou en arrière-plan, filtre du soir, heure (`extras.ts`) | `blur_inactive`, `night_filter`, `title_clock` | désactivés | désactivés |
| Jeu en cours et activités des applications (`games.rs`, `shared.rs`, `games.ts`, `shared.ts`) | « Partager mon activité » de Discord | selon Discord | désactivé |
| Double-clic pour répondre ou modifier (plugin `double-click`) | `[plugins.double-click] enabled` | désactivé | désactivé |
| Vrai nom dans les mentions inconnues (plugin `valid-mentions`) | `[plugins.valid-mentions] enabled` | désactivé | désactivé |
| Nombre de membres (plugin `member-count`) | `[plugins.member-count] enabled` | désactivé | désactivé |
| Bouton pour marquer tous les serveurs comme lus (plugin `read-all`) | `[plugins.read-all] enabled` | désactivé | désactivé |
| Bouton « Faire cette quête dans Discord » sur les quêtes de jeu (`quests.ts`, `links.rs`) | aucune | actif | désactivé |
| Recherche et proposition des mises à jour (`updates.ts`) | aucune | active dans les versions publiées | **reste active** : une nouvelle version peut corriger le problème |
| Réglages Oxalis et `Ctrl+,` (`settings.ts`) | aucune | toujours actifs | restent actifs, pour pouvoir quitter ce mode |

**Barre de titre.** Shadow DOM fermé, construite avec l'API DOM et `adoptedStyleSheets`, sans `innerHTML` ni balise `<style>`, pour respecter la CSP de la page. Les couleurs reprennent les variables CSS de la page quand elles existent. Pas de barre séparée : les boutons (← → à gauche ; réduire, agrandir et fermer à droite) se placent **sur la barre du client web** (`[class^="base_"] > [class^="bar_"]`, 32 px), qui leur fait de la place. Cette place est réservée **en style en ligne** directement sur les éléments du client : `padding-left` sur la barre, `margin-right` sur `trailing_…` (boîte de réception, aide), ce qui marche que le client les place en flex ou en position absolue. Ces styles sont réappliqués à chaque nouveau rendu (`onPageChange`, voir plus bas) ; la barre n'est recherchée de nouveau que si elle a été retirée ou si une autre a été ajoutée. Si un chevauchement persiste malgré tout, un avertissement `[Oxalis] chevauchement de la barre` apparaît une fois dans la console. Un séparateur vertical précède les boutons, comme dans l'application officielle. On ne cible que le préfixe des classes, car leur suffixe change à chaque version du client. Sans cette barre (page de connexion), les boutons flottent et les 32 px du haut servent de poignée. Les flèches se grisent grâce à l'API Navigation de Chromium. Cliquer-glisser déplace la fenêtre, un double-clic l'agrandit ou la restaure. Le déplacement n'est demandé qu'après 4 px de mouvement : demandé dès l'appui, un clic bref laisserait tao croire qu'il est toujours en cours. La position des icônes n'est relue que lorsque la marge vient d'être posée, car cette lecture force un calcul de mise en page.

**Affichages natifs.** Discord bloque le clic droit partout, sauf sur les liens, les images, les champs simples et le texte sélectionné, où le moteur web affichait son menu. `context-menu.ts` ne traite que ces cas : il se réinscrit au début de chaque clic droit pour décider après Discord. Dans un champ, `spelling.ts` cherche le mot cliqué et attend ses corrections 500 ms au plus avant d'ouvrir le menu ; un champ où Discord désactive la vérification est ignoré. La correction passe par l'évènement `beforeinput` (`insertReplacementText`), celui du moteur web : l'éditeur de Discord l'applique lui-même et son texte reste identique à celui affiché. `Maj` + clic droit garde le menu du moteur web. `downloads.rs` choisit un nom libre dans Téléchargements et prévient la page par l'évènement `oxalis:download`. Les listes utilisent `appearance: base-select` (Chromium 135 et plus ; sinon la liste native revient). Restent natifs : le choix de la source d'un partage d'écran, les demandes d'autorisation (micro, caméra, notifications, lecture du presse-papiers), le choix d'un fichier et le menu des contenus intégrés d'autres sites.

**Options de confort.** Le flou et le filtre sont deux calques transparents aux clics, sous nos boutons ; aucun élément de Discord n'est modifié. Au chargement, la page relit la configuration avec `get_config` plutôt que `Boot`, car ces options peuvent changer sans redémarrage. `save_config` applique lui-même `always_on_top` : aucune permission de fenêtre n'est ajoutée. Cette option est suspendue quand la fenêtre est agrandie (`update_always_on_top`), sinon une barre des tâches qui se masque automatiquement ne pourrait plus apparaître.

**Suivi de la page.** `page.ts` pose un seul `MutationObserver` sur `document` (sa racine n'existe pas encore quand le script démarre), partagé par la barre, les réglages et les plugins (`oxalis.onPageChange`). Chaque fonction est appelée au plus une fois par image et reçoit `has(sélecteur)`, qui ne cherche que dans les éléments ajoutés depuis l'image précédente. Au-delà de 64 éléments, ou pour une nouvelle fonction, toute la page est relue ; aucune liste ne grossit donc quand la fenêtre est réduite.

**Jeu en cours.** `games.ts` appelle `current_game` toutes les 15 s, puis envoie au client l'action `LOCAL_ACTIVITY_UPDATE`, celle d'un jeu relié à Discord. Il n'y a pas d'option dans Oxalis : la recherche suit « Partager mon activité », lu dans `UserSettingsProtoStore` et relu à chaque `USER_SETTINGS_PROTO_UPDATE`. Désactivé, plus aucun programme n'est examiné. Le client applique ensuite ses autres règles, comme le statut invisible. L'activité est renvoyée après une reconnexion (`START_SESSION`). Un jeu sans fenêtre visible est ignoré ; réduit, il compte toujours. Si plusieurs jeux sont ouverts, le dernier lancé est affiché. Les jeux Java sont reconnus avec les lanceurs et les chargeurs de mods courants grâce à `--assetIndex`, absent des serveurs. Une heure de départ inconnue est remplacée par celle de l'ouverture.

**Activités des applications.** `shared.rs` parle le protocole local de Discord : bonjour avec l'identifiant de l'application, dont le nom public est demandé à Discord, puis `SET_ACTIVITY`. `shared.ts` appelle `shared_activities`, qui répond dès qu'une activité change ou au bout de 25 s, puis envoie `LOCAL_ACTIVITY_UPDATE` avec un canal par application. Les images sont préparées par la fonction de Discord lui-même, retrouvée dans sa page (`findImages`) ; sans elle, l'activité s'affiche sans image. Une application fermée ou déconnectée retire son activité. Un jeu détecté est masqué si une application partage déjà le même programme, identifiant ou nom. Le réglage « Partager mon activité » s'applique aussi.

**Réglages intégrés.** `onPageChange` repère les réglages utilisateur grâce aux attributs `data-settings-sidebar-item`. La catégorie Oxalis (Paramètres, À propos, Plugins) est placée après celle de l'application et construite sur son modèle pour en garder l'apparence. Ses pages recouvrent le contenu de Discord, qui reste monté derrière. À la fermeture ou au clic sur une autre rubrique, tout ce qui a été modifié est rendu à Discord avant que son propre gestionnaire ne réagisse. `Ctrl+,` ouvre la page Paramètres ; il est ignoré si une autre fenêtre modale est affichée ou si un champ des réglages est en cours de saisie. Les changements sont enregistrés un par un, dès le clic ; en cas d'échec, le contrôle revient à la valeur enregistrée. La langue vient de l'attribut `lang` que Discord met sur la page, relu à chaque ouverture ; l'anglais sert de secours. La page Plugins liste les plugins de `get_plugins`, sauf `oxalis-info`, simple vérification interne.

**Mises à jour.** `updates.ts` garde un état unique, affiché par le message en bas à droite et par « À propos ». La recherche automatique échoue en silence ; celle demandée par l'utilisateur affiche l'erreur. « Plus tard » cache cette version jusqu'au prochain lancement. `install_update` refait lui-même la recherche, télécharge, vérifie, arrête les plugins, puis lance l'installeur, qui remplace les fichiers et rouvre Oxalis. La configuration et la session sont dans d'autres dossiers et ne sont pas touchées. Rust envoie le pourcentage par l'évènement `oxalis:update`.

**Rapport de problème.** `warn` note un détail, `fail` un vrai problème (`log.ts`). `report.ts` note aussi les exceptions non rattrapées, si la première ligne de leur pile est dans un fichier d'Oxalis : Discord relance les erreurs, donc le fichier annoncé par le navigateur est toujours le sien. Un plugin personnel en panne est noté sans être proposé. Un problème est proposé une fois par version, et une seule question est posée par lancement. Un arrêt brutal est proposé au lancement suivant. Le journal tient dans deux fichiers de 128 Ko, avec 300 messages différents au plus par lancement. Une panne du moteur web lui-même, ou un arrêt avant l'ouverture du dossier d'Oxalis, n'est pas notée.

**Partage d'écran.** `navigator.mediaDevices.getDisplayMedia` est remplacé. Notre fenêtre (résolution, images par seconde, son) s'affiche d'abord, puis l'appel d'origine est fait avec les contraintes fusionnées (`buildConstraints`). Le clic sur « Continuer » compte comme une action de l'utilisateur, ce qui autorise l'ouverture du sélecteur natif. Si notre fenêtre échoue, le partage fonctionne sans elle. Le dernier choix est gardé pendant la session.

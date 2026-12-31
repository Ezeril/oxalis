<p align="center"><img src=".github/images/banniere.webp" alt="Oxalis" width="100%"></p>

<p align="center"><b>Un Discord de bureau pour Windows, que tu peux régler et compléter avec des plugins.</b></p>

<p align="center"><a href="../../releases/latest"><b>Télécharger pour Windows</b></a> &nbsp;•&nbsp; <a href="https://oxalis.officiel-dev.workers.dev/">Site</a> &nbsp;•&nbsp; <a href="https://oxalis.officiel-dev.workers.dev/documentation">Documentation</a> &nbsp;•&nbsp; <a href="PLUGINS.md">Créer un plugin</a> &nbsp;•&nbsp; <a href="../../issues">Signaler un problème</a> &nbsp;•&nbsp; <a href="README.en.md">English</a></p>

> [!WARNING]
> **Discord n'autorise pas les clients modifiés.** Utiliser Oxalis, surtout avec des plugins, peut entraîner des sanctions sur ton compte. Oxalis est un projet indépendant, ni créé ni approuvé par Discord.

<p align="center"><img src=".github/images/apercu-fr.webp" alt="Une fausse conversation dans Oxalis, avec la liste des plugins et des options de confort" width="100%"></p>

<p align="center"><sub>Illustration : le serveur et les personnes sont inventés.</sub></p>

## Ce qu'Oxalis ajoute

- **Une seule barre en haut**, avec les boutons de la fenêtre dans celle de Discord.
- **Tes mentions sur l'icône** de la barre des tâches, qui clignote quand on te mentionne.
- **Le partage d'écran réglé avant de commencer** : résolution, fluidité et son.
- **Du confort** : toujours au premier plan, flou en arrière-plan, filtre chaud le soir, heure dans la barre.
- **Les 31 langues de Discord** : Oxalis suit celle que tu as choisie.
- **Des corrections au clic droit** sur un mot mal écrit, avec le correcteur de Windows.
- **Des mises à jour en un clic**, sans rien désinstaller.

## Plugins

Quatre plugins sont fournis, désactivés au départ : répondre d'un double-clic, afficher le nombre de membres, réparer les mentions inconnues et marquer tous les serveurs comme lus. La [bibliothèque](https://oxalis.officiel-dev.workers.dev/plugins) en propose d'autres, à installer d'un clic depuis la page Plugins. Tu peux aussi [écrire les tiens](PLUGINS.md).

| Plugins | Paramètres |
|---|---|
| ![Page Plugins d'Oxalis, dans les paramètres de Discord](.github/images/plugins.webp) | ![Page Paramètres d'Oxalis, avec les notifications et les options de confort](.github/images/reglages.webp) |

## Installer

Il faut Windows 10 ou 11, à jour.

1. Télécharge `Oxalis_…_x64-setup.exe` depuis la [dernière version](../../releases/latest).
2. Ouvre-le. L'installation concerne seulement ton compte Windows et ne demande pas les droits administrateur.
3. Lance Oxalis et connecte-toi à Discord.

Windows peut afficher « Windows a protégé votre ordinateur », car Oxalis est encore peu connu. Si le fichier vient bien de la page des versions, clique sur « Informations complémentaires », puis « Exécuter quand même ».

## Ce qu'Oxalis fait de tes données

Oxalis affiche le client web officiel de Discord. Il n'installe aucun certificat, n'intercepte aucun trafic et n'injecte rien dans d'autres programmes. Il interroge la page des versions de ce dépôt pour ses mises à jour, et le site d'Oxalis pour la liste des plugins de la bibliothèque. Les mots à corriger restent sur ton ordinateur.

Il garde un journal de ses propres problèmes dans `%APPDATA%\org.oxalis.desktop\logs` et ne l'envoie jamais. Pour signaler un problème, ouvre Paramètres > Oxalis > À propos : tu lis le rapport, puis tu choisis de le copier ou de l'ouvrir sur GitHub.

## Compiler Oxalis

- Visual Studio Build Tools avec « Développement Desktop en C++ »
- Rust stable (via rustup), version 1.92 ou plus
- Node.js 22.18 ou plus
- WebView2, inclus dans Windows 10 et 11 à jour
- Environ 10 Go libres sur le disque pour les compilations

```bat
:: 1. Exécutant TypeScript (une fois, puis à chaque modification de runner/)
cd runner
npm ci
npm run build
cd ..

:: 2. Vérification complète
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd runner && npm run check && cd ..

:: 3. Lancer l'application
cargo run -p oxalis-desktop
```

La CI GitHub reproduit ces vérifications sur Windows et Linux. Le build du bureau
nécessite que `runner/dist/oxalis-runner.js` ait été généré avant l'appel à Cargo.

## Organisation

| Dossier | Rôle |
|---|---|
| `crates/oxalis-config` | Configuration TOML : écriture atomique et migrations |
| `crates/oxalis-patch` | Définition, validation et implémentation de référence des patchs |
| `crates/oxalis-plugin-api` | API publique des plugins Rust |
| `crates/oxalis-core` | Gestionnaire de plugins : cycle de vie, dépendances, isolation |
| `apps/oxalis-desktop` | Application Tauri 2 |
| `runner/` | Exécutant TypeScript injecté dans le client web |
| `fixtures/` | Cas de test communs à Rust et TypeScript |

Voir aussi [`ARCHITECTURE.md`](ARCHITECTURE.md), [`CODE_MAP.md`](CODE_MAP.md) et [`CHANGELOG.md`](CHANGELOG.md).

Pour publier une version : [`PUBLICATION.md`](PUBLICATION.md).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE). Tu peux utiliser, modifier et partager Oxalis, mais pas dans un but commercial. Toute copie doit être accompagnée de cette licence et de sa ligne « Required Notice ». Pour un usage commercial, demande l'accord d'Ezeril et de Nexon. Les plugins écrits dans leurs propres fichiers peuvent avoir la licence de leur choix.

Le système de plugins s'inspire de Vencord, sans reprendre son code. Les licences des composants utilisés sont dans [`THIRD-PARTY.txt`](THIRD-PARTY.txt).

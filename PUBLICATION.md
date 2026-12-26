# Publier Oxalis

Oxalis cherche les mises à jour au démarrage, puis toutes les six heures. Il propose la nouvelle version, l'installe par-dessus l'ancienne et se rouvre : personne n'a à désinstaller quoi que ce soit. Rien ne s'installe sans un clic.

## Une seule fois

1. Mets le projet dans un dépôt GitHub **public** : sinon, les utilisateurs ne peuvent pas télécharger les versions.
   Avant le premier envoi, vérifie que `git rev-parse --show-toplevel` répond bien le dossier du projet.
2. Crée ta clé de signature et choisis un mot de passe :

   ```powershell
   npx @tauri-apps/cli@2.13.1 signer generate -w "$HOME\.tauri\oxalis.key"
   ```

3. Dans le dépôt, ouvre Settings → Secrets and variables → Actions, puis ajoute :

   | Onglet | Nom | Valeur |
   |---|---|---|
   | Secrets | `TAURI_SIGNING_PRIVATE_KEY` | contenu de `oxalis.key` |
   | Secrets | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | ton mot de passe |
   | Variables | `OXALIS_UPDATE_PUBKEY` | contenu de `oxalis.key.pub` |

> ⚠️ Garde une copie de `oxalis.key` et de son mot de passe hors du projet, et ne les partage jamais. Sans eux, les versions déjà installées refuseront toutes les suivantes. Ne renomme pas non plus le dépôt : son adresse est inscrite dans chaque version.

## Présenter le dépôt

Sur la page du dépôt, clique sur la roue dentée à côté de « About » :

- **Description :** `Un Discord de bureau pour Windows, à régler et compléter avec des plugins. / A desktop Discord for Windows you can adjust and extend with plugins.`
- **Website :** `https://oxalis.officiel-dev.workers.dev/`
- **Topics :** `discord` `discord-client` `desktop-app` `windows` `rust` `tauri` `webview2` `typescript` `plugins`

Dans Settings → General → Social preview, envoie `.github/images/partage.png` : c'est l'image affichée quand quelqu'un partage le lien. Dans Settings → General → Features, garde « Issues » coché : le bouton « Partager sur GitHub » du rapport en a besoin.

## À chaque version

1. Change `version` dans `Cargo.toml`, à la racine. C'est le seul endroit. Écris ensuite les nouveautés dans `RELEASE_NOTES.md`, avec le même numéro.
2. Envoie tes changements sur GitHub.
3. Onglet Actions → Release → « Run workflow ». Les tests passent, puis un brouillon est créé avec l'installeur signé.
4. Onglet Releases : essaie l'installeur, relis les nouveautés, puis clique sur « Publish release ». Ne coche pas « pre-release » : la version ne serait pas proposée.

Les utilisateurs ne reçoivent la version qu'après l'étape 4. Une version compilée avec `cargo build` n'a pas d'adresse de mise à jour et ne contacte pas GitHub.

## Images et installeur

| Fichier | Rôle |
|---|---|
| `.github/images/` | Images du README et image de partage |
| `apps/oxalis-desktop/installer/header.bmp`, `sidebar.bmp` | Images de l'installeur : 150 × 57 et 164 × 314 pixels |
| `apps/oxalis-desktop/installer/hooks.nsh` | Description affichée au début de l'installation, dans ses 22 langues |

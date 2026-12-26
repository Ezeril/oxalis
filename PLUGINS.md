# Créer un plugin

Dans Discord, ouvre Paramètres > Oxalis > Plugins, puis « Ouvrir le dossier ». Oxalis y crée un plugin d'exemple. Un plugin est un dossier dont le nom sert d'identifiant (minuscules, chiffres et tirets) :

| Fichier | Rôle |
|---|---|
| `plugin.toml` | Obligatoire : nom, version, description, auteurs et patchs éventuels |
| `style.css` | Facultatif : change l'apparence de Discord |
| `script.js` | Facultatif : s'exécute une fois la page prête |

```toml
name = "Mon plugin"
version = "1.0.0"
description = "Ce qu'il fait, en une phrase."
authors = [{ name = "Ton nom", discord = "123456789012345678" }]

# Facultatif : modifier le code de Discord (voir ARCHITECTURE.md, §4)
[[patches]]
find = "texte présent dans un seul module"
replacements = [{ pattern = "ancien", replace = "nouveau" }]
```

Un script dispose de `oxalis.loadUser(id)`, qui demande à Discord le profil public d'un compte, de `oxalis.memberCounts(serveur)`, qui rend `{ total, online, voice }`, de `oxalis.memberCountLabel(sorte, nombre)`, qui rend `{ number, label }` dans la langue de Discord (`sorte` vaut `online`, `total` ou `voice`), et de `oxalis.onMemberCounts(fonction)`, appelée quand un de ces nombres a pu changer. `oxalis.problem(message, erreur)` note un problème dans le journal d'Oxalis ; n'y mets rien de privé.

Clique sur « Redémarrer », puis active le plugin sur sa carte. En cas d'erreur, la carte indique la ligne à corriger. Si un plugin empêche Discord de s'afficher, mets `safe_mode = true` sous `[general]` dans `%APPDATA%\org.oxalis.desktop\oxalis.toml`.

> ⚠️ Un script ou un patch a accès à tout ton compte Discord, messages compris. N'installe que des plugins de personnes de confiance.

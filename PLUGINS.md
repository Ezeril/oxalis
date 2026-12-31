# Créer un plugin

Dans Discord, ouvre Paramètres > Oxalis > Plugins, puis « Ouvrir le dossier ». Oxalis y crée un plugin d'exemple. Un plugin est un dossier dont le nom sert d'identifiant (minuscules, chiffres et tirets) :

| Fichier | Rôle |
|---|---|
| `plugin.toml` | Obligatoire : nom, version, description, auteurs, réglages et patchs éventuels |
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

## Laisser choisir une couleur, un texte ou une option

Déclare un réglage dans `plugin.toml`. Oxalis l'affiche sur la carte du plugin, retient le choix et l'applique sans redémarrer :

```toml
[[settings]]
id = "couleur"
type = "color"
label = "Couleur du trait"
default = "#a78bfa"
```

| `type` | Affiché comme | `default` | Dans `style.css` |
|---|---|---|---|
| `"color"` | Un choix de couleur | `"#a78bfa"`, toujours six chiffres | La couleur |
| `"toggle"` | Un interrupteur | `true` ou `false`, sans guillemets | `1` ou `0` |
| `"text"` | Un champ de texte | Du texte, 500 caractères au plus | Le texte entre guillemets, pour `content` |

`id` s'écrit en minuscules, chiffres et tirets. Ajoute un bloc `[[settings]]` par réglage, 20 au plus, à la fin du fichier : une ligne placée après un bloc en fait partie. Les réglages se voient quand le plugin est activé.

Dans `style.css`, la valeur est dans `--oxalis-` suivi de l'`id` :

```css
[data-list-id="chat-messages"] > li:hover {
  box-shadow: inset 3px 0 var(--oxalis-couleur);
}
```

Chaque plugin a ses propres variables : deux plugins peuvent utiliser le même `id`. Dans `script.js`, `oxalis.onSetting` suit la valeur :

```js
oxalis.onSetting("couleur", (couleur) => console.log(couleur));
```

Les réglages demandent Oxalis 0.1.3 ou plus récent.

## Ce que `script.js` peut utiliser

| Fonction | Rôle |
|---|---|
| `oxalis.setting(id)` | Rend la valeur actuelle d'un réglage : `true` ou `false` pour un interrupteur, du texte sinon |
| `oxalis.onSetting(id, fonction)` | Appelle ta fonction avec la valeur tout de suite, puis à chaque changement. Rend une fonction pour arrêter |
| `oxalis.whenReady(fonction)` | Appelle ta fonction une fois Discord connecté. Mets-y tout ce qui lit ses données |
| `oxalis.store(nom)` | Données internes de Discord : `"GuildStore"`, `"ReadStateStore"`, `"SelectedChannelStore"`… |
| `oxalis.dispatch(action)` | Envoie une action à Discord, comme s'il l'avait faite lui-même. À attendre avec `await` |
| `oxalis.onAction(type, fonction)` | Appelle ta fonction à chaque action de ce type (`"MESSAGE_CREATE"`…). Rend une fonction pour arrêter |
| `oxalis.addServerButton({ label, icon, onClick })` | Ajoute un bouton rond en haut de la liste des serveurs. Rend une fonction pour le retirer |
| `oxalis.onPageChange(fonction)` | Appelle ta fonction au plus une fois par image quand la page change, avec `has(sélecteur)`, qui dit si un élément correspondant vient d'être ajouté. Rend une fonction pour arrêter. Préfère-la à ton propre `MutationObserver` |
| `oxalis.loadUser(id)` | Demande à Discord le profil public d'un compte |
| `oxalis.memberCounts(serveur)` | Rend `{ total, online, voice }` |
| `oxalis.onMemberCounts(fonction)` | Appelle ta fonction quand un de ces nombres a pu changer |
| `oxalis.memberCountLabel(sorte, nombre)` | Rend `{ number, label }` dans la langue de Discord ; `sorte` vaut `online`, `total` ou `voice` |
| `oxalis.problem(message, erreur)` | Note un problème dans le journal d'Oxalis ; n'y mets rien de privé |

### Exemple : un bouton qui agit sur Discord

```js
oxalis.whenReady(() => {
  const servers = oxalis.store("GuildStore");
  oxalis.addServerButton({
    label: "Compter mes serveurs",
    icon: "M4 4h16v4H4zM4 10h16v4H4zM4 16h16v4H4z",
    onClick: () => console.log(Object.keys(servers.getGuilds()).length),
  });
});
```

`icon` est le contenu de l'attribut `d` d'un tracé SVG de 24 × 24. Le bouton est désactivé pendant que `onClick` travaille, si elle rend une promesse.

### Pour marquer des salons comme lus

`GuildStore.getGuilds()` donne les serveurs, `GuildChannelStore.getSelectableChannelIds(serveur)` leurs salons, `ReadStateStore.hasUnread(salon)` dit s'il reste du nouveau et `ReadStateStore.lastMessageId(salon)` donne le dernier message. L'action attendue par Discord :

```js
await oxalis.dispatch({
  type: "BULK_ACK",
  context: "APP",
  channels: [{ channelId, messageId, readStateType: 0 }],
});
```

Envoie tous les salons en une seule action : Discord les regroupe lui-même par 100. Marquer comme lu ne s'annule pas.

Ces noms viennent de Discord et peuvent changer sans prévenir. Pour les découvrir, regarde ce que rend `oxalis.store(...)` dans un `console.log`.

## Essayer ton plugin

Clique sur « Redémarrer », puis active le plugin sur sa carte. En cas d'erreur, la carte indique la ligne à corriger. Si un plugin empêche Discord de s'afficher, mets `safe_mode = true` sous `[general]` dans `%APPDATA%\org.oxalis.desktop\oxalis.toml`.

## Partager ton plugin

La [bibliothèque de plugins](https://oxalis.officiel-dev.workers.dev/plugins) réunit les plugins partagés, aussi proposés dans la page Plugins d'Oxalis. Sa page explique [comment proposer le tien](https://oxalis.officiel-dev.workers.dev/plugins#proposer) et ce qui est demandé pour l'accepter.

> ⚠️ Un script ou un patch a accès à tout ton compte Discord, messages compris. N'installe que des plugins de personnes de confiance.

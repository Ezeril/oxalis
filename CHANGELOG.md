# Journal des modifications

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/). Le projet suit [SemVer](https://semver.org/lang/fr/).

## [0.1.4] — glisser-déposer, quêtes et couleurs

### Ajouté

- Bouton « Faire cette quête dans Discord » sur les quêtes de jeu, que Discord réserve à son application : il ouvre sa page Quêtes, ou sa page de téléchargement si elle n'est pas installée.

### Modifié

- Le choix d'une couleur dans les réglages d'un plugin reprend la présentation de Discord, à la place de la fenêtre du moteur web.

### Retiré

- Plugin d'exemple. Celui des versions précédentes disparaît au démarrage s'il n'a été ni modifié ni activé.

### Corrigé

- Le glisser-déposer de Discord fonctionne : déplacer un rôle, un salon ou un serveur, ou déposer un fichier dans une conversation. Tauri le remplaçait par le sien, et la page ne recevait plus rien.

## [0.1.3] — bibliothèque de plugins et corrections orthographiques

### Ajouté

- Bibliothèque de plugins dans la page Plugins : chaque plugin partagé s'installe d'un clic, puis se met à jour ou se supprime au même endroit. Il reste désactivé jusqu'à ce que tu l'actives, et un seul redémarrage suffit. Un lien ouvre son code avant l'installation. Un plugin personnel ou modifié n'est jamais remplacé ni supprimé.
- Réglages de plugins : un créateur déclare une couleur, un interrupteur ou un texte dans `plugin.toml`, et Oxalis l'affiche sur la carte du plugin, le retient et l'applique sans redémarrer. Le plugin le lit dans `style.css` (`var(--oxalis-…)`) ou avec `oxalis.setting` et `oxalis.onSetting`. Le plugin d'exemple en montre un.
- Recherche en haut de la page Plugins : elle filtre les plugins fournis, ceux de la bibliothèque et les tiens, d'après leur nom, leur description ou leur créateur, sans tenir compte des accents. Échap l'efface.
- Avis quand un plugin installé depuis la bibliothèque a une nouvelle version : « Voir » ouvre la page Plugins sur ce plugin, « Plus tard » cache l'avis jusqu'au prochain démarrage ou à la version suivante. Oxalis vérifie au démarrage, puis toutes les six heures, seulement si un tel plugin est installé.
- Corrections orthographiques dans le menu du clic droit d'Oxalis : jusqu'à cinq propositions en haut du menu pour un mot mal écrit, dans la langue de Discord et celles du moteur web. Elles viennent du correcteur de Windows, sur l'ordinateur ; le mot n'est ni envoyé ni noté. Il fallait jusqu'ici ouvrir le menu du moteur web avec `Maj` + clic droit, qui reste disponible pour ajouter un mot au dictionnaire.

## [0.1.2] — corrections

### Performances

- Serveurs : la page est bien plus fluide, car le panneau des salons est maintenant dessiné à part, comme l'étaient déjà les messages privés. Mesuré avec 84 serveurs sur un écran 144 Hz : de 70–80 à environ 140 images par seconde quand la souris bouge, et de 50–60 à 120–138 en faisant défiler les salons. Le processeur travaille autant pendant ces mouvements, mais pour deux fois plus d'images en défilement.

### Ajouté

- Les applications qui partagent leur activité avec Discord (musique, émulateurs, jeux, éditeurs…) s'affichent sur le profil avec leurs textes, images, durée et boutons. Rien à régler : elles trouvent Oxalis comme elles trouvent Discord. Si une application et un jeu détecté désignent le même programme, une seule activité est affichée.
- `read-all` : un bouton en haut de la liste des serveurs marque comme lus tous leurs salons, vocaux et fils suivis. Les messages privés ne changent pas. Désactivé par défaut. Créateur : DJEDJE.
- Les jeux d'une bibliothèque Steam sont reconnus grâce à leur numéro, même si leur programme n'est pas dans la liste de Discord.

### Corrigé

- Un service de Windows ou un logiciel courant pouvait être pris pour un jeu du même nom de fichier, avec une durée de plus de 50 ans. Un nom court ou vague doit maintenant être confirmé par le dossier ou la description du programme ; les programmes de Windows et ceux que Discord exclut sont ignorés. Une heure de départ inconnue n'est plus jamais affichée.
- Ligne transparente en bas de la fenêtre agrandie, quand la barre des tâches se masque automatiquement. Elle venait d'un réglage de la 0.1.1 pour le redimensionnement, retiré : la fenêtre se comporte de nouveau comme en 0.1.0.
- Un jeu resté en arrière-plan sans fenêtre n'est plus affiché sur le profil. Le temps de jeu compte depuis l'ouverture de sa fenêtre.

## [0.1.1] — fluidité, jeux et plugins

### Performances

- Défilement plus fluide et moins gourmand : la liste des membres, les messages privés et la colonne « En ligne » sont dessinés à part. Mesuré avec beaucoup de serveurs sur un écran 144 Hz : de 100 à 144 images par seconde, avec 10 à 40 % de processeur en moins pour la page pendant le défilement.
- Un seul suivi des changements de la page pour la barre, les réglages et les plugins, au lieu d'un chacun. La page entière n'est plus parcourue à chaque image : seuls les éléments ajoutés le sont.
- Redimensionnement de la fenêtre plus fluide : Windows ne prépare plus à chaque taille une surface qu'Oxalis n'utilisait pas. Mesuré avec beaucoup de serveurs sur un écran 144 Hz : environ 88 tailles par seconde au lieu de 66. La fenêtre apparaît maintenant quand la page est prête à dessiner, au plus tard après 1,5 s.

### Ajouté

- Le jeu lancé sur le PC s'affiche sur le profil, à partir de la liste publique de Discord. Les jeux Java sont reconnus avec les lanceurs et les chargeurs de mods courants. La détection suit le réglage de Discord « Partager mon activité » (Confidentialité des activités) et s'arrête s'il est désactivé.
- Plugins personnels : `oxalis.store`, `oxalis.dispatch` et `oxalis.onAction` pour lire les données de Discord et agir dessus, `oxalis.whenReady` pour attendre la connexion, `oxalis.addServerButton` pour ajouter un bouton à la liste des serveurs, et `oxalis.onPageChange`, appelée au plus une fois par image quand la page change. `PLUGINS.md` décrit chaque fonction avec un exemple.

### Corrigé

- Images parfois très longues à charger après un moment sans activité : une connexion HTTP/3 pouvait rester bloquée 15 secondes. Oxalis utilise maintenant HTTP/2.

## [0.1.0] — première version publique

### Ajouté — installeur

- Installeur Windows en 22 langues, choisies selon celle du système, au nom d'Ezeril et Nexon. Logo, images aux couleurs d'Oxalis et description avec l'avertissement sur les clients modifiés.
- La licence d'Oxalis et celles de ses composants (`THIRD-PARTY.txt`, produit par `tools/licences.mjs`) sont installées avec l'application.

### Modifié — licence

- Oxalis passe de la MPL-2.0 à la PolyForm Noncommercial 1.0.0 : le code reste visible, modifiable et partageable, sauf pour un usage commercial.

### Corrigé

- Ligne blanche en bas de la fenêtre agrandie lorsque la barre des tâches se masque automatiquement.
- Déplacement de la fenêtre bloqué après un clic très bref sur la barre.
- Liens externes sans effet : ils s'ouvrent maintenant dans le navigateur par défaut (HTTPS uniquement).
- Entrée « Oxalis » absente des réglages Discord : elle attendait un changement d'adresse qui n'a pas lieu, et son observateur échouait au démarrage.
- Raccourci `Ctrl+,` rétabli : il ouvre la page Oxalis dans les réglages Discord.
- Option `taskbar_badge` ajoutée à la page Oxalis ; elle ne pouvait être changée que dans le fichier. L'ancienne interface locale ne l'efface plus en enregistrant.
- Une navigation bloquée ne journalise plus l'adresse complète, seulement le site.
- CI : la tâche Rust compile maintenant le runner avant l'application, qui en a besoin.

### Ajouté — mises à jour

- Oxalis se met à jour tout seul après un clic : message en bas à droite quand une version est disponible, progression, puis fermeture et réouverture. Réglages et session conservés. Recherche manuelle dans À propos.
- Chaque version est signée ; un fichier modifié ou annoncé avec un faux numéro est refusé.
- Publication depuis GitHub : l'action « Release » prépare un brouillon avec l'installeur signé. Le numéro de version n'est plus qu'à un seul endroit, `Cargo.toml`.

### Ajouté — rapport de problème

- Oxalis note ses propres problèmes dans un journal gardé sur l'ordinateur. Rien n'est envoyé : après un nouveau problème, un message propose une fois de voir le rapport, avec « Non merci » ou « Voir le rapport ». Aussi dans À propos → Signaler un problème.
- Le rapport s'affiche en entier avant tout partage, puis se copie ou s'ouvre prérempli sur GitHub (versions publiées seulement). Adresses complètes, jetons, identifiants, courriels et dossier Windows sont retirés avant l'écriture.
- Les messages flottants s'empilent au lieu de se recouvrir.

### Ajouté — options de confort

Désactivées par défaut, elles s'appliquent sans redémarrer :

- `always_on_top` : fenêtre toujours au premier plan, sauf agrandie, pour ne pas bloquer une barre des tâches qui se masque.
- `blur_inactive` : page floutée quand une autre fenêtre est active.
- `night_filter` : couleurs plus chaudes de 21 h à 7 h.
- `title_clock` : heure à côté des flèches, avec la barre de titre intégrée.

### Catégorie Oxalis dans les réglages

- Les réglages Oxalis ont leur propre catégorie dans le menu de Discord, avec trois pages : Paramètres, À propos et Plugins. `Ctrl+,` ouvre Paramètres.
- À propos : version d'Oxalis, moteur d'affichage, licence et avertissement sur les clients modifiés.
- Plugins : un interrupteur par plugin, et un message si le mode sans échec est actif ou si un plugin n'a pas démarré.

### Ajouté — plugins personnels et créateurs

- Dossier de plugins personnels : un sous-dossier par plugin avec `plugin.toml`, et au choix `style.css`, `script.js` et des patchs. Bouton « Ouvrir le dossier » dans la page Plugins, exemple fourni, désactivés par défaut.
- Page Plugins en cartes : version, description, ce que le plugin modifie, créateurs, et raison du refus si un dossier est mal écrit.
- À propos présente Ezeril et Nexon, les créateurs d'Oxalis, avec leur photo Discord actuelle et un lien vers leur profil Discord.

### Ajouté — plugins intégrés

- `double-click` : un double-clic sur un message y répond, ou modifie le sien ; avec `Maj`, la réponse ne mentionne personne. Les liens, images et blocs de code gardent leur double-clic. Désactivé par défaut. Il remplace `message-seconds`.
- `valid-mentions` : affiche le vrai nom à la place de « @utilisateur-inconnu ». Seuls les profils des mentions visibles sont demandés à Discord, un par seconde au plus et une seule fois. Désactivé par défaut. Idée du plugin ValidUser de Vencord, code écrit pour Oxalis.
- `member-count` : nombre de personnes en ligne, sur le serveur et en vocal, au-dessus de la liste des membres. Lu dans la mémoire du client, sans requête ; seuls les salons vocaux visibles sont comptés. Désactivé par défaut. Idée du plugin MemberCount de Vencord, code écrit pour Oxalis.
- Bouton « Redémarrer » quand un changement demande un redémarrage, et après l'ouverture du dossier des plugins.
- Moteur de patchs adapté au vrai code de Discord : il intercepte aussi la table principale des modules, sait reconstruire les factories écrites comme des méthodes et agit avant leur première exécution. Un module patché qui échoue est remplacé par l'original.

### Affichages natifs remplacés

- Menu du clic droit sur les images, les liens, les champs et le texte sélectionné : il a l'apparence de Discord et suit sa langue. `Maj` + clic droit garde le menu du moteur web, seul à proposer les corrections orthographiques.
- Bulles d'aide de la barre du haut et listes déroulantes d'Oxalis (page de réglages, partage d'écran).
- Panneau des téléchargements : un message indique le fichier enregistré. Un fichier existant n'est jamais remplacé.
- Les raccourcis d'impression, de recherche dans la page et d'enregistrement de la page n'ouvrent plus de panneau. Les suggestions de saisie du moteur web sont désactivées.

### Page Oxalis

- Options rangées en quatre rubriques, chacune avec une phrase d'explication. L'adresse Discord devient un choix de version (stable, PTB, Canary).
- Chaque réglage est enregistré dès qu'il change ; un message indique quand il faut redémarrer Oxalis.
- La page, la fenêtre affichée avant un partage d'écran et les bulles d'aide de la barre du haut suivent la langue de Discord, dans chacune des 31 langues que Discord propose. L'anglais ne sert que si Discord en ajoute une nouvelle.

### Performances

- Fenêtre réduite : la page est masquée et le moteur web cesse de dessiner et libère de la mémoire. Messages, notifications et appels continuent.
- Une seule fenêtre : relancer Oxalis ramène celle qui est déjà ouverte.
- La barre ne force plus de calcul de mise en page à chaque changement de la page.
- La recherche Webpack ne lit plus toutes les propriétés de `window` et s'arrête après une minute sans résultat.

### Ajouté — pastille des mentions

- Pastille rouge avec le nombre de mentions (1 à 9, puis « 9+ ») sur l'icône d'Oxalis dans la barre des tâches : disque rouge plein et chiffres lissés. Pastille « non lu » (point blanc) pour les messages non lus sans mention. Dimensions, couleur et position reprises du client officiel ; chiffres en Segoe UI Semibold. La pastille est reposée quand la fenêtre revient au premier plan et redessinée si l'échelle de l'écran change. Nouveau logo : trèfle violet. Option `taskbar_badge`, activée par défaut. Aucun accès supplémentaire pour la page.
- Clignotement de l'icône quand une mention arrive et qu'Oxalis est en arrière-plan. Les anciennes mentions ne le déclenchent pas au démarrage. Option `taskbar_flash`, activée par défaut. Il ne tient pas compte du mode « Ne pas déranger ».

### Ajouté — barre de titre et partage d'écran

- Contrôles de fenêtre intégrés à la barre du client web, comme dans l'application officielle : précédent/suivant, réduire, agrandir et fermer ; déplacement de la fenêtre et double-clic pour l'agrandir. Ils remplacent la barre de Windows. Option `custom_titlebar`.
- Fenêtre de réglages avant le sélecteur natif de partage d'écran : résolution (720p à source), 15, 30 ou 60 images/s, son système. Option `screen_share_picker`.
- Exception IPC D8 : la page n'a accès qu'à quatre commandes de fenêtre.
- La fenêtre principale ne peut plus naviguer hors des domaines officiels.

### Ajouté — étape 1 : squelette

- Workspace Cargo : `oxalis-config`, `oxalis-patch`, `oxalis-plugin-api`, `oxalis-core` et l'application `oxalis-desktop` (Tauri 2.13).
- Configuration TOML avec écriture atomique, migrations, mise de côté des fichiers illisibles et refus des schémas plus récents.
- Moteur de patch : règle « unique ou désactivé », atomicité, syntaxe portable entre Rust et JavaScript, modèles `$1` à `$9`, `$&` et `$$`.
- Exécutant TypeScript, copie fidèle du moteur Rust, vérifiée sur 15 cas communs (`fixtures/patch-cases.json`).
- API des plugins Rust : manifeste, permissions, compatibilité SemVer de l'API.
- Gestionnaire de plugins : ordre des dépendances, détection des cycles, isolation des erreurs et des paniques, arrêt en cascade, plugins indispensables.
- Application : seules les adresses officielles sont chargées, exécutant injecté sans accès IPC, arrêt propre des plugins à la fermeture.
- Licence MPL-2.0, icône provisoire, documentation (`README`, `ARCHITECTURE`, `CODE_MAP`).

### Modifié

- Le runner installe maintenant un intercepteur Webpack qui examine les factories des chunks Discord et applique les patchs avant leur exécution. Les factories non modifiées restent intactes, les erreurs sont isolées et les diagnostics sont dédupliqués.
- Ajout d'une CI et d'une commande `npm run check` pour vérifier formatage, Clippy, tests, typecheck et build.
- Réglages Oxalis intégrés à ceux de Discord : entrée dans le menu et options générales dans la page. Ils remplacent la fenêtre séparée, le bouton de la barre de titre et le bouton flottant de secours.
- La sauvegarde conserve les réglages des plugins et refuse les schémas de configuration plus récents que celui pris en charge.
- Déclaration des commandes Rust dans l'ACL Tauri : la page peut lire et enregistrer la configuration et lire la liste des plugins, en plus des commandes de fenêtre.
- Ajout du plugin système `oxalis-info`. L'état, les dépendances et les erreurs des plugins sont disponibles côté cœur.
- Retour à la barre de titre précédente : flèches Discord restaurées, sans modification de la mise en page Discord pour préserver le responsive.

### Connu

- L'interception Webpack dépend de la structure interne du client Discord et doit encore être validée sur plusieurs versions réelles du client.
- La catégorie Oxalis et la barre de titre dépendent aussi de la structure de la page Discord : une mise à jour du client peut les masquer.

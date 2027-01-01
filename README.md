# TurboPR PC (version Windows) — 0.6.2

Robot de bureau pour **PR.SOCIAL** et **TurboAbonnés** : **abonnements et J'aime Instagram**. C'est la version PC du robot TurboPR / TurboBot Android :
mêmes réglages, mêmes étapes (TÂCHE · COMMENCÉ · LIEN · VÉRIFICATION · SUIVANTE), même **jeton** (créé dans l'application Admin de l'APK).

> **0.6.2 — nouveautés** :
> - **TikTok › Suivre corrigé** : le robot ne clique plus que le bouton **Suivre / Suivis de l'en-tête du profil** (repéré sur la ligne du bouton « Message », sinon `data-e2e`, sinon le plus haut de la page). Il ne touche plus aux **comptes suggérés** (le carrousel qui apparaît sous l'en-tête après un abonnement), ni à « Message », ni aux vidéos. Dès que le bouton affiche « Suivis ✓ » (ou « Abonné(e) », « Amis »…), retour **immédiat** à PR.SOCIAL pour « Vérifier ».
> - **Console supprimée de la page Robot** : le journal n'est plus que dans la page **Journal**.
> - **4 flux indépendants** (comme le menu HUD de l'APK) : Réglages › *Flux* — **Instagram › Suivre**, **Instagram › J'aime**, **TikTok › Suivre**, **TikTok › J'aime**, chacun avec sa case (et son canal dans le rack de la page Robot). Décocher « TikTok › Suivre » n'arrête plus « Instagram › Suivre ». Les anciens réglages (réseau + type) sont convertis automatiquement.
>
> **0.6.1 — nouveautés** :
> - **2 à 4 navigateurs ensemble** : les boutons **Panneaux / Agrandir / Plein écran** deviennent 3 **petits boutons verticaux** (icônes seules, info-bulle au survol) sur le bord droit de la scène ; la barre du dessus disparaît et les navigateurs gagnent toute la hauteur. En-têtes et pieds de case un peu moins hauts.
> - **Connexion Google** : Google **refuse** volontairement la connexion dans un navigateur intégré / automatisé (« Impossible de vous connecter — ce navigateur ou cette application ne sont peut-être pas sécurisés ») ; le logiciel ne falsifie **pas** l'identité du navigateur pour contourner ce blocage. Quand cette page s'ouvre, le **Journal** explique quoi faire : se connecter à PR.SOCIAL par **e-mail + mot de passe** (« Mot de passe oublié » permet d'en créer un pour un compte créé avec Google) ou choisir **Chrome / Edge / Brave (réel)** dans Réglages › Navigateur (vrai navigateur, accepté par Google).
>
> **0.6.0 — mise à jour en ligne** :
> - Nouveau panneau **Réglages › Mise à jour** + notification et point ● sur « Réglages » quand une version est publiée (vérification au démarrage puis au plus toutes les 6 h).
> - L'administrateur publie depuis l'application Admin (bouton « Publier ») un fichier **signé** : `update.json` (Windows 10/11) ou `update-win7.json` (Windows 7/8). Le logiciel n'accepte que : signature valide (même clé que les jetons, `assets/license_pubkey.txt`), bon produit, version plus récente, adresse `https://github.com/rochtony53-hub/TurboPR-PC/releases/download/…`. Taille et SHA-256 de l'installateur sont revérifiés avant de le lancer.
> - Version **installée** (Setup) : installation silencieuse puis relance automatique. Version **Portable** : un .exe ne peut pas se remplacer lui-même, l'installateur s'ouvre normalement (les réglages et le jeton sont conservés : même dossier de données).
> - Le workflow crée la release GitHub `v<version>` (les 4 .exe + `release.json` / `release-win7.json`). Changer `version` dans `package.json` à chaque nouvelle version ; code de version = major×1 000 000 + minor×1 000 + patch (0.6.0 → 6000).
> - Vérifié ici seulement avec de faux réseaux / installateurs (`tests/updater-test.js`, 72 contrôles, dont une signature produite par le vrai code Java de l'Admin) ; **jamais essayé sur un vrai Windows**.
>
> **0.5.3 — nouveautés** :
> - **Espace TikTok à part** (3e onglet « TikTok », comme l'onglet Instagram) : session propre (`persist:tiktok`), identité de navigateur « propre » (sans « Electron »). C'est **là** qu'on se connecte à TikTok ; le robot y fait les tâches TikTok (Suivre / J'aime) pendant qu'Instagram reste dans son onglet. TikTok n'est chargé qu'à la première utilisation. Si TikTok n'est pas connecté, le robot met TikTok de côté 5 min et continue avec Instagram.
> - **Après « Commencer » : lien tout de suite.** Le robot n'attend plus le compte à rebours du bouton « Vérifier » : il ouvre le lien Instagram/TikTok immédiatement et n'attend les secondes restantes qu'**au retour** sur PR.SOCIAL. Le bouton « Vérifier dans N s » (grisé) est maintenant reconnu (avant, le robot pouvait tourner en rond sur « Continuer »). « Commencer » n'est plus appuyé deux fois de suite.
>
> **0.5.2 — nouveautés** :

> - **TikTok** (Suivre + J'aime), lu comme Instagram : le robot choisit la tâche, « Commencer », ouvre le lien tout de suite dans l'onglet du navigateur, appuie « Suivre » (profil) ou le cœur de la vidéo (colonne de droite, jamais le cœur d'un commentaire ni le « Suivre » de l'en-tête), revient et vérifie. Case « Réseau TikTok » dans les Réglages (activée par défaut). **Compte TikTok non connecté** : la tâche est laissée, TikTok est mis de côté 5 min et le robot continue avec Instagram — connectez-vous à TikTok dans l'onglet du navigateur, il reprendra tout seul.
> - **Navigateur plus fiable en petite case / plusieurs navigateurs** : la page voit une fenêtre virtuelle plus grande (1366×800 au lieu de 1100×560), donc la liste, « Commencer » et le lien restent visibles sans défiler.
> - **Vitesse « Éclair ×3 »** (niveau 6, par défaut) : environ 3× plus rapide que « Ultra Pro » ; pauses internes minimales (150 ms / 20 ms), attentes réduites.
> - **Après « Commencer », le robot reste sur SA tâche** : il attend la fenêtre / le bandeau « Continuer » (jusqu'à 45 s) et ouvre tout de suite le lien Instagram ; il ne clique plus une autre ligne de la liste (plus de « tâche déjà prise »).
> - **Tâches déjà faites jamais refaites** : si le site montre encore une tâche terminée (bandeau « Continuer », fenêtre), le robot ne rouvre pas Instagram, ne re-vérifie pas et **actualise la liste** (menu « Mes tâches » → « Tâches »).
> - **Vérification plus rapide** : attente réduite à 8 s (20 s si le site affiche « en cours de vérification »).
> - **Économiseur de données** (Réglages, activé par défaut) : plus d'images Instagram ni de vidéos pendant que le robot travaille (interface, scripts et pages intactes). Navigateur intégré : filtre de requêtes ; Chrome/Edge/Brave : `Network.setBlockedURLs`.
> - **Jeton conservé** après redémarrage du PC ou arrêt forcé : écritures **atomiques** de `license.json` + copie `.bak`, code appareil mémorisé dans `device.json`, horloge de sécurité écrite au plus 1×/minute.
> - Tests : `tests/datasaver-test.js`, nouveaux scénarios `tests/run.js` (Commencer qui referme la fenêtre, bandeau fantôme, actualisation), `tests/license-test.js` (persistance).
>
> **0.5.1 — nouveautés** :
> - **Réglages → « Limite et types » : « Limite par heure (0 = illimité) »** (ex. 50). Fenêtre glissante de 60 minutes, **par navigateur** : quand la limite est atteinte le robot ne commence plus de nouvelle tâche (statut « Limite 50 tâches/heure atteinte : reprise dans 12 min 05 s »), puis **reprend tout seul** dès qu'une place se libère. La tâche en cours est toujours terminée. Le compteur survit à un arrêt / redémarrage du robot ; réglage modifiable pendant la marche. « dernière heure : N / 50 » est affiché sous l'objectif du jour.
>
> **0.5.0 — nouveautés** :
> - **Deux versions** : **`TurboPR-PC-Setup-0.5.0.exe` / `Portable`** pour **Windows 10 et 11 (64 bits)** (Electron 33) et **`TurboPR-PC-Win7-Setup-0.5.0.exe` / `Win7-Portable`** pour **Windows 7, 8, 8.1 (32 bits, tourne aussi sous Windows 64 bits)** (Electron 22.3.27, le dernier compatible Windows 7). Même code, mêmes réglages, mêmes jetons. Sur GitHub Actions : artefact `prbot-pc-win` (10/11) et `prbot-pc-win7` (7/8).
> - Le navigateur intégré choisit tout seul `WebContentsView` (Electron 33) ou `BrowserView` (Electron 22). Zoom de la petite case arrondi vers le bas (la page voit toujours au moins 1100×560).
> - **Limites Windows 7** : Chromium 108 (ancien) ; Windows 7 doit avoir SP1 et ses mises à jour (certificats racine / TLS 1.2), sinon PR.SOCIAL ou Instagram peuvent refuser de se charger ; si on choisit « Chrome / Edge / Brave », Chrome et Edge s'arrêtent à la version 109 sous Windows 7. Vérifié ici seulement avec de vrais Electron 22 et 33 sous Linux et de faux sites ; **jamais essayé sur un vrai Windows 7**.
> - Tests : `tests/real-electron/run.js` (robot complet dans un vrai Electron) et `tests/real-electron/smoke.js` (appli complète, 5 onglets, captures) : `xvfb-run -a <electron> --no-sandbox tests/real-electron/run.js`.
>
> **0.4.5 — nouveautés** :
> - **PR.SOCIAL** : après « Vérifier », le site ouvre parfois la page **« Mes tâches »** (tâche « Payée », filtres Statut / « En vérification »). Avant, le robot croyait que la vérification durait encore et restait là (« Écran figé » toutes les minutes). Maintenant la page est reconnue, la tâche est **comptée**, le robot revient à **« Tâches »** et cherche la suivante. Si l'écran reste figé 2 fois de suite, il ouvre directement l'adresse du site.
>
> **0.4.4 — nouveautés** :
> - **TurboAbonnés** : quand la page « Tâches » s'ouvre avec la liste **sous le pli** (grand en-tête : « aujourd'hui », « ouvertes », « Tous les réseaux · N tâches », puces TikTok / Instagram…), le robot **reconnaît la page** et **fait défiler** vers le bas (puis flèche « page suivante », puis attente et actualisation) au lieu d'appuyer le menu « Tâches » en boucle.
> - « Commencer » / « Vérifier » / lien : si la zone qui contient le bouton ne bouge plus, le robot essaie les **autres zones défilables** (la page entière d'abord).
>
> **0.4.3 — nouveautés** :
> - **TurboAbonnés** : titres tronqués (« S'abonner sur Inst… ») reconnus ; fenêtre de détail sans titre → le robot reprend le réseau/type de la **ligne cliquée** ; après « page suivante » il **attend** que la liste se redessine (plus de retour à la page 1 en boucle) ; fermeture de fenêtre plus robuste (Échap, bouton ×, clic sur le fond, retour) ; clés de lignes stables ; quand des tâches d'autres réseaux (X, YouTube, TikTok…) se mélangent à Instagram, le filtre « Instagram » est appuyé d'abord.
> - **Instagram** : feuille **« Connaissez-vous X ? »** → le robot appuie **« Suivre quand même »** (jamais « Annuler ») ; **« Profil restreint / au moins 20 ans »** → tâche laissée tout de suite.
> - **Navigateur intégré** : **adresse modifiable** (taper un lien http/https puis Entrée) et menu **🗑 Données** (vider le cache — garde les connexions —, effacer les données de la page, tout effacer ; confirmation avant toute déconnexion).
> - **Fenêtre normale / privée** par navigateur (Réglages › Navigateur) : intégré = session en mémoire effacée à la fermeture ; Chrome/Edge/Brave = mode incognito avec un profil à part. (Cela ne change ni l'adresse IP ni l'ordinateur.)
> - **Plusieurs comptes** : un petit afficheur **par navigateur** (aujourd'hui · session · écart) en haut, au lieu d'un seul.
>
> **v0.4.2 — non testé sur un vrai Windows, dans un vrai Electron, ni sur le vrai PR.SOCIAL / Instagram** (rien de tout cela n'est joignable depuis l'environnement où il a été écrit).
> Ce qui a été testé : le « cerveau » (`core/`), le jeton (jetons créés par le vrai code Java de TurboBot, clé de TEST), le pilotage d'un **vrai Chromium** contre de **faux** sites dessinés d'après vos captures,
> l'interface (vraie page, faux pont `window.prbot`), `main.js` / `preload.js` (faux module `electron` + vrai Chromium) et l'embarquement des vues (fausses `WebContentsView` portées par un vrai Chromium). Voir « Tests ».

## Navigateur : intégré (par défaut) ou Chrome / Edge / Brave
**Réglages › Navigateur** (propre à chaque navigateur de TurboPR, voir plus bas) :
- **Intégré** (défaut) : le robot travaille dans une fenêtre Chromium **dans TurboPR**, aucun autre navigateur à ouvrir. Deux vues (PR.SOCIAL / Instagram), barre ◀ ▶ ⟳ + adresse, sessions conservées (partitions persistantes). Vous vous connectez **vous-même** et validez Cloudflare **à la main** ; le navigateur intégré garde l'identité honnête d'Electron (rien n'est déguisé). **Cloudflare peut le refuser : c'est impossible à promettre** — dans ce cas, choisissez Chrome / Edge / Brave.
- **Chrome / Edge / Brave** (au choix, ou « Autre navigateur » + chemin) : le robot pilote le vrai navigateur dans un profil à part (`%APPDATA%\TurboPR PC\chrome-profile`, `chrome-profile-2`…), port local `127.0.0.1:9223` (+1 par navigateur). **C'est le seul mode qui permet la connexion Google et les extensions** (Google refuse la connexion dans un navigateur intégré, et Electron ne charge pas les extensions Chrome) ; vous y installez vos extensions et vous connectez à Google normalement.

## Plusieurs navigateurs (1 par défaut, 4 au maximum)
- **v0.4.2 — site entier visible, même dans une petite case** : le navigateur intégré dessine toujours le site comme sur un écran d'au moins 1100×560 (mise en page LARGE : menu à gauche, liste, panneau de la tâche, pagination) puis le **réduit** (zoom) pour tenir dans la case ; le curseur du robot est réduit dans la même proportion. Les clics du robot restent justes (coordonnées CSS, vérifié sur un vrai Chromium). Page Robot : panneaux de gauche compacts (≈ 260 px), console basse, bouton **Panneaux** pour les masquer et donner toute la largeur au navigateur.
- **v0.4.2 — « Vos abonnements sont en cours de vérification »** : après 3 refus de suite, le robot met ce type de tâche de côté 3 min et cherche autre chose (défilement de la liste, flèche « page suivante », page suivante…) ; « Afficher d'autres tâches » n'est plus pressé en boucle.
- **v0.4.2 — pause automatique quand Instagram limite l'action** (« réessayez plus tard ») : au lieu d'arrêter le robot, pause de 5, 10, 20, 30, 30 min (compte à rebours dans l'état), puis **reprise automatique** ; arrêt de sécurité après 5 pauses de suite sans tâche réussie.
- **v0.4.1 — « Comptes en même temps : 1 · 2 · 3 · 4 »** (barre des navigateurs) : un seul choix. Cliquer **3** ouvre 3 navigateurs (profils et sessions séparés), les affiche tous (2 en haut, le 3e en bas sur toute la largeur) ; **Tout démarrer** lance les 3 robots en même temps. Même chose pour 2 et 4. Le choix est gardé. Pour réduire (4 → 3…), les robots des navigateurs retirés doivent être arrêtés (sinon le changement est refusé avec un message) ; le navigateur 1 n'est jamais retiré. Test : `tests/count-test.js` (2, 3 puis 4 robots réellement simultanés, chacun sur son faux compte).
- Au départ **1 navigateur**. Bouton **« + Ajouter un navigateur »** (jusqu'à 4). Chacun a **son site (PR.SOCIAL ou TurboAbonnés) et son Instagram**, sa session / son profil, **son propre robot** (même fonctionnement), **ses propres réglages** et ses statistiques ; un nouveau navigateur démarre avec les réglages du 1er puis devient indépendant.
- **Un seul jeton** pour tout le logiciel.
- Vue **« Un seul »** (navigateur sélectionné) ou **« Tous (2×2) »** : tous visibles en même temps, chacun avec son en-tête (voyant, état, PR / IG, ▶ / ■). **Tout démarrer / Tout arrêter** pour les robots.
- Chaque navigateur peut être en mode intégré ou Chrome / Edge / Brave. **Supprimer ce navigateur** (Réglages) : seulement le dernier, jamais le 1er.
- **Honnêteté** : tous les navigateurs partagent **le même PC et la même connexion Internet (même adresse IP)**. TurboPR **ne cache pas** cela (ni proxy, ni changement d'IP, ni empreinte modifiée) : PR.SOCIAL peut donc voir plusieurs comptes venant du même appareil et son règlement peut l'interdire ; c'est à vous de vérifier ses règles.

## Jeton (pas de licence)
Le logiciel PC n'a **pas de licence** : seulement des **jetons** `TB…` signés (ECDSA P-256), liés à l'appareil, mêmes durées que l'APK, protection contre le retour en arrière de l'horloge. **Seuls les jetons créés dans l'application Admin de l'APK fonctionnent** (l'admin de l'APK est l'admin du logiciel).
- Onglet **Jeton** : votre **code appareil `TB-XXXX-XXXX`** (Copier), une case pour coller le jeton, **Activer**.
- Boutons **WhatsApp** (`wa.me/261322064574`, message prêt avec le code appareil) et **Telegram** (`t.me/afreebotelegram`, message copié) pour demander un jeton.
- Dans l'Admin de l'APK : saisir le code `TB-…` **du PC** pour créer un jeton lié au PC.
- **Clé publique** : l'appli lit `assets/license_pubkey.txt` (fichier **absent du zip**, déjà dans votre dépôt). Sans lui : robot verrouillé.
- Sans jeton valide, aucune commande n'est envoyée aux navigateurs.

## Navigation sur PR.SOCIAL
Dans le menu latéral, **« Gagner » n'est qu'un titre** (texte, pas un bouton) : le bouton est **« Tâches »**, juste en dessous (jamais le « Travailler / TÂCHE » du haut). **Le robot ne travaille que lorsque « Tâches » est ORANGE** dans le menu : s'il ne l'est pas, il l'appuie d'abord (3 essais ; si l'orange n'est jamais détecté il continue quand même et réessaie 2 minutes plus tard). Quand il n'y a plus de tâche : bouton du bas **« Mes tâches »** (libellé premium) puis bouton **« Tâches »**, puis il fait défiler la liste en boucle. **S'il ne reconnaît pas la page, il ne s'arrête jamais** : il appuie « Tâches » du menu, puis essaie d'autres moyens (actualisation…) sans fin, jusqu'à ce que vous l'arrêtiez.
Instagram : **« S'abonner »** n'est jamais cliqué s'il existe un bouton « Suivre » simple sur la page.

## TurboAbonnés (0.4.0)
Chaque navigateur de TurboPR choisit **son site** : boutons **PR.SOCIAL / TurboAbonnés** au-dessus de la scène (ou la liste déroulante de sa case en vue « Tous »). Même robot, mêmes réglages, mêmes connexions conservées ; le site se change robot arrêté.
- Mêmes étapes : menu **Tâches** (sous le titre « Gagner ») → ligne (« S'abonner / Liker sur Instagram · Profil · N restantes · 0,0022 € ») → **Commencer** → lien Instagram (texte, icône ↗ ou « Copier ») → Suivre / cœur → **Vérifier mon abonnement / mon like** → **Tâche suivante →**.
- « Commencer » et « Vérifier » sous la ligne de flottaison : le robot **fait défiler** la fiche (bas puis haut) jusqu'à les trouver.
- Le « **Compte @…** » / « Depuis le compte @… » est **votre** compte : jamais pris pour la cible.
- **Menu sélectionné** : « Tâches » doit être l'élément sélectionné du menu (orange / dégradé orange→rouge sur PR.SOCIAL ; fond plus clair + barre violette sur TurboAbonnés ; ou classe / aria « actif »). Sinon, sur une page inconnue ou « Mes tâches », le robot appuie « Tâches » d'abord. Une ligne seulement survolée par la souris n'est pas « sélectionnée ».
- PR.SOCIAL : la fenêtre « Vos abonnements sont en cours de vérification » → bouton **Afficher d'autres tâches**, la ligne est ignorée.
- Instagram : le cœur est cherché dans la barre d'actions **et** dans la colonne de droite d'un reel (bouton « icône + compteur » compris) ; s'il n'est pas visible : fenêtre « Pas maintenant » fermée, Échap, défilement bas / haut (pas sur un reel), et le Journal liste les éléments « J'aime » vus (à m'envoyer si le cœur n'est toujours pas trouvé).
- **Jamais** « Le lien ne marche pas », jamais « Déconnexion ».
- **Non testé sur le vrai TurboAbonnés** : le faux site (`tests/mock/turbo.js`) est dessiné d'après vos captures.

## Affichage : rien ne déborde
La vue native du navigateur intégré est **coupée à la partie visible** de la scène (fenêtre et zones qui défilent) : elle ne recouvre plus jamais la console / le journal, même fenêtre réduite. Dans la colonne de gauche, seul le contenu défile ; la scène et la console restent dans la fenêtre. En vue **« Tous (2×2) »**, chaque case a son pied (dernières lignes du journal + compteurs).

## Interface
Style « argile 3D » de l'APK : pièces arrondies, dégradé aux couleurs du logo One Space (orange → rouge → rose ; violet en mode Gamer), net à toutes les tailles (CSS, sans flou ni image étirée). Apparences **Pro** / **Gamer**.
Barre de transport (Démarrer / Pause / Arrêter), afficheurs ÉTAT · AUJOURD'HUI · SESSION · ÉCART, séquenceur à 5 pas, rack de canaux, vumètre, console. Scène **Agrandir** / **Plein écran** (`F11`), `Échap` pour revenir. Fenêtre étroite : une colonne, navigation en bas.

## Réglages (mêmes que l'APK)
Limite par jour (0 = illimité) · écart mini / maxi (3 / 6 s) · pause toutes les N tâches (40, 60–120 s) · **vitesse** (Prudent · Normal · **Rapide** · Turbo · Ultra Pro) · curseur · notification · **mode test** · réseaux / types (Instagram : abonnement, J'aime ; TikTok, X, Facebook : « non géré sur PC »). Statistiques sur 7 jours par navigateur.

## Le flux
| Étape | Ce que le robot reconnaît | Ce qu'il fait |
|---|---|---|
| **TÂCHE** | lignes « Abonnement / J'aime sur Instagram — @compte · places : N », pagination, « Fin de la liste. » | choisit la 1re ligne utile ; défile, change de page, actualise (Mes tâches → Tâches) |
| **COMMENCÉ** | fiche de la tâche, « Commencer », badge « En cours » | refuse commentaires, autres réseaux, tâches avec capture ; appuie sur « Commencer » |
| **LIEN** | carte du lien `www.instagram.com/…` | ouvre le lien dans l'onglet Instagram ; « Suivre » (jamais « Suivi(e) », « Demandé » ni suggestion) ou le cœur du post |
| **VÉRIFICATION** | « Vérifier mon abonnement / J'aime », « Revérifier », « service occupé » | revient à PR.SOCIAL, Vérifier ; si occupé : Revérifier (4 essais) |
| **SUIVANTE** | « En vérification », « Tâche suivante → » | compte la tâche, passe à la suivante |

Interdits : **jamais** « Le lien ne fonctionne pas », jamais de déconnexion, jamais de « Ne plus suivre » ; « Annuler la tâche » seulement pour une tâche impossible. Cloudflare : le robot **attend** que vous validiez, sans rien injecter ni contourner.

## Construire l'installateur (GitHub Actions, depuis Termux)
```
cd ~/TurboPR-PC && git add -A && git commit -m "TurboPR PC 0.4.2" && git push
gh run watch
rm -rf ~/tmp-exe && gh run download -n prbot-pc-win -D ~/tmp-exe
```
Deux fichiers : **`TurboPR-PC-Setup-<version>.exe`** (installateur) et **`TurboPR-PC-Portable-<version>.exe`** (sans installation). SmartScreen peut afficher « éditeur inconnu » (exe non signé) : « Informations complémentaires » → « Exécuter quand même ». En local (Node 20 sur Windows) : `npm install` puis `npm start`.

## Tests
- `npm run test:unit` : réglages + jeton.
- Avec Chromium de Playwright (`npm i playwright`) : `npm test` = en plus `run.js` (cerveau), `embedded-test.js` (navigateur intégré), `cdp-run.js` (tout le flux contre de faux sites), `main-ipc-test.js` (`main.js` + `preload.js`, plusieurs navigateurs), `ui-test.js` (vraie page, 2 robots en même temps, 7 largeurs × 2 apparences).
- `tests/java/LicenseGen.java` : jetons de TEST avec le vrai `LicenseCodec` Java.

## Limites connues
- Pas testé sur le vrai Electron / Windows / PR.SOCIAL : un libellé réel différent de vos captures met le robot en attente (écrit dans le Journal).
- Cloudflare peut refuser le navigateur intégré ; Google refuse la connexion dans un navigateur intégré.
- Instagram Web peut limiter un compte (« Action bloquée » arrête le robot) ; Turbo / Ultra Pro augmentent le risque.
- Pas encore : commentaires, X / Facebook, tâches avec capture.

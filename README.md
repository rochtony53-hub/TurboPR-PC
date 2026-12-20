# TurboPR PC (version Windows)

Robot de bureau pour **PR.SOCIAL** : **abonnements et J'aime Instagram**. C'est la version PC du robot TurboPR / TurboBot Android :
même licence (jeton `TB…`), mêmes réglages, mêmes étapes (TÂCHE · COMMENCÉ · LIEN · VÉRIFICATION · SUIVANTE).

> **v0.2.0 — non testé sur un vrai Windows, dans un vrai Electron, ni sur le vrai PR.SOCIAL / Instagram** (rien de tout cela n'est joignable depuis l'environnement où il a été écrit).
> Ce qui a été testé : le « cerveau » (`core/`), la licence (jetons créés par le vrai code Java de TurboBot, clé de TEST), la partie Chrome (CDP) contre un **vrai Chromium** et de **faux** sites
> dessinés d'après vos captures, l'interface (vraie page, faux pont `window.prbot`) et `main.js` / `preload.js` (faux module `electron`). Voir « Tests ».

## Pourquoi un vrai Chrome ? (Cloudflare)
Cloudflare bloque la connexion à PR.SOCIAL dans un navigateur intégré. Le robot **pilote donc le vrai Chrome (ou Edge)** de l'ordinateur, dans un **profil à part** (`%APPDATA%\TurboPR PC\chrome-profile`) :
1. **Ouvrir Chrome** (bouton dans « Préparation ») : Chrome s'ouvre sur PR.SOCIAL + Instagram, **sans** drapeau d'automatisation.
2. Vous vous connectez **vous-même** une fois (PR.SOCIAL, Instagram) et validez Cloudflare à la main. La session reste dans ce profil.
3. **Démarrer** : le robot s'attache à ce Chrome (port local `127.0.0.1:9223`, jamais ouvert au réseau) et travaille avec de vrais évènements souris / molette, avec **curseur visible** (réglable).
Si Cloudflare réapparaît, le robot **attend** (« Cloudflare : validez la vérification de sécurité dans Chrome ») sans injecter quoi que ce soit dans la page ; vous la validez dans Chrome, il reprend tout seul (et s'arrête si le blocage dure trop longtemps).
Le mode « navigateur intégré » (webview) reste disponible dans Réglages → Navigateur, en secours.

## Licence (jeton)
Même système que l'APK : jeton `TB…` signé (ECDSA P-256), lié à l'appareil, mêmes durées, protection contre le retour en arrière de l'horloge.
- Onglet **Licence** : votre **code appareil `TB-XXXX-XXXX`** (bouton Copier), une case pour coller le jeton, **Activer**.
- Boutons **WhatsApp** (`wa.me/261322064574`, message prêt avec le code appareil) et **Telegram** (`t.me/afreebotelegram`, message copié dans le presse-papiers) pour demander un jeton.
- Même **admin** que l'APK : l'admin saisit le code `TB-…` **du PC** pour un jeton lié au PC. Un jeton émis pour un téléphone ne marche pas ici ; un jeton « public » (sans appareil, ≤ 31 jours) marche sur les deux.
- **Clé publique** : l'appli lit `assets/license_pubkey.txt`. Ce fichier **n'est pas dans le zip** (comme pour l'APK) : copiez celui de l'APK (voir « Construire »). Sans lui : « licence NON_CONFIGURÉE », robot verrouillé.
- Licence inactive : aucune commande n'est envoyée au navigateur.

## Réglages (mêmes que l'APK)
Limite par jour (0 = illimité) · écart mini / maxi entre tâches (3 / 6 s) · pause toutes les N tâches (40, 60–120 s) · **vitesse** (Prudent · Normal · **Rapide** (défaut) · Turbo · Ultra Pro) · curseur · notification · **mode test** (le robot prépare la tâche mais ne clique pas « Vérifier ») · réseaux / types (Instagram : abonnement, J'aime ; TikTok, X, Facebook affichés « non géré sur PC »).
Statistiques sur 7 jours. Bouton « Valeurs par défaut ». Apparence : **Pro** ou **Gamer**.

## Interface
Barre de transport (Démarrer / Pause / Arrêter), afficheurs ÉTAT · AUJOURD'HUI · SESSION · ÉCART, séquenceur à 5 pas, rack de canaux, vumètre d'activité, console.
**Aperçu** (PR.SOCIAL / Instagram) : bouton **Agrandir** (panneau principal), **Plein écran** (ou `F11`, ou double-clic sur l'en-tête de l'aperçu), `Échap` pour revenir.
L'aperçu suit l'onglet actif de Chrome (Chrome ne dessine que l'onglet visible) ; « Aperçu en pause » s'affiche si Chrome est réduit.
Fenêtre étroite : une seule colonne, navigation en bas.

## Le flux (mêmes dingana que l'APK)
| Étape | Ce que le robot reconnaît à l'écran | Ce qu'il fait |
|---|---|---|
| **TÂCHE** | lignes « Abonnement / J'aime sur Instagram — @compte · places : N — $récompense », pagination « 81–87 sur 87 », « Fin de la liste. » | choisit la 1re ligne utile (Instagram, abonnement ou J'aime, places > 0) ; **fait défiler la liste à la molette**, passe à la page suivante, recharge si rien |
| **COMMENCÉ** | fiche de la tâche (fenêtre modale ou panneau de droite), « Commencer · $… », badge « En cours » | lit le type, refuse les commentaires, les autres réseaux et toute tâche qui demande une capture d'écran ; appuie sur « Commencer » |
| **LIEN** | carte du lien `www.instagram.com/…` | ouvre le lien dans l'onglet Instagram ; « Suivre » (jamais « Suivi(e) », « Demandé » ni le « Suivre » d'une suggestion) ou le cœur du post |
| **VÉRIFICATION** | « Vérifier mon abonnement / J'aime », « Revérifier », « Le service de vérification est occupé » | revient à PR.SOCIAL, appuie sur Vérifier ; si « occupé » : Revérifier (4 essais, attentes croissantes) |
| **SUIVANTE** | « En vérification », « Tâche suivante → » | compte la tâche, appuie sur « Tâche suivante » |

Interdits : **jamais** « Le lien ne fonctionne pas » ; « Annuler la tâche » seulement pour abandonner une tâche impossible.
Aussi gérés : bandeau « Tâche en cours — Continuer », « Un peu trop vite » (attente), « Aucune tâche pour le moment », connexion demandée (attente), « Action bloquée » Instagram (arrêt), page Cloudflare (attente).

## Construire l'installateur (GitHub Actions, depuis Termux)
```
# 1) copier le projet dans le dépôt, puis la clé de l'APK (la même clé publique) :
mkdir -p ~/TurboPR-PC/assets && cp ~/Turbobot/app/src/main/assets/license_pubkey.txt ~/TurboPR-PC/assets/
# 2) pousser :
cd ~/TurboPR-PC && git add -A && git commit -m "TurboPR PC 0.2.0" && git push
gh run watch
rm -rf ~/tmp-exe && gh run download -n prbot-pc-win -D ~/tmp-exe
```
Le workflow produit deux fichiers : **`TurboPR-PC-Setup-<version>.exe`** (installateur : choix du dossier, raccourcis Bureau + menu Démarrer, icône One Space) et **`TurboPR-PC-Portable-<version>.exe`** (sans installation).
Windows SmartScreen peut afficher « éditeur inconnu » (l'exe n'est pas signé) : « Informations complémentaires » → « Exécuter quand même ».
En local (Node 20 sur Windows) : `npm install` puis `npm start` (ou `npm run dist`).

## Tests
- Sans navigateur : `npm run test:unit` (réglages 49 vérifications, licence 66).
- Avec Chromium de Playwright (`npm i playwright`) : `npm test` = en plus `tests/run.js` (65), `tests/electron-adapter-test.js` (8), `tests/cdp-run.js` (141 : tout le flux via CDP contre de faux sites, défilement à la molette, vitesses, licence inactive), `tests/main-ipc-test.js` (62 : `main.js` + `preload.js` avec un faux `electron`), `tests/ui-test.js` (126 : vraie page, licence, réglages, aperçu agrandi, 7 largeurs × 2 apparences).
- `tests/java/LicenseGen.java` : génère les jetons de TEST avec le vrai `LicenseCodec` Java (clé de test, jamais la vraie).

## Fichiers
`core/` : `rules.js` (règles pures) · `pagescript.js` (lecture de page) · `bot.js` (états) · `chrome-adapter.js` (souris / molette / curseur via CDP) · `cdp.js` (Chrome : lancement, attache, filtre de commandes) · `license.js` (jeton) · `prefs.js` (réglages, stats).
`renderer/` : interface. `main.js` / `preload.js` : Electron (Chrome, licence, contacts ; fenêtre isolée). `build/` : icône One Space (`.ico` 16–256, `.png`, bandeau de l'installateur).

## Limites connues
- Cloudflare peut quand même demander une vérification à Chrome : faites-la à la main une fois ; rien n'est contourné.
- Les textes de PR.SOCIAL / Instagram viennent de vos captures et de l'APK ; si un libellé change, le robot se met en attente et l'écrit dans le Journal.
- Instagram Web peut limiter le compte : « Action bloquée » arrête le robot. Les vitesses Turbo / Ultra Pro augmentent ce risque (et « Un peu trop vite » sur PR.SOCIAL).
- La vérification de licence côté client est basique (comme toute application de bureau).
- Pas encore : commentaires, X / TikTok / Facebook, tâches avec capture d'écran.

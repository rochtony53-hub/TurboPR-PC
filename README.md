# TurboPR PC (OneSpace)

Version Windows du robot **TurboPR** pour **PR.SOCIAL** : **abonnements et J'aime Instagram** uniquement (pas de commentaires, ni TikTok / X / Facebook pour l'instant).

**Nouveau en 0.2.0 — le robot pilote VOTRE navigateur** (Chrome, Edge ou Brave, profil dédié « navigateur-profil »).
Vous vous connectez vous-même à PR.SOCIAL et à Instagram (et vous validez Cloudflare vous-même, comme n'importe quel visiteur) ;
le robot ne se branche sur le navigateur qu'au moment de **▶ Démarrer**. Il ne change pas l'identité du navigateur et ne contourne aucune protection.

> **Ce qui est testé et ce qui ne l'est pas.** Testé ici : tout le « cerveau » (`core/`), le contrôleur, la licence (jetons générés par le vrai codec Java de l'APK),
> et l'interface réelle dans un **vrai Chromium** piloté par le protocole de débogage (CDP), contre un **faux** PR.SOCIAL et un **faux** Instagram dessinés d'après vos captures.
> **Pas testé** : le vrai site PR.SOCIAL, le vrai Instagram, Electron lui-même, l'installeur Windows (NSIS) et votre vrai jeton d'administrateur. Premier essai réel = surveillez, et envoyez le Journal si quelque chose ne va pas.

## Installer
1. Récupérez `TurboPR-PC-Setup-0.2.0.exe` (installeur : choix du dossier, raccourci Bureau + menu Démarrer, désinstallation propre) ou `TurboPR-PC-0.2.0-portable.exe` (rien à installer).
2. Lancez **TurboPR PC** (icône OneSpace).
3. Onglet **Licence** : voir plus bas (clé publique une seule fois + jeton).
4. Onglet **Robot** : **1 · Ouvrir le navigateur** → connectez-vous à PR.SOCIAL et à Instagram dans ce navigateur (Cloudflare : à vous de le valider) → **2 · ▶ Démarrer**.

## Licence et jetons (même système que l'APK)
- **Code appareil** `TB-XXXX-XXXX` affiché dans l'onglet Licence : envoyez-le à l'administrateur (boutons **WhatsApp** / **Telegram** : le message avec votre code est prêt).
- **Jeton** : collez-le dans la case puis **Activer**. Mêmes règles que l'APK : liés à l'appareil, signature ECDSA P-256, durées / date limite / heure limite, jeton plus long = prolonge, heure réseau (HTTPS), détection de retour en arrière de l'horloge.
- **Clé publique** (`license_pubkey.txt`) : la même que celle de l'APK. Collez-la **une seule fois** dans l'onglet Licence (ou remplacez le fichier `license_pubkey.txt` du projet avant de construire l'installeur). Sans clé, aucun jeton ne peut être vérifié.
- Le robot revérifie la licence pendant qu'il tourne : licence expirée ou horloge reculée → arrêt tout seul.

## Réglages (mêmes que l'APK)
Vitesse (Prudent / Normal / Rapide / Turbo / Ultra Pro) · limite par jour · attente min / max entre deux tâches · pause de repos toutes les N tâches (min / max) · curseur visible · toujours au-dessus · sons · thème **Gamer** (néon) ou **Studio** (orange) · navigateur préféré. Raccourcis : `1`–`5` onglets, `Espace` pause / reprise, `Ctrl+Entrée` démarrer. Bouton **Valeurs par défaut** = ceux de l'APK.

## Le flux (mêmes étapes que l'APK)
| Étape | Ce que le robot reconnaît | Ce qu'il fait |
|---|---|---|
| **TÂCHE** | lignes « Abonnement / J'aime sur Instagram — @compte · places : N — $récompense » | choisit la meilleure ligne utile (Instagram, abonnement ou J'aime, places > 0), fait défiler / change de page / recharge si besoin |
| **COMMENCÉ** | fiche de la tâche (fenêtre modale ou panneau) | lit le type, refuse commentaires, autres réseaux et tâches « capture d'écran » ; appuie sur « Commencer » |
| **LIEN** | carte du lien `www.instagram.com/…` | clique la carte (l'adresse du nouvel onglet est interceptée, jamais d'onglet parasite) ; « Suivre » (jamais « Suivi(e) », « Demandé », ni une suggestion) ou le cœur de la publication |
| **VÉRIFICATION** | « Vérifier mon abonnement / J'aime », « Revérifier », « service occupé » | revient à PR.SOCIAL, vérifie ; si occupé : Revérifier (4 essais) |
| **SUIVANTE** | « Tâche suivante → » | compte la tâche et passe à la suivante |

Interdits : **jamais** « Le lien ne fonctionne pas » ; jamais de désabonnement ; « Annuler la tâche » seulement pour une tâche impossible. « Action bloquée » Instagram → arrêt immédiat.

## Construire l'installeur (GitHub Actions, depuis Termux)
Le workflow `.github/workflows/build-win.yml` construit l'**installeur NSIS** et l'exe **portable** (artefact `prbot-pc-win`) :
```
cd ~/TurboPR-PC && git add -A && git commit -m "TurboPR PC 0.2.0" && git push && sleep 60 && gh run list -L 1
for i in 1 2 3 4 5 6 7 8; do rm -rf ~/tmp-exe; gh run download -n prbot-pc-win -D ~/tmp-exe && break; sleep 8; done
cp ~/tmp-exe/*.exe ~/storage/downloads/
```
En local (Windows, Node 20) : `npm install`, `npm start` (essai) ou `npm run dist` (installeur + portable dans `dist/`).

## Tests
`npm i` puis `npm test` (Chromium de Playwright nécessaire : `npx playwright install chromium`) :
- `tests/run.js` — le cerveau contre faux PR.SOCIAL / faux Instagram (9 scénarios, 65 vérifications).
- `tests/license-test.js` — la licence JS contre des jetons produits par le vrai codec Java de l'APK (`tests/fixtures/GenTokens.java`).
- `tests/settings-test.js` — réglages (mêmes valeurs par défaut que l'APK).
- `tests/cdp-test.js` — connexion CDP à un vrai Chromium : onglets, curseur, onglet parasite refermé, déconnexion sans fermer le navigateur.
- `tests/ui-test.js` — l'interface réelle + le contrôleur + un vrai navigateur : licence, réglages, WhatsApp / Telegram, séries de tâches, Pause / Stop, expiration en cours de route.

## Fichiers
`core/` (rules, pagescript, bot, cursor, adapter-cdp, browser, license, settings, app-core) · `renderer/` (interface) · `main.js` / `preload.js` (Electron, fenêtre isolée) · `build/` (icônes, images de l'installeur) · `license_pubkey.txt` (clé publique fournie par l'administrateur).

## Limites connues
- Les textes de PR.SOCIAL viennent de vos captures et de l'APK ; si le site change un libellé, le robot attend et l'écrit dans le Journal.
- Instagram Web peut demander des vérifications ou limiter le compte : le robot s'arrête sur « Action bloquée ».
- Fermez les autres fenêtres du navigateur « TurboPR » avant « Ouvrir le navigateur » si le port de débogage ne répond pas.

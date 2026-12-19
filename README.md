# PR Bot PC (version Windows)

Robot de bureau pour **PR.SOCIAL** (version PC du robot TurboBot Android). Pour l'instant : **abonnements et J'aime Instagram** uniquement.
C'est une application **Electron** avec deux `<webview>` (PR.SOCIAL et Instagram) : le robot lit les pages, clique avec de **vrais évènements de souris**, fait défiler les zones qui défilent, et suit le même flux que l'APK.

> **v0.1.0 — non testé sur le vrai site ni dans un vrai Electron** (aucun des deux n'est joignable depuis l'environnement où il a été écrit).
> Ce qui a été testé : le « cerveau » (`core/`) et l'adapter (`renderer/adapter-electron.js`, sur de faux webviews) contre un **faux** PR.SOCIAL + un **faux** Instagram
> dessinés d'après vos captures d'écran (Edge, pr.social/tasks), en fenêtre **étroite** (fiche en fenêtre modale) et **large** (3 colonnes).
> Pas de système de licence dans cette version.

## Le flux (mêmes dingana que l'APK)
| Étape | Ce que le robot reconnaît à l'écran | Ce qu'il fait |
|---|---|---|
| **TÂCHE** | lignes « Abonnement / J'aime sur Instagram — @compte · places : N — $récompense », pagination « 81–87 sur 87 », « Fin de la liste. » | choisit la 1re ligne utile (Instagram, abonnement ou J'aime, places > 0) ; fait défiler la liste, passe à la page suivante, recharge si rien |
| **COMMENCÉ** | fiche de la tâche (fenêtre modale ou panneau de droite), bouton « Commencer · $… », puis badge « En cours » | lit le type (cartes « Ouvrez le profil et suivez-le » / « …aimez-la »), refuse les commentaires, les autres réseaux et toute tâche qui demande une capture d'écran ; appuie sur « Commencer » |
| **LIEN** | carte du lien `www.instagram.com/…` (texte coupé par « … ») | clique la carte : l'adresse de la nouvelle fenêtre est interceptée (jamais d'onglet parasite), chargée dans l'onglet Instagram ; « Suivre » (jamais « Suivi(e) », « Demandé », ni le « Suivre » d'une suggestion ou de l'en-tête d'une publication) ou le cœur du post (barre d'actions, pas celui d'un commentaire) |
| **VÉRIFICATION** | « Vérifier mon abonnement / J'aime », « Revérifier », « Le service de vérification est occupé » | revient à PR.SOCIAL, appuie sur Vérifier ; si « occupé » : Revérifier (4 essais, attentes croissantes) |
| **SUIVANTE** | « En vérification », « Tâche suivante → » | compte la tâche, appuie sur « Tâche suivante » |

Interdits : **jamais** « Le lien ne fonctionne pas » ; « Annuler la tâche » seulement pour abandonner une tâche impossible (profil indisponible, Suivre/J'aime sans effet après 2 essais, lien introuvable).
Aussi gérés : bandeau « Tâche en cours — Continuer », « Un peu trop vite » (attente), « Aucune tâche pour le moment », connexion PR.SOCIAL / Instagram demandée (le robot se met en attente, vous vous connectez dans l'onglet), « Action bloquée » Instagram (arrêt).

## Utilisation
1. Lancez `PRBot-PC-x.y.z.exe` (portable, rien à installer).
2. Onglet **Instagram** : connectez-vous une fois (la session est gardée). Onglet **PR.SOCIAL** : connectez-vous.
3. Cochez Abonnement et/ou J'aime, choisissez la vitesse (Rapide / Normal / Sûr), « Max » (0 = illimité), puis **Démarrer**.
4. La barre du haut montre l'étape (TÂCHE · COMMENCÉ · LIEN · VÉRIFICATION · SUIVANTE), le message du robot et les compteurs ✔ faites / ✖ annulées / ⤼ ignorées. **Journal** → **Copier** pour m'envoyer ce qui s'est passé.
5. Fenêtre rétrécie : la barre se compacte, et PR.SOCIAL passe lui-même en colonne unique (fiche en fenêtre modale) ; le robot lit les deux mises en page.

## Construire l'exe (GitHub Actions, depuis Termux)
```
git init -b main && git add -A && git commit -m "PR Bot PC 0.1.0"
gh repo create PRBot-PC --private --source . --push
gh run watch
rm -rf ~/tmp-exe && gh run download -n prbot-pc-win -D ~/tmp-exe
cp ~/tmp-exe/*.exe ~/storage/downloads/
```
Ensuite transférez le `.exe` sur le PC. En local (avec Node 20 sur Windows) : `npm install` puis `npm start` (ou `npm run dist`).

## Tests
`npm i playwright` (une fois ; le navigateur Chromium de Playwright est nécessaire) puis `npm test` :
- `tests/run.js` : 9 scénarios × faux PR.SOCIAL / faux Instagram (étroit 900×600, large 1366×768, occupé→Revérifier, pagination, profil indisponible→annulation, tâche déjà en cours, sans `role=dialog`, connexion Instagram, Suivre sans effet) : 65 vérifications.
- `tests/electron-adapter-test.js` : l'adapter Electron sur de faux `<webview>` : 8 vérifications.

## Fichiers
`core/rules.js` (règles pures, portées de `Rules.java`) · `core/pagescript.js` (lecture de page : textes, boutons, icônes, zones défilables, voile/modale) · `core/bot.js` (états) · `renderer/` (barre, onglets, adapter) · `main.js` / `preload.js` (Electron : webviews isolés, nouvelles fenêtres refusées et transmises au robot).

## Limites connues
- Les textes de PR.SOCIAL viennent de vos captures et de l'APK ; si le site change un libellé, le robot n'agira pas (il se met en attente et l'écrit dans le Journal).
- Instagram Web peut demander des vérifications ou limiter le compte : le robot s'arrête sur « Action bloquée ».
- Pas encore : commentaires, X / TikTok / Facebook, tâches avec capture d'écran, licence.

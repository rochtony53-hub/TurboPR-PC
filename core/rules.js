/* PR Bot PC : regles pures (portees de Rules.java de TurboBot 1.10.37, PR.SOCIAL + Instagram).
 * Aucune dependance : fonctionne dans Node (tests) et dans le navigateur (renderer). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PRRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Normalisation identique a Rules.norm : minuscules, apostrophes droites, espaces simples. */
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\u00a0\u202f\u2009\u200b]/g, ' ')
      .replace(/[\u2018\u2019\u02bc\u2032]/g, "'")
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // ---- Fenetre de tache PR.SOCIAL ----
  function isStart(t) {
    if (t.length > 30) return false;
    if (t.startsWith('commencer')) return true;
    return (t.startsWith('début') && !t.startsWith('débuté') && t.includes('·')) ||
      (t.startsWith('debut') && !t.startsWith('debute') && t.includes('·')) ||
      t.startsWith('start ·') || t === 'start' || t === 'start task';
  }
  function isRecheck(t) { return t === 'revérifier' || t === 'reverifier' || t === 're-vérifier' || t === 'vérifier à nouveau' || t === 'verifier a nouveau'; }
  function isVerify(t) {
    return ((t.startsWith('vérifier mon') || t.startsWith('verifier mon') || t.startsWith('consultez mon') ||
      t.startsWith('vérifiez mon') || t.startsWith('check my')) && t.length <= 40) ||
      t === 'revérifier' || t === 'reverifier' || t === 're-vérifier' ||
      isVerifyCountdown(t);
  }
  /** Bouton « Vérifier » encore grisé avec son compte à rebours : « Vérifier dans 8 s », « Vérifier (8 s) », « Vérifier · 8s »… */
  function isVerifyCountdown(t) {
    return /^v[ée]rifi(er|ez)\b/.test(t) && t.length <= 40 && (t.includes(' dans ') || /\d+\s*(s|sec|secondes?)(\b|\))/.test(t));
  }
  function isWaitBtn(t) { return t.includes(' dans '); }
  function isNext(t) {
    if (t.startsWith('tâche suivante') || t.startsWith('tache suivante')) return true;
    return (t.startsWith('prochaine tâche') || t.startsWith('prochaine tache')) && !t.includes(' dans ') && !isWaitBtn(t) && t.length <= 24;
  }
  function isContinue(t) { return t === 'continuer' || t === 'continuer \u2192'; }
  function isPrRunningBanner(t) { return t.startsWith('tâche en cours') || t.startsWith('tache en cours'); }
  /** « Le lien ne fonctionne pas » : INTERDIT, jamais touche. */
  function isBrokenLink(t) { return t.startsWith('le lien ne marche pas') || t.startsWith('le lien ne fonctionne pas'); }
  function isCancelTask(t) {
    if (t.endsWith('?') || t.length > 40) return false;
    return t.startsWith('annuler la tâche') || t.startsWith('annuler la tache') || t.startsWith('annuler cette tâche') || t.startsWith('annuler cette tache') ||
      t === 'annuler tâche' || t === 'annuler tache' || t.startsWith('cancel task') || t.startsWith('cancel the task') || t.startsWith('cancel this task');
  }
  function isConfirmCancel(t) { return t.startsWith("oui, l'annuler") || (t.startsWith('oui') && t.includes('annul') && t.length <= 40); }
  function isKeep(t) { return t.startsWith('garder la tâche') || t.startsWith('garder la tache'); }
  function isTooFast(t) { return t.startsWith('un peu trop vite'); }
  function isVerifyBusy(t) { return t.includes('service de vérification est occupé') || t.includes('service de verification est occupe') || t.includes('réessayer dans un instant'); }
  function isNoTasks(t) {
    return t.startsWith('aucune tâche pour le moment') || t.startsWith('aucune tache pour le moment') || t.startsWith('repasse vers') || t.startsWith('aucune tâche disponible');
  }
  function isHaveTaken(t) { return t.startsWith('vous avez déjà pris cette tâche') || t.startsWith('vous avez deja pris cette tache'); }
  function isOpenMyTasks(t) { return t.startsWith('ouvrir') && (t.includes('mes tâches') || t.includes('mes taches')); }
  function isOtherRunning(t) { return t.startsWith('vous avez une autre tâche en cours') || t.startsWith('vous avez une autre tache en cours'); }
  function isOpenOther(t) { return t.startsWith("ouvrir l'autre tâche") || t.startsWith("ouvrir l'autre tache"); }
  function isNoCaptureNeeded(t) { return t.includes('aucune capture') && t.includes('cessaire'); }
  function isProofAdd(t) { return t.includes('ajouter une capture') || t.includes('ajoutez une capture'); }
  function isPageInfo(t) { return /^\d+\s*[\u2013\u2014-]\s*\d+\s+sur\s+\d+.*/.test(t); }
  /** Badge « En cours » (PR.SOCIAL) ou « En cours · 13:49 » / « Commencée 14:46 » (TurboAbonnes). */
  function isStartedBadge(t) { return t === 'en cours' || t === 'in progress' || /^en cours\s*[\u00b7\u2022|-]\s*\d{1,2}:\d{2}/.test(t) || /^commenc[ée]e(\s|$)/.test(t) && t.length <= 24; }
  /** « Compte » / « Depuis le compte » : le @pseudo qui suit est le compte de l'UTILISATEUR (pas la cible de la tache). */
  function isOwnAccountLabel(t) { return t.length <= 30 && /^(depuis le |from the |from )?(compte|account)(\s|:|$)/.test(t); }
  /** Bouton « Afficher d'autres tâches » (fenetre PR.SOCIAL « vos abonnements sont en cours de vérification »). */
  function isShowOther(t) { return t.length <= 40 && (t.startsWith("afficher d'autres tâches") || t.startsWith("afficher d'autres taches") || t.startsWith("voir d'autres tâches") || t.startsWith("voir d'autres taches")); }
  function isEndOfList(t) { return t.startsWith('fin de la liste'); }
  function isHistoryMarker(t) {
    return t === 'approuvées' || t === 'refusées' || t.startsWith('gagné :') || t.startsWith('gagné:') || t === '7 derniers jours' ||
      t === '30 derniers jours' || t === 'payée' || t === 'rejetée' || t === 'toutes les tâches' || t === 'depuis le début' ||
      // page « Mes tâches » de PR.SOCIAL (filtres « Statut » : Toutes / En cours / En vérification / Rejetée / Payée ; fenêtre d'une tâche payée)
      t === 'statut' || t === 'filtres' || t === 'en vérification' || t === 'en verification' || t.startsWith('réseau · gagné') || t.startsWith('reseau · gagne') ||
      t === 'trouver des tâches similaires' || t === 'confirmation automatique';
  }
  function isTasksTab(t) { return /^t[aâ]ches(\s+\d+\+?)?$/.test(t); }
  /** « Gagner » = simple TITRE de section du menu lateral (pas un bouton) : le bouton est « Tâches » juste en dessous. Le robot n'utilise JAMAIS l'entree du haut « Travailler / TÂCHE ». */
  function isGagnerNav(t) { return t.length <= 16 && /^gagner(\s|$)/.test(t); }
  /** « Mes tâches » du menu (en bas, sous la mention « premium ») : ouvre l'historique ; sert a actualiser la liste. Pas « Ouvrir « Mes tâches » » (fenetre de tache). */
  function isMesTachesNav(t) { return t.length <= 40 && (t.indexOf('mes tâches') >= 0 || t.indexOf('mes taches') >= 0) && !t.startsWith('ouvrir') && !isWorkTop(t); }
  /** Entree du haut « Travailler » / « TÂCHE » : JAMAIS touchee. */
  function isWorkTop(t) { return /^travailler(\s|$)/.test(t); }
  /** Page « Mes tâches » (historique) : au moins deux reperes de l'historique a l'ecran. */
  function historyScore(texts) {
    var seen = Object.create(null), n = 0;
    for (var i = 0; i < texts.length; i++) { var t = texts[i]; if (isHistoryMarker(t) && !seen[t]) { seen[t] = 1; n++; } }
    return n;
  }
  function isLinkText(t) { return t.length <= 80 && (t.includes('instagram.com/') || t.includes('tiktok.com/')); }

  /** 1 = abonnement, 2 = like, 3 = commentaire, 0 = inconnu (texte d'une carte de la fenetre). */
  function kindOf(t) {
    if (t.includes('abonne-toi') || t.includes('confirme ton abonnement') || t.includes('mon abonnement') || t.includes('confirmez votre abonnement') ||
      t.includes('suivez-le') || t.includes('abonnez-vous')) return 1;
    if (t.includes('like-la') || t.includes('confirme ton like') || t.includes('mon like') || t.includes('aimez-la') ||
      t.includes("confirmez votre j'aime") || t.includes("mon j'aime")) return 2;
    if (t.includes('ton propre commentaire') || t.includes('copiez le commentaire') || t.includes('collez le commentaire')) return 3;
    return 0;
  }

  // ---- Liste ----
  /** Decoupe « Abonnement sur Instagram [@handle] » : {kind, net, rest} ou null. */
  var TITLE_RE = /^(abonnement|j'aime|commentaire|partage|vues?|visite|suivez|abonnez|aimez|like|follow|subscription|subscribe|comment|s'abonner|liker|suivre|commenter|aimer|partager|retweeter|retweet|repost|republier|reposter|regarder|visionner|watch)(?:\s+[a-z\u00e0-\u00ff']+){0,2}?\s+(?:sur|on)\s+(tik tok|[a-z0-9+_-]+(?:\.[a-z0-9+_-]+)*)(.*)$/;
  var KNOWN_NETS = ['instagram', 'tiktok', 'youtube', 'facebook', 'twitter', 'telegram', 'snapchat', 'linkedin', 'pinterest', 'twitch', 'spotify', 'threads', 'whatsapp', 'discord', 'reddit'];
  /** Reseau d'un titre TRONQUE par la mise en page (« S'abonner sur Inst… ») : on le complete avec le reseau connu qui commence par ces lettres. */
  function completeNet(n) {
    if (n.length < 3) return n;
    var c = KNOWN_NETS.filter(function (k) { return k.indexOf(n) === 0; });
    return c.length === 1 ? c[0] : n;
  }
  function splitTitle(t) {
    t = String(t || '').replace(/\.{3}/g, '\u2026');
    var m = TITLE_RE.exec(t);
    if (!m) return null;
    var net = m[2].replace(' ', '').replace(/\.(com|fr|net|org|tv|me)$/, ''), rest = m[3].trim();
    if (/^\u2026/.test(rest)) { net = completeNet(net); rest = rest.replace(/^\u2026\s*/, ''); }   // titre coupe : « inst… »
    return { word: m[1], net: net, rest: rest };
  }
  /** Titre d'une ligne / d'une fenetre (« Abonnement sur Instagram », eventuellement suivi de « @handle ») ; PAS une ligne composite (places, prix). */
  function isTaskTitle(t) {
    if (t.length > 110) return false;
    var m = splitTitle(t);
    if (!m) return false;
    if (t.length <= 60 && (m.rest === '' || /^@[a-z0-9_.]+$/.test(m.rest))) return true;
    return isRowTail(m.rest);                                // ligne TurboAbonnes entiere (cliquable) : « S'abonner sur Instagram Profil · 514 restantes 0,0022 € »
  }
  /** Fin d'une ligne composite : « Profil · 514 restantes 0,0022 € » (places restantes et / ou prix). */
  function isRowTail(rest) {
    rest = String(rest || '').trim();
    if (!rest || rest.length > 70) return false;
    return /^(@[a-z0-9_.]+\s+)?((profil|publication|post|reel|vid[ée]o|compte)\b[^|]*)?(\d+[\s\u00a0\u202f]*restantes?|\d+[\s\u00a0\u202f]*(left|remaining)|places\s*:\s*\d+)?[^|]*?(\d+(?:[.,]\d+)?\s*[$€])?$/.test(rest) &&
      (isPrPlaces(rest) || /\d(?:[.,]\d+)?\s*[$€]/.test(rest));
  }
  function titleNet(t) { var m = splitTitle(t); return m ? m.net : ''; }
  function titleKind(t) {
    if (t.startsWith('abonnement') || t.startsWith('suivez') || t.startsWith('abonnez') || t.startsWith('follow') || t.startsWith('subscription') || t.startsWith("s'abonner") || t.startsWith('suivre')) return 1;
    if (t.startsWith("j'aime") || t.startsWith('aimez') || t.startsWith('like') || t.startsWith('liker') || t.startsWith('aimer')) return 2;
    if (t.startsWith('commentaire') || t.startsWith('comment')) return 3;
    return 0;
  }
  function isPrPlaces(t) {
    return /places\s*:\s*\d/.test(t) || /\d[\s\u00a0\u202f]*restants?(?!e)/.test(t) || /\d[\s\u00a0\u202f]*(left|remaining)/.test(t);
  }
  function prHandleOf(t) {
    if (!t || t.length < 2 || t[0] !== '@') return '';
    let i = 1;
    while (i < t.length && i <= 30 && /[a-z0-9_.]/.test(t[i])) i++;
    let h = t.substring(1, i);
    while (h.endsWith('.')) h = h.substring(0, h.length - 1);
    return h;
  }
  function rewardOf(t) {
    const m = /^\+?\s*[$€]\s*(\d+(?:[.,]\d+)?)$/.exec(t) || /^\+?(\d+(?:[.,]\d+)?)\s*[$€]$/.exec(t);
    return m ? parseFloat(m[1].replace(',', '.')) : -1;
  }
  function isPrListHead(t) {
    return t.includes('tâches \u00b7') || t.includes('taches \u00b7') || t === 'tri' || t === 'type' || t === 'les mieux payées' || t.startsWith('tri ') || t.startsWith('type ');
  }
  /** Reperes de la PAGE « Tâches » de TurboAbonnés (en-tete : « 0 / 350 aujourd'hui », « ouvertes », « Tous les réseaux · 8 tâches », « Comment fonctionne cette page »…) : meme sans aucune ligne visible (liste sous le pli), la page est reconnue. */
  function turboListMark(t) {
    if (!t || t.length > 90) return '';
    if (/^tous les r[ée]seaux\b/.test(t) || /\br[ée]seaux\s*[\u00b7\u2022|-]\s*\d+\s+t[aâ]ches?\b/.test(t)) return 'tous';
    if (/^\d+\s+t[aâ]ches?$/.test(t)) return 'tous';
    if (t === 'ouvertes' || /^\d+\s+ouvertes?$/.test(t)) return 'ouv';
    if (t === "aujourd'hui" || /^\d+\s*\/\s*\d+\s+aujourd'hui$/.test(t)) return 'auj';
    if (t === 'en v\u00e9rification' || t === 'en verification') return 'ver';
    if (t.startsWith('comment fonctionne cette page') || t.startsWith('choisis une t\u00e2che dans la liste') || t.startsWith('choisissez une t\u00e2che dans la liste')) return 'aide';
    if (/^(tout|tous)\s+\d+$/.test(t) || /^(tiktok|instagram|youtube|facebook)(\s+\d+|\s*\u00b7\s*lien)$/.test(t)) return 'chip';
    return '';
  }
  function isPrMarker(t) {
    return isTaskTitle(t) || isNext(t) || isVerify(t) || isStart(t) || isPrRunningBanner(t) || isPrListHead(t) ||
      t === 'portefeuille' || t === 'mes tâches' || t === 'récompense' || t === 'places restantes' || t.startsWith('nous vérifions nous-mêmes') ||
      t.startsWith('en vérification') || t.startsWith('ouvrez le profil') || t.startsWith('confirmez votre') || isBrokenLink(t) || isCancelTask(t);
  }

  // ---- Instagram (web) ----
  function isFollowBtn(t) {
    return t === 'suivre' || t === 'follow' || t === 'suivre en retour' || t === 'follow back' || t === "s'abonner" ||
      t === 'seguir' || t === 'seguir también' || t === 'seguir de volta' || t === 'segui' || t === 'folgen' || t === 'zurückfolgen';
  }
  /** Fenetre Instagram a refuser sans risque (notifications, enregistrement des identifiants...). */
  function isIgDismiss(t) { return t === 'pas maintenant' || t === 'not now' || t === 'plus tard'; }
  /** Feuille « Connaissez-vous X ? » (Instagram) : « Suivre quand même » CONFIRME l'abonnement, « Annuler » l'abandonne (jamais pris). */
  function isFollowAnyway(t) { return t === 'suivre quand même' || t === 'suivre quand meme' || t === 'follow anyway' || t === 's’abonner quand même' || t === "s'abonner quand même" || t === 'seguir de todos modos' || t === 'seguir mesmo assim'; }
  function isKnowSheet(t) { return t.startsWith('connaissez-vous ') || t.startsWith('do you know '); }
  /** Profil non consultable (age minimum, profil restreint...) : tache impossible, on la laisse (jamais « Le lien ne marche pas »). */
  function isRestricted(t) {
    return t.includes('profil restreint') || t.includes('restricted profile') ||
      /vous devez avoir au moins \d+ ans/.test(t) || /you must be at least \d+ years/.test(t) || /(au moins|at least) \d+ ans? pour voir/.test(t);
  }
  function isSubscribeWord(t) { return t === "s'abonner"; }
  function isFollowedText(t) {
    return t === 'suivi(e)' || t === 'suivi' || t === 'abonné(e)' || t === 'abonné' || t === 'following' || t === 'demande envoyée' || t === 'demandé' ||
      t === 'demandé(e)' || t === 'requested' || t === 'siguiendo' || t === 'seguindo' || t === 'gefolgt' || t === 'abonniert' || t === 'angefragt';
  }
  function isLikeBtn(t) {
    if (!t || t.length > 22) return false;
    if (t.includes("n'aime plus") || t.includes('unlike') || t.includes('aimé') || t.includes('déjà') || t.includes('already') || t === 'liked') return false;
    return t === "j'aime" || t === 'like' || t === 'aimer' || t === 'me gusta' || t === 'curtir' || t === 'gefällt mir' || t === 'mi piace' || t.startsWith("j'aime ") || t.startsWith('like ');
  }
  function isLikedIg(t) {
    return t.includes("n'aime plus") || t.includes('unlike') || t.includes("j'aime déjà") || t.includes('déjà aimé') || t.includes('already liked') || t === 'aimé' || t === 'liked';
  }
  function isLoginMarker(t) {
    return t.startsWith('connectez-vous') || t === 'se connecter' || t === 'log in' || t === 'mot de passe' || t === 'password' ||
      t.startsWith('connexion avec facebook') || t.startsWith('log in with facebook') || t.startsWith("numéro de mobile, nom d'utilisateur");
  }
  function isActionBlocked(t) {
    return t.includes('action bloquée') || t.includes('action blocked') || t.includes('réessayer plus tard') || t.includes('try again later') ||
      t.includes('nous limitons certaines activit') || t.includes('we restrict certain activity') || t.includes('temporarily blocked') || t.includes('bloqué temporairement');
  }
  function isUnavailable(t) {
    return t.includes("cette page n'est pas disponible") || t.includes("page isn't available") || t.includes('utilisateur introuvable') ||
      t.includes('user not found') || t.includes('le lien sur lequel vous avez cliqué') || t.includes('compte introuvable') || t.includes("couldn't find this account");
  }
  /** Page / fenetre d'ABONNEMENT PAYANT d'Instagram (ouverte par erreur) : jamais prise. */
  function isIgSubPage(t) {
    return t.startsWith('abonnement à ') || t.startsWith('abonnement a ') || t.includes('essai gratuit pendant') || t === 'contenu exclusif' ||
      t.startsWith("avantages d'abonn") || t.startsWith('subscribe to ') || t.includes('free trial for') || t === 'exclusive content' || t.startsWith('subscriber benefits');
  }


  /** Page de verification / de blocage Cloudflare. Retourne '' (non), 'challenge' (verification : a valider a la main) ou 'blocked' (acces refuse). */
  function cloudflareKind(title, url, text) {
    var t = norm(title), u = String(url || '').toLowerCase(), x = norm(text);
    if (/__cf_chl|\/cdn-cgi\/challenge-platform|cf-turnstile|__cf_chl_rt_tk/.test(u)) return 'challenge';
    if (/^(just a moment|un instant|un moment|attention required|vérification de sécurité|verification de securite|checking your browser|security check|please wait|veuillez patienter|performing security verification|vérification en cours)/.test(t)) {
      return /attention required|blocked|bloqué/.test(t) ? 'blocked' : 'challenge';
    }
    if (/(sorry, you have been blocked|you are being rate limited|access denied|error 1020|error 1015|error 1010|erreur 1020|erreur 1015|vous avez été bloqué|accès refusé)/.test(x) && /cloudflare|ray id/.test(x)) return 'blocked';
    if (/(verify you are human|vérifiez que vous êtes un humain|verifying you are human|checking if the site connection is secure|vérification de la sécurité de votre connexion)/.test(x) && x.length < 400) return 'challenge';
    return '';
  }

  /** La page Instagram affichee est-elle bien la cible du lien (profil ou publication) ? Tolere les redirections (/ final, ?hl=, /pseudo/p/ID). */
  function igSameTarget(expected, current) {
    function parse(u) {
      var m = /^https?:\/\/[^\/]+(\/[^?#]*)?/i.exec(String(u || ''));
      var path = ((m && m[1]) || '/').toLowerCase().replace(/\/+$/, '') || '/';
      var seg = path.split('/').filter(Boolean), id = '';
      for (var i = 0; i < seg.length - 1; i++) if (seg[i] === 'p' || seg[i] === 'reel' || seg[i] === 'reels' || seg[i] === 'tv') { id = seg[i + 1]; break; }
      return { path: path, seg: seg, id: id };
    }
    var e = parse(expected), c = parse(current);
    if (e.id) return e.id === c.id;
    if (!e.seg.length) return true;                       // pas de cible precise : on ne contraint rien
    return e.seg[0] === c.seg[0];
  }

  // ---- TikTok (v0.5.2) : abonnement (Suivre) et J'aime, lus comme sur Instagram ----
  /** Reseau d'une adresse : 'instagram', 'tiktok' ou ''. */
  function netOfUrl(u) {
    var m = /^(?:https?:\/\/)?([^\/?#:]+)/i.exec(String(u || '').trim());
    var h = m ? m[1].toLowerCase() : '';
    if (h === 'instagram.com' || /\.instagram\.com$/.test(h)) return 'instagram';
    if (h === 'tiktok.com' || /\.tiktok\.com$/.test(h)) return 'tiktok';
    return '';
  }
  /** Bouton « Suivre » de TikTok (jamais « Suivis » = onglet du menu, ni « Abonnements »). */
  function isTtFollow(t) { return t === 'suivre' || t === 'follow' || t === "s'abonner" || t === 'subscribe'; }
  /** Deja suivi : « Abonné(e) », « Amis », « Following », « Friends », « Demandé » (compte prive). */
  function isTtFollowed(t) { return /^(abonn[ée]e?|abonn[ée]\(e\)|following|friends|amis|ami\(e\)|suivis?(\(e\))?|requested|demand[ée]e?|demande envoy[ée]e)(\s*[✓✔\u2713\u2714])?$/.test(t) || t === 'abonné(e)'; }
  /** Bouton « Message » de l'en-tête du profil (sert de repère : le bouton Suivre/Suivis est sur la même ligne, juste à sa gauche). */
  function isTtMessageBtn(t) { return t === 'message' || t === 'envoyer un message' || t === 'send message'; }
  /** Coeur de la VIDEO (pas celui d'un commentaire, pas « J'aime » du compteur du profil). */
  function isTtLike(t) {
    if (!t || t.length > 70) return false;
    if (/commentaire|comment|partag|share|enregistr|favori|save|bookmark|annuler|unlike|retirer|supprim/.test(t)) return false;
    return /^(aimer|j'aime|like)(\s+(la|cette|this|the)?\s*(vid[ée]o|publication|post|photo|video))/.test(t) || /^(aimer|j'aime|like)$/.test(t) || /^(aimer|like) (la |cette )?vid[ée]o\b/.test(t);
  }
  function isTtLiked(t) { return /(annuler|retirer|supprimer).{0,12}(j'aime|like)|unlike|vid[ée]o aim[ée]e|liked|n'aime plus/.test(t); }
  function isTtLoginModal(t) {
    return t.startsWith('connectez-vous à tiktok') || t.startsWith('connectez-vous a tiktok') || t.startsWith('se connecter à tiktok') || t.startsWith('log in to tiktok') ||
      t.startsWith('inscrivez-vous sur tiktok') || t.startsWith('sign up for tiktok') || t.startsWith('connexion à tiktok') || t.startsWith('continuer avec ') || t.startsWith('continue with ') ||
      t.startsWith('utiliser le téléphone') || t.startsWith("utiliser le numéro") || t.startsWith('use phone / email') || t.startsWith('use phone or email');
  }
  /** Bouton « Se connecter » du menu (visible seulement quand on n'est PAS connecte). */
  function isTtLoginBtn(t) { return t === 'se connecter' || t === 'log in' || t === 'connexion'; }
  function isTtCaptcha(t) {
    return /faites glisser|drag the slider|slide to complete|v[ée]rifiez pour continuer|verify to continue|r[ée]solvez le puzzle|solve the puzzle|s[ée]lectionnez 2 objets|select 2 objects|cliquez sur les 2|vérification de sécurité/.test(t) && t.length <= 160;
  }
  function isTtUnavailable(t) {
    return t.includes('impossible de trouver ce compte') || t.includes("couldn't find this account") || t.includes("cette vidéo n'est pas disponible") || t.includes('video currently unavailable') ||
      t.includes('vidéo actuellement indisponible') || t.includes('video unavailable') || t.includes('vidéo indisponible') || t.includes('cette vidéo a été supprimée') || t.includes('video removed') ||
      t.includes("this video isn't available") || t.includes('compte suspendu') || t.includes('this account was banned') || t.includes('ce compte a été banni') || t.includes('cette page est introuvable') || t.includes("couldn't find this page");
  }
  function isTtCookieDecline(t) { return t === 'refuser tout' || t === 'tout refuser' || t === 'decline all' || t === 'decline optional cookies' || t === 'refuser les cookies facultatifs' || t === 'refuser les cookies non essentiels'; }
  function isTtDismiss(t) { return t === 'pas maintenant' || t === 'not now' || t === 'plus tard' || t === 'maybe later' || t === 'non merci' || t === 'no thanks' || t === 'ignorer' || t === 'skip'; }
  /** La page TikTok affichee est-elle bien la cible du lien (/@pseudo ou /@pseudo/video/ID) ? Lien court (vm.tiktok.com…) : on accepte la page d'arrivee. */
  function ttSameTarget(expected, current) {
    function parse(u) {
      var m = /^https?:\/\/([^\/?#]+)(\/[^?#]*)?/i.exec(String(u || ''));
      var host = m ? m[1].toLowerCase() : '', path = (m && m[2]) || '/';
      try { path = decodeURIComponent(path); } catch (e) { /* ignore */ }
      path = path.toLowerCase();
      var user = (/\/@([^\/]+)/.exec(path) || [])[1] || '', id = (/\/(?:video|photo)\/(\d+)/.exec(path) || [])[1] || '';
      return { host: host, user: user, id: id, short: /^(vm|vt|t|m)\.tiktok\.com$/.test(host) || /^\/t\//.test(path) };
    }
    var e = parse(expected), c = parse(current);
    if (e.short || (!e.user && !e.id)) return true;
    if (e.id) return e.id === c.id;
    return e.user === c.user;
  }

  // ---- limite de taches PAR HEURE (fenetre glissante de 60 min) ----
  var HOUR_MS = 3600000;
  function hourCount(stamps, now) {
    var n = 0, a = stamps || [];
    for (var i = 0; i < a.length; i++) if (a[i] > now - HOUR_MS && a[i] <= now + 60000) n++;
    return n;
  }
  /** 0 = pas d'attente ; sinon ms avant qu'une place se libere dans la fenetre de 60 min (cap <= 0 : illimite). */
  function hourWaitMs(stamps, cap, now) {
    if (!(cap > 0) || !stamps) return 0;
    var v = [];
    for (var i = 0; i < stamps.length; i++) if (stamps[i] > now - HOUR_MS && stamps[i] <= now + 60000) v.push(stamps[i]);
    if (v.length < cap) return 0;
    v.sort(function (x, y) { return x - y; });
    return Math.max(1, v[v.length - cap] + HOUR_MS - now);
  }
  function clockText(ms) {
    var sec = Math.ceil(ms / 1000);
    return sec >= 60 ? Math.floor(sec / 60) + ' min ' + (sec % 60 < 10 ? '0' : '') + (sec % 60) + ' s' : sec + ' s';
  }

  return {
    netOfUrl, isTtFollow, isTtFollowed, isTtMessageBtn, isTtLike, isTtLiked, isTtLoginModal, isTtLoginBtn, isTtCaptcha, isTtUnavailable, isTtCookieDecline, isTtDismiss, ttSameTarget,
    HOUR_MS, hourCount, hourWaitMs, clockText, igSameTarget, cloudflareKind, norm, isStart, isRecheck, isVerify, isNext, isContinue, isPrRunningBanner, isBrokenLink, isCancelTask, isConfirmCancel, isKeep, isTooFast,
    isVerifyBusy, isNoTasks, isHaveTaken, isOpenMyTasks, isOtherRunning, isOpenOther, isNoCaptureNeeded, isProofAdd, isPageInfo, isEndOfList, isStartedBadge,
    isHistoryMarker, isTasksTab, isGagnerNav, isMesTachesNav, isWorkTop, historyScore, isLinkText, kindOf, isTaskTitle, titleNet, titleKind, isPrPlaces, prHandleOf, rewardOf, isPrListHead, isPrMarker, turboListMark,
    isIgDismiss, isFollowAnyway, isKnowSheet, isRestricted, isOwnAccountLabel, isShowOther, isRowTail, isFollowBtn, isSubscribeWord, isFollowedText, isLikeBtn, isLikedIg, isLoginMarker, isActionBlocked, isUnavailable, isIgSubPage
  };
});

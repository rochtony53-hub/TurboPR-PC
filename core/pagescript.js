/* PR Bot PC : script injecte dans CHAQUE page (PR.SOCIAL et Instagram).
 * Il « lit » la page : tous les textes, boutons, icones (aria-label), leur position, s'ils sont reellement
 * visibles ET non recouverts (fenetre modale / voile), les zones defilables (scroll) et les fenetres de dialogue.
 * Il ne modifie jamais la page (aucun attribut ajoute). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PRPageScript = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function install() {
    if (window.__prbot && window.__prbot.v === 8) return 'ok';
    var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, HEAD: 1, META: 1, LINK: 1, TITLE: 1, TEMPLATE: 1, BR: 1, HR: 1, PATH: 1, CIRCLE: 1, RECT: 1, LINE: 1,
      POLYLINE: 1, POLYGON: 1, G: 1, DEFS: 1, USE: 1, CLIPPATH: 1, ELLIPSE: 1, MASK: 1, IMG: 0 };
    var ROLES = { button: 1, link: 1, tab: 1, menuitem: 1, checkbox: 1, option: 1, switch: 1, radio: 1 };
    var scMap = new Map();

    function squash(s) { return String(s || '').replace(/[\s\u00a0\u202f]+/g, ' ').trim(); }
    function clickable(el, cs, tag) {
      if (tag === 'A' && el.hasAttribute('href')) return true;
      if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'SELECT' || tag === 'LABEL') return true;
      if (tag === 'INPUT') { var ty = (el.type || '').toLowerCase(); return ty === 'button' || ty === 'submit' || ty === 'checkbox' || ty === 'radio'; }
      var role = el.getAttribute && el.getAttribute('role');
      if (role && ROLES[role]) return true;
      if (typeof el.onclick === 'function') return true;
      var ti = el.getAttribute && el.getAttribute('tabindex');
      if (ti !== null && ti !== undefined && ti !== '' && +ti >= 0) return true;
      return cs.cursor === 'pointer';
    }
    /** Orange ? (couleur « rgb(a) » calculee) : teinte 10-44 degres, vive. */
    function isOrange(c) {
      var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\/\s]+([\d.]+))?/.exec(c || '');
      if (!m) return false;
      if (m[4] !== undefined && +m[4] < 0.25) return false;
      var r = +m[1] / 255, g = +m[2] / 255, b = +m[3] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (mx < 0.6 || d < 0.3 || mx === 0 || d / mx < 0.55) return false;
      var h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = h * 60; if (h < 0) h += 360;
      return h >= 10 && h <= 44;
    }
    function rgbOf(c) {
      var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\/\s]+([\d.]+))?/.exec(c || '');
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    }
    /** Couleur « vive » (pas gris / noir / blanc) : barre violette du menu de TurboAbonnes par exemple. */
    function isVivid(c) {
      var o = rgbOf(c); if (!o || o.a < 0.25) return false;
      var r = o.r / 255, g = o.g / 255, b = o.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      return mx >= 0.35 && mx > 0 && (mx - mn) / mx >= 0.4;
    }
    /** Fond « plein » (non transparent) ? */
    function hasFill(c) { var o = rgbOf(c); return !!o && o.a >= 0.04; }
    /** Degrade (linear-gradient...) contenant du orange ? (PR.SOCIAL : orange -> rouge) */
    function orangeGradient(bi) {
      if (!bi || bi.indexOf('gradient') < 0) return false;
      var m = bi.match(/rgba?\([^)]*\)/g) || [];
      for (var i = 0; i < m.length; i++) if (isOrange(m[i])) return true;
      return false;
    }
    /** Barre verticale coloree (pseudo-element ::before / ::after etroit) ? */
    function pseudoBar(n) {
      var ps = ['::before', '::after'];
      for (var i = 0; i < ps.length; i++) {
        var pc;
        try { pc = getComputedStyle(n, ps[i]); } catch (e) { continue; }
        if (!pc || pc.content === 'none' || pc.content === 'normal' || pc.display === 'none') continue;
        var w = parseFloat(pc.width), h = parseFloat(pc.height);
        if (w > 0 && w <= 8 && h >= 8 && isVivid(pc.backgroundColor)) return true;
      }
      return false;
    }
    /** Seul element « plein » parmi ses freres de meme balise (ligne de menu surlignee, les autres sont transparentes) ? */
    function onlyFilled(n) {
      var par = n.parentElement;
      if (!par || !hasFill(getComputedStyle(n).backgroundColor)) return false;
      var r = n.getBoundingClientRect();
      if (r.height > 80 || r.width > window.innerWidth * 0.4) return false;
      var sib = 0;
      for (var c = par.firstElementChild; c && sib < 30; c = c.nextElementSibling) {
        if (c === n) continue;
        if (c.tagName !== n.tagName) continue;
        var cr = c.getBoundingClientRect();
        if (cr.height < 1 || cr.height > 80) continue;
        sib++;
        if (hasFill(getComputedStyle(c).backgroundColor)) return false;
      }
      return sib >= 1;
    }
    /** Element « actif » du menu : attribut ARIA / classe active, ou fond (uni ou degrade), texte, liseré, icone orange ;
     *  ou barre coloree a gauche ; ou ligne seule surlignee parmi ses soeurs (TurboAbonnes : fond plus clair + barre violette). */
    function activeOf(el) {
      var nodes = [el], p = el.parentElement, k;
      for (k = 0; k < 2 && p && p !== document.body; k++, p = p.parentElement) nodes.push(p);
      var kids = el.querySelectorAll ? el.querySelectorAll('*') : [];
      for (k = 0; k < kids.length && k < 12; k++) if (kids[k].namespaceURI === 'http://www.w3.org/2000/svg') nodes.push(kids[k]);      // icones seulement (une pastille de compteur orange ne compte pas)
      for (k = 0; k < nodes.length; k++) {
        var n = nodes[k], ac = n.getAttribute && n.getAttribute('aria-current');
        if ((ac && ac !== 'false') || (n.getAttribute && n.getAttribute('aria-selected') === 'true')) return true;
        var cl = (n.getAttribute && n.getAttribute('class')) || '';
        if (/(^|[\s_-])(active|selected|current|is-active)($|[\s_-])/i.test(cl)) return true;
        var cs2 = getComputedStyle(n);
        if (isOrange(cs2.backgroundColor) || isOrange(cs2.color) || orangeGradient(cs2.backgroundImage)) return true;
        if (parseFloat(cs2.borderLeftWidth) > 0 && (isOrange(cs2.borderLeftColor) || isVivid(cs2.borderLeftColor))) return true;
        if (parseFloat(cs2.borderBottomWidth) > 0 && isOrange(cs2.borderBottomColor)) return true;
        if (n.namespaceURI === 'http://www.w3.org/2000/svg') { if (isOrange(cs2.fill) || isOrange(cs2.stroke)) return true; continue; }
        if (pseudoBar(n)) return true;
        if (k < 3 && !(n.matches && n.matches(':hover')) && onlyFilled(n)) return true;      // (une ligne seulement SURVOLEE par la souris n'est pas « selectionnee »)
      }
      return false;
    }
    function snap() {
      var vw = window.innerWidth, vh = window.innerHeight;
      var se = document.scrollingElement || document.documentElement;
      scMap = new Map();
      var scrollers = [{ id: 0, x: 0, y: 0, w: vw, h: vh, top: se.scrollTop, max: Math.max(0, se.scrollHeight - vh), tag: 'document' }];
      var scId = new Map();
      var clipCache = new Map();
      var shortClk = new Set();
      var items = [], dialogs = [], trunc = false;
      var all = document.body ? document.body.getElementsByTagName('*') : [];

      function clipOf(p) {            // rectangle visible d'un ancetre (overflow non visible)
        if (!p || p === document.body || p === document.documentElement) return null;
        if (clipCache.has(p)) return clipCache.get(p);
        var res = null, cs = getComputedStyle(p);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          var r = p.getBoundingClientRect();
          res = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        }
        var up = clipOf(p.parentElement);
        if (up) res = res ? { l: Math.max(res.l, up.l), t: Math.max(res.t, up.t), r: Math.min(res.r, up.r), b: Math.min(res.b, up.b) } : up;
        clipCache.set(p, res);
        return res;
      }
      function nearScroller(el) {
        for (var p = el.parentElement; p; p = p.parentElement) if (scId.has(p)) return scId.get(p);
        return 0;
      }
      function emit(el, t, r, flags) {
        if (items.length >= 900) { trunc = true; return; }
        var x0 = Math.max(r.left, 0), y0 = Math.max(r.top, 0), x1 = Math.min(r.right, vw), y1 = Math.min(r.bottom, vh);
        var clip = clipOf(el.parentElement);
        if (clip) { x0 = Math.max(x0, clip.l); y0 = Math.max(y0, clip.t); x1 = Math.min(x1, clip.r); y1 = Math.min(y1, clip.b); }
        var on = (x1 - x0) >= 2 && (y1 - y0) >= 2, cov = false;
        if (on) {
          var hit = document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
          if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) { on = false; cov = true; }
        }
        var item = {
          t: t, on: on, cov: cov,
          x: Math.round(on ? x0 : r.left), y: Math.round(on ? y0 : r.top),
          w: Math.round(on ? x1 - x0 : r.width), h: Math.round(on ? y1 - y0 : r.height),
          clk: !!flags.clk, dis: !!flags.dis, tag: el.tagName.toLowerCase(), sc: nearScroller(el)
        };
        if (flags.href) item.href = flags.href;
        if (flags.al) item.al = 1;
        if (flags.ic) item.ic = 1;
        if (flags.e) item.e = flags.e;                                   // data-e2e (TikTok : follow-button, like-icon...)
        if (flags.pr) item.pr = flags.pr;                                // aria-pressed (« true » / « false »)
        if (flags.clk && on && t.length <= 24 && (r.left < vw * 0.3 || r.top > vh * 0.78)) { try { if (activeOf(el)) item.act = 1; } catch (e) { /* ignore */ } }
        items.push(item);
      }

      for (var i = 0; i < all.length; i++) {
        var el = all[i], tag = el.tagName.toUpperCase();
        if (SKIP[tag]) continue;
        var rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        var cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;

        var oy = cs.overflowY;
        if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 8 && el.clientHeight > 60) {
          var sid = scrollers.length;
          scrollers.push({ id: sid, x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height),
            top: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight), tag: tag.toLowerCase() });
          scMap.set(sid, el); scId.set(el, sid);
        }
        var role = el.getAttribute('role');
        if ((role === 'dialog' || role === 'alertdialog' || el.getAttribute('aria-modal') === 'true') && rect.width > 100 && rect.height > 80)
          dialogs.push({ x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) });

        var clk = clickable(el, cs, tag);
        var dis = false, href = '';
        var aria = squash(el.getAttribute('aria-label') || (tag === 'IMG' ? el.getAttribute('alt') : '') || '');
        var outer = false;
        if (clk) {
          var par = el.parentElement;
          outer = !par || par === document.body || !clickable(par, getComputedStyle(par), par.tagName.toUpperCase()) || tag === 'BUTTON' || tag === 'A';
          dis = !!el.disabled || el.getAttribute('aria-disabled') === 'true';
          var an = tag === 'A' ? el : (el.querySelector ? el.querySelector('a[href]') : null);
          if (an && an.href) href = an.href;
        }
        var own = '';
        for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += ' ' + c.nodeValue;
        own = squash(own);

        if (clk && outer) {
          var full = squash(el.innerText || el.textContent || '') || aria || squash(el.getAttribute('title') || '') || squash(el.value || '');
          if (full) {
            full = full.slice(0, 200);
            var e2e = el.getAttribute('data-e2e') || '', apr = el.getAttribute('aria-pressed') || '';
            if (!e2e && el.querySelector) { var qe = el.querySelector('[data-e2e]'); if (qe) e2e = qe.getAttribute('data-e2e') || ''; }
            emit(el, full, rect, { clk: true, dis: dis, href: href, e: e2e, pr: apr });
            // bouton dont le texte n'est qu'un COMPTEUR (« 394 ») mais qui porte une etiquette (« Aimer la video ») : TikTok. L'etiquette est lue elle aussi.
            if ((e2e || apr) && aria && aria.toLowerCase() !== full.toLowerCase() && /^[\d.,\s]+[kKmM]?$/.test(full)) emit(el, aria.slice(0, 120), rect, { clk: true, al: true, dis: dis, e: e2e, pr: apr });
            if (full.length <= 40) shortClk.add(el);
            // bouton « icone + compteur » (coeur d'un reel : « 1,2 k » sous l'icone) : l'etiquette de l'icone (J'aime / Commenter...) reste visible pour le robot
            if (el.querySelector) {
              var sv = el.querySelectorAll('svg[aria-label]');
              for (var q0 = 0; q0 < sv.length && q0 < 3; q0++) {
                var lab = squash(sv[q0].getAttribute('aria-label'));
                if (lab && lab.toLowerCase() !== full.toLowerCase()) { var sr = sv[q0].getBoundingClientRect(); if (sr.width >= 1 && sr.height >= 1) emit(sv[q0], lab.slice(0, 120), sr, { clk: true, al: true, dis: dis }); }
              }
            }
            continue;
          }
          if (el.querySelector && rect.width <= 72 && rect.height <= 72 && el.querySelector('svg')) {       // bouton-icone sans texte ni etiquette (ouvrir le lien...)
            emit(el, '[icône]', rect, { clk: true, dis: dis, href: href, ic: true });
            continue;
          }
        }
        if (own) {
          var inShort = false;
          for (var p = el.parentElement, k = 0; p && k < 6; p = p.parentElement, k++) if (shortClk.has(p)) { inShort = true; break; }
          if (!inShort) {
            var cl = el.closest ? el.closest('a,button,[role=button],[role=link],[role=tab],[onclick]') : null;
            emit(el, own.slice(0, 200), rect, { clk: clk || !!cl, dis: dis || (cl && (cl.disabled || cl.getAttribute('aria-disabled') === 'true')), href: href || (cl && cl.tagName === 'A' ? cl.href : '') });
          }
        } else if (aria) {
          var inShort2 = false;
          for (var q = el.parentElement, k2 = 0; q && k2 < 6; q = q.parentElement, k2++) if (shortClk.has(q)) { inShort2 = true; break; }
          if (!inShort2) {
            var cl2 = el.closest ? el.closest('a,button,[role=button],[role=link],[role=tab],[onclick]') : null;
            emit(el, aria.slice(0, 120), rect, { clk: clk || !!cl2, al: true, dis: !!(cl2 && (cl2.disabled || cl2.getAttribute('aria-disabled') === 'true')) });
          }
        }
      }
      // doublons exacts (meme texte, meme cadre)
      var seen = Object.create(null), out = [];
      for (var j = 0; j < items.length; j++) {
        var it = items[j], key = it.t + '|' + it.x + '|' + it.y + '|' + it.w + '|' + it.h;
        if (seen[key]) continue; seen[key] = 1; out.push(it);
      }
      return { url: location.href, title: document.title, w: vw, h: vh, dpr: window.devicePixelRatio || 1, ready: document.readyState,
        items: out, scrollers: scrollers, dialogs: dialogs, trunc: trunc };
    }

    function scrollBy(id, dy) {
      var el = id === 0 ? (document.scrollingElement || document.documentElement) : scMap.get(id);
      if (!el || (id !== 0 && !el.isConnected)) return null;
      var before = el.scrollTop;
      try { el.scrollBy({ top: dy, behavior: 'instant' }); } catch (e) { el.scrollTop = before + dy; }
      return { before: Math.round(before), after: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight) };
    }
    /** Position / etat d'une zone defilable : centre de sa partie visible (pour la molette de la souris), defilement actuel et maximum. */
    function scrollInfo(id) {
      var el = id === 0 ? (document.scrollingElement || document.documentElement) : scMap.get(id);
      if (!el || (id !== 0 && !el.isConnected)) return null;
      var vw2 = window.innerWidth, vh2 = window.innerHeight, r = id === 0 ? { left: 0, top: 0, right: vw2, bottom: vh2 } : el.getBoundingClientRect();
      var l = Math.max(0, r.left), t = Math.max(0, r.top), rr = Math.min(vw2, r.right), b = Math.min(vh2, r.bottom);
      return { top: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight), x: Math.round((l + rr) / 2), y: Math.round((t + b) / 2), h: Math.round(b - t) };
    }
    function clickSynth(x, y) {
      var el = document.elementFromPoint(x, y);
      if (!el) return false;
      var o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window };
      try {
        if (window.PointerEvent) el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, o)));
        el.dispatchEvent(new MouseEvent('mousedown', o));
        if (window.PointerEvent) el.dispatchEvent(new PointerEvent('pointerup', Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, o)));
        el.dispatchEvent(new MouseEvent('mouseup', o));
        el.click();
      } catch (e) { return false; }
      return true;
    }

    // ---- curseur visible (comme celui de l'APK) : un element fixe, jamais cliquable, hors de <body> (donc jamais lu par snap)
    var cursorEl = null, curPos = null;
    function ensureCursor() {
      if (cursorEl && cursorEl.isConnected) return cursorEl;
      var d = document.createElement('div');
      d.id = '__prbot_cursor'; d.setAttribute('aria-hidden', 'true');
      d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .2s';
      d.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30" style="position:absolute;left:-3px;top:-3px;filter:drop-shadow(0 0 6px #19e6ff) drop-shadow(0 2px 3px rgba(0,0,0,.6))">' +
        '<path d="M4 2 L4 22 L9.2 17.4 L12.6 25.4 L16 24 L12.7 16.2 L19.6 16.2 Z" fill="#19e6ff" stroke="#05222a" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
        '<span style="position:absolute;left:-16px;top:-16px;width:32px;height:32px;border-radius:50%;border:2px solid #19e6ff;opacity:0;box-sizing:border-box"></span>';
      (document.documentElement || document.body).appendChild(d);
      cursorEl = d; return d;
    }
    function cursorMove(x, y, ms) {
      try {
        var d = ensureCursor(); d.style.opacity = '1';
        var from = curPos || { x: x, y: y };
        if (d.animate && ms > 0 && curPos) { d.animate([{ transform: 'translate(' + from.x + 'px,' + from.y + 'px)' }, { transform: 'translate(' + x + 'px,' + y + 'px)' }], { duration: ms, easing: 'cubic-bezier(.25,.1,.25,1)', fill: 'forwards' }); }
        else d.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        curPos = { x: x, y: y };
        return true;
      } catch (e) { return false; }
    }
    function cursorClick() {
      try {
        var d = ensureCursor(), ring = d.lastChild;
        if (ring && ring.animate) ring.animate([{ opacity: 0.9, transform: 'scale(.3)' }, { opacity: 0, transform: 'scale(1.5)' }], { duration: 420, easing: 'ease-out' });
        return true;
      } catch (e) { return false; }
    }
    function cursorHide() { try { if (cursorEl) { cursorEl.style.opacity = '0'; } curPos = null; } catch (e) { /* ignore */ } return true; }

    window.__prbot = { v: 8, snap: snap, scrollBy: scrollBy, scrollInfo: scrollInfo, clickSynth: clickSynth, cursorMove: cursorMove, cursorClick: cursorClick, cursorHide: cursorHide };
    return 'ok';
  }

  var PROBE = '(function(){try{var b=document.body;return{u:location.href,t:document.title,h:(b&&b.innerText||"").slice(0,500),r:document.readyState,w:window.innerWidth,hh:window.innerHeight}}catch(e){return{u:"",t:"",h:"",r:"x",w:0,hh:0}}})()';
  return { probe: PROBE, source: '(' + install.toString() + ')();', call: function (fn, args) { return 'window.__prbot.' + fn + '(' + (args || []).map(function (a) { return JSON.stringify(a); }).join(',') + ')'; }, install: install };
});

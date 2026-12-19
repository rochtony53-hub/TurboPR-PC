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
    if (window.__prbot && window.__prbot.v === 3) return 'ok';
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
            emit(el, full, rect, { clk: true, dis: dis, href: href });
            if (full.length <= 40) shortClk.add(el);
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
    window.__prbot = { v: 3, snap: snap, scrollBy: scrollBy, clickSynth: clickSynth };
    return 'ok';
  }

  return { source: '(' + install.toString() + ')();', call: function (fn, args) { return 'window.__prbot.' + fn + '(' + (args || []).map(function (a) { return JSON.stringify(a); }).join(',') + ')'; }, install: install };
});

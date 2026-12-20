/* PR Bot PC : curseur visible (comme celui de l'APK). Petit script injecte dans la page : une fleche doree qui glisse jusqu'au point touche,
 * puis une onde au moment du clic. Il est place sous <html> (jamais sous <body>), ne reagit a aucun appui (pointer-events:none) et ne contient
 * aucun texte : la lecture de la page par le robot ne le voit pas. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PRCursor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function install() {
    var old = window.__prcur;
    if (old && old.el && document.documentElement.contains(old.el)) return 'ok';
    var NS = 'http://www.w3.org/2000/svg';
    var el = document.createElement('div');
    el.id = '__prbot_cursor';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;transform:translate(-80px,-80px);' +
      'transition:transform 280ms cubic-bezier(.22,.8,.3,1)';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '30'); svg.setAttribute('height', '34'); svg.setAttribute('viewBox', '0 0 30 34');
    svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))';
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M1 1 L1 25 L7.5 19.5 L12 30 L16.5 28 L12 17.8 L21 17.8 Z');
    path.setAttribute('fill', '#f0b429'); path.setAttribute('stroke', '#3a2a00'); path.setAttribute('stroke-width', '1.6'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    el.appendChild(svg);
    document.documentElement.appendChild(el);
    var cur = { v: 1, el: el, x: -80, y: -80, moves: 0, pulses: 0 };
    cur.move = function (x, y, ms) {
      el.style.transitionDuration = Math.max(0, ms || 280) + 'ms';
      el.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      cur.x = x; cur.y = y; cur.moves++;
      return 'ok';
    };
    cur.pulse = function () {
      cur.pulses++;
      var r = document.createElement('div');
      r.setAttribute('aria-hidden', 'true');
      r.style.cssText = 'position:fixed;left:' + Math.round(cur.x - 22) + 'px;top:' + Math.round(cur.y - 22) + 'px;width:44px;height:44px;border-radius:50%;' +
        'border:3px solid #f0b429;background:rgba(240,180,41,.25);pointer-events:none;z-index:2147483646;opacity:.95';
      document.documentElement.appendChild(r);
      var done = function () { try { r.remove(); } catch (e) { /* ignore */ } };
      try {
        var a = r.animate([{ transform: 'scale(.3)', opacity: 0.95 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 480, easing: 'ease-out' });
        a.onfinish = done;
      } catch (e) { setTimeout(done, 500); }
      setTimeout(done, 900);
      return 'ok';
    };
    window.__prcur = cur;
    return 'ok';
  }

  return {
    source: '(' + install.toString() + ')();',
    install: install,
    call: function (fn, args) { return 'window.__prcur.' + fn + '(' + (args || []).map(function (a) { return JSON.stringify(a); }).join(',') + ')'; }
  };
});

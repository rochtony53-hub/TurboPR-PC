/* Teste la detection du menu « actif / orange » (core/pagescript.js) sur plusieurs façons de dessiner un element de menu. Lancer : NODE_PATH=... node tests/active-test.js */
'use strict';
const { chromium } = require('playwright');
const PS = require('../core/pagescript.js');
let pass = 0, fail = 0;
function ck(name, cond, extra) { if (cond) pass++; else { fail++; console.log('  ✗ ECHEC : ' + name + (extra !== undefined ? '  → ' + extra : '')); } }
const CASES = [
  ['fond orange (#F97316)', '<a href="#" style="background:#F97316;color:#fff">Tâches</a>', true],
  ['fond orange ambré (#F59E0B)', '<a href="#" style="background:#F59E0B;color:#111">Tâches</a>', true],
  ['fond orange semi-transparent', '<a href="#" style="background:rgba(255,140,0,.55);color:#fff">Tâches</a>', true],
  ['texte orange', '<a href="#" style="color:#FF8A00">Tâches</a>', true],
  ['fond orange sur le parent (li)', '<li style="background:#FF7A18"><a href="#" style="color:#fff">Tâches</a></li>', true],
  ['liseré gauche orange', '<a href="#" style="border-left:4px solid #F97316;color:#ddd">Tâches</a>', true],
  ['icône SVG orange', '<a href="#" style="color:#ddd"><svg width="16" height="16"><circle cx="8" cy="8" r="6" style="fill:#F97316"/></svg> Tâches</a>', true],
  ['aria-current', '<a href="#" aria-current="page" style="color:#ddd">Tâches</a>', true],
  ['classe « active »', '<a href="#" class="nav-item active" style="color:#ddd">Tâches</a>', true],
  ['gris, inactif', '<a href="#" style="background:#222;color:#ccc">Tâches</a>', false],
  ['bleu, inactif', '<a href="#" style="background:#3B82F6;color:#fff">Tâches</a>', false],
  ['rouge, inactif', '<a href="#" style="background:#EF4444;color:#fff">Tâches</a>', false],
  ['jaune, inactif', '<a href="#" style="background:#FACC15;color:#111">Tâches</a>', false],
  ['pastille de compteur orange dedans : ne compte pas', '<a href="#" style="background:#222;color:#ccc">Tâches <span style="background:#F97316;color:#fff;border-radius:9px;padding:0 6px">12</span></a>', false],
  ['aria-current="false"', '<a href="#" aria-current="false" style="color:#ddd">Tâches</a>', false]
];
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] }), pg = await b.newPage({ viewport: { width: 1200, height: 700 } });
  for (const [name, html, want] of CASES) {
    await pg.setContent('<body style="margin:0;background:#111"><div style="width:200px;padding:20px">' + html + '</div></body>');
    await pg.evaluate(PS.source);
    const s = await pg.evaluate(PS.call('snap'));
    const it = s.items.find(i => /^tâches/i.test(i.t) && i.clk);
    ck(name + ' → ' + (want ? 'actif' : 'inactif'), !!it && !!it.act === want, JSON.stringify(it));
  }
  await b.close();
  console.log('\nDétection « menu orange / actif » : ' + (pass + fail) + ' vérifications, ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})();

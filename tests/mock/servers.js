/* Faux PR.SOCIAL + faux Instagram (HTTP local) pour tester le bot sans le vrai site.
 * ATTENTION : mis en page d'apres les captures d'ecran du client (Edge, pr.social/tasks) ; ce n'est PAS le vrai site. */
'use strict';
const http = require('http');
const { turboPage } = require('./turbo.js');

function startMocks(opt) {
  opt = Object.assign({ sideUnlit: false, sideNever: false, pageSize: 5, busyFirst: false, nextOpens: false, norole: false, igLogin: false, flaky: false, cf: false, unavailable: [], preRunning: null, tasks: null, nav: false, startView: 'dash', emptyUntilRefresh: false, igMode: 'suivre', weirdLoads: 0, turbo: false, igReel: false, igHeartBelow: false, igPopup: false, blockFollow: false, otherKeeps: false, igLimit: 0, knowSheet: false, restricted: [], turboTrunc: false, turboNoTitle: false, pagerBlank: false, turboTall: false, verifyHist: false, ttLogin: false, ttNoState: false, ttCookie: false, ttVideoDelay: 0, startCloses: false, bannerDelay: 0, ghostBanner: false }, opt || {});
  const S = { events: [], igFollowed: new Set(), igLiked: new Set(), tasks: [], igLoggedIn: !opt.igLogin, busyDone: new Set(), flakyDone: new Set(), refreshes: 0, fromHistory: false, headerSuivreClicks: 0, suggestSuivreClicks: 0, paidClicks: 0, cf: !!opt.cf, limitSeen: 0 };
  const ev = (type, d) => S.events.push(Object.assign({ type, at: Date.now() }, d || {}));
  const defaults = [
    { id: 1, kind: 'comment', net: 'instagram', handle: 'c1', places: 5, reward: 0.0057 },
    { id: 2, kind: 'follow', net: 'tiktok', handle: 't1', places: 3, reward: 0.0040 },
    { id: 3, kind: 'follow', net: 'instagram', handle: 'f1', places: 4, reward: 0.0029 },
    { id: 4, kind: 'like', net: 'instagram', handle: 'l1', places: 9, reward: 0.0010, post: 'p1' },
    { id: 5, kind: 'follow', net: 'instagram', handle: 'f2', places: 2, reward: 0.0022 },
    { id: 6, kind: 'like', net: 'instagram', handle: 'l2', places: 6, reward: 0.0010, post: 'p2' },
    { id: 7, kind: 'comment', net: 'instagram', handle: 'c2', places: 1, reward: 0.0050 },
    { id: 8, kind: 'follow', net: 'instagram', handle: 'f3', places: 7, reward: 0.0022 }
  ];
  S.tasks = (opt.tasks || defaults).map(t => Object.assign({ status: 'open' }, t));
  if (opt.preRunning) { const t = S.tasks.find(x => x.id === opt.preRunning); if (t) { t.status = 'running'; t.startedAt = Date.now() - 480000; } }
  let igPort = 0, prPort = 0, ttPort = 0;
  S.ttLoggedIn = !opt.ttLogin;

  const json = (res, o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const body = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch (e) { r({}); } }); });
  const igUrlOf = t => t.net === 'tiktok' ? (t.kind === 'like' ? `http://127.0.0.1:${ttPort}/@${t.handle}/video/${t.post}` : `http://127.0.0.1:${ttPort}/@${t.handle}`) : t.kind === 'like' ? `http://127.0.0.1:${igPort}/${opt.igReel ? 'reel' : 'p'}/${t.post}?h=${t.handle}` : `http://127.0.0.1:${igPort}/${t.handle}`;

  // --------------------------------------------------------------- PR.SOCIAL
  const prPage = () => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PR.SOCIAL — Tâches</title>
<style>
*{box-sizing:border-box} body{margin:0;font:14px system-ui,sans-serif;background:#0f1115;color:#e8eaf0;height:100vh;overflow:hidden}
.top{height:52px;display:flex;align-items:center;gap:12px;padding:0 14px;background:#171a21;border-bottom:1px solid #262b36}
.top .chip{background:#232838;border-radius:10px;padding:4px 10px}
.layout{display:flex;height:calc(100vh - 52px)}
.side{width:200px;padding:12px;border-right:1px solid #262b36;overflow:auto}
.side div{padding:8px 6px;color:#aab}
.nets{width:210px;padding:12px;border-right:1px solid #262b36;display:none}
.nets .net{padding:9px 8px;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between}
.main{flex:1;overflow-y:auto;padding:14px;min-width:0}
.banner{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#3a2f12;border:1px solid #7a6221;border-radius:10px;padding:10px 12px;margin-bottom:12px}
.banner button{background:#f0b429;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.head{margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.row{background:#171a21;border:1px solid #262b36;border-radius:12px;padding:14px;margin-bottom:12px;height:84px;display:flex;justify-content:space-between;align-items:center;cursor:pointer}
.row.sel{border-color:#6c7cff}
.row .l .t{font-weight:700} .row .l .s{color:#9aa}
.row .r{font-weight:700;color:#7ee787}
.pager{display:flex;align-items:center;justify-content:center;gap:14px;padding:14px;color:#aab}
.pager button{background:#232838;border:0;color:#fff;border-radius:8px;width:34px;height:34px;cursor:pointer}
.detail{background:#171a21;padding:16px;overflow:auto}
.detail h2{margin:0 0 4px;font-size:18px} .detail .sub{color:#9aa;margin-bottom:12px}
.stats{display:flex;gap:18px;margin:10px 0 14px} .stats small{display:block;color:#889;font-size:11px;letter-spacing:.06em}
.card{border:1px solid #2b3140;border-radius:12px;padding:12px;margin-bottom:10px}
.card b{display:block} .card span{color:#9aa}
.linkcard{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid #3b4670;border-radius:12px;padding:12px;margin-bottom:10px;cursor:pointer;background:#1b2036}
.linkcard .ic{display:flex;gap:10px}
.primary{width:100%;background:#6c7cff;color:#fff;border:0;border-radius:12px;padding:14px;font-weight:700;font-size:15px;cursor:pointer}
.primary:disabled{opacity:.5}
.links{display:flex;gap:22px;justify-content:center;margin-top:12px} .links a{color:#9aa;cursor:pointer;text-decoration:underline}
.badge{display:inline-block;background:#134e2a;color:#7ee787;border-radius:999px;padding:2px 10px;font-size:12px}
.msg{background:#3a1d1d;border:1px solid #7a2e2e;border-radius:10px;padding:10px;margin:10px 0}
.confirm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:50;background:rgba(0,0,0,.5)}
.confirm .box{background:#1f2430;padding:18px;border-radius:14px;width:300px} .confirm button{margin:8px 8px 0 0;padding:8px 12px;border-radius:8px;border:0;cursor:pointer}
.backdrop{display:none}
.navi{padding:9px 8px;border-radius:8px;cursor:pointer;color:#cfd3e6} .navi:hover{background:#232838} .navi.act{background:#f97316;color:#fff} .bi.act{background:#f97316;color:#fff;border-radius:8px}
.navhead{margin-top:14px;color:#889;font-size:11px;letter-spacing:.08em;padding:4px 8px} .navlab{margin-top:200px;color:#889;font-size:11px;letter-spacing:.08em;padding:4px 8px}
.bottombar{display:none;position:fixed;left:0;right:0;bottom:0;height:58px;background:#171a21;border-top:1px solid #262b36;justify-content:space-around;align-items:center;z-index:10}
.bottombar .bi{cursor:pointer;padding:6px 14px;text-align:center} .bottombar .bi small{display:block;color:#f0b429;font-size:9px}
.tabbtn{background:#232838;border:0;color:#fff;border-radius:8px;padding:7px 14px;cursor:pointer;margin-right:6px}
@media (min-width:1100px){
  .nets{display:block} .detail{width:380px;border-left:1px solid #262b36}
  #x{display:none}
}
@media (max-width:1099px){
  .bottombar{display:flex} .main{padding-bottom:72px}
  .side{display:none}
  .detail{display:none}
  body.sheet .backdrop{display:block;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:20}
  body.sheet .detail{display:block;position:fixed;z-index:30;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,92vw);max-height:68vh;border-radius:16px}
}
</style></head><body>
<div class="top"><b>PR.SOCIAL</b><span class="chip">Aujourd'hui $0.0029 · 1 tâche</span><span class="chip">Live</span>${opt.nav ? '<a id="topwork" style="cursor:pointer;margin-left:auto;background:#6c7cff;padding:6px 12px;border-radius:10px">Travailler <b>TÂCHE</b></a>' : ''}</div>
<div class="layout">
  ${opt.nav ? '<div class="side"><div class="navi" id="n-dash">Tableau de bord</div><div class="navhead" style="cursor:default">Gagner</div><div class="navi" id="n-tasks">Tâches</div><div class="navi">Portefeuille</div><div class="navlab">PREMIUM</div><div class="navi" id="n-mine">Mes tâches</div></div>'
    : '<div class="side"><div>Tableau de bord</div><div><b>Tâches</b> <span class="chip">99</span></div><div>Mes tâches</div><div>Portefeuille</div></div>'}
  <div class="nets"><div style="color:#889;font-size:11px;margin-bottom:6px">RÉSEAUX</div><div class="net"><span>Instagram</span><span>99</span></div><div class="net"><span>TikTok</span><span>12</span></div><div class="net"><span>X</span><span>7</span></div></div>
  <div class="main" id="main"></div>
  <div class="backdrop" id="bd"></div>
  <div class="detail" id="detail"></div>
</div>
<div id="confirmHost"></div>
${opt.nav ? '<div class="bottombar"><div class="bi" id="b-tasks">Tâches</div><div class="bi" id="b-mine">Mes tâches<small>premium</small></div></div>' : ''}
<script>
let page=1,data={items:[],total:0,running:null},sel=null,sheet=false,view={},closed=false,hideBan=0,norole=${opt.norole ? 'true' : 'false'};
const NAV=${opt.nav ? 'true' : 'false'};let cur=${JSON.stringify(opt.nav ? opt.startView : 'tasks')};
let lit=${opt.sideUnlit ? 'false' : 'true'};function paintSide(){['n-tasks','b-tasks'].forEach(i=>{const e=document.getElementById(i);if(e)e.classList.toggle('act',${opt.sideNever ? 'false' : "cur==='tasks'&&lit"});});}
function go(v){cur=v;if(v==='tasks')lit=true;fetch('/api/nav',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({to:v,lit:lit&&v==='tasks'})});if(v==='tasks'){sheet=false;load();}else render();}
const $=s=>document.querySelector(s);
const kindTitle=t=>(t.kind==='follow'?'Abonnement':t.kind==='like'?"J'aime":'Commentaire')+' sur '+({instagram:'Instagram',tiktok:'TikTok'}[t.net]);
const money=n=>'$'+n.toFixed(4);
async function api(p,b){const r=await fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b||{})});return r.json();}
async function load(){const r=await fetch('/api/tasks?page='+page);data=await r.json();if(!closed&&(!sel||!data.items.concat(data.current?[data.current]:[]).find(x=>x.id===sel))){sel=(data.running&&data.running.id)||(data.items[0]&&data.items[0].id)||null;}render();}
const wide=()=>matchMedia('(min-width:1100px)').matches;
function render(){
  paintSide();
  if(NAV&&cur==='dash'){$('#main').innerHTML='<div class="head"><b>Tableau de bord</b></div><div class="card"><b>Solde</b><span>$0.0087</span></div><div class="card"><b>Commencez à gagner</b><span>Ouvrez « Gagner » dans le menu.</span></div>';$('#detail').innerHTML='';return;}
  if(NAV&&cur==='history'&&${opt.verifyHist ? 'true' : 'false'}){$('#main').innerHTML='<div class="head"><b>Mes tâches</b></div><div class="card"><b>Filtres</b><small>Tâches du site</small></div><div class="head"><small>STATUT</small></div><div class="row"><div class="l"><div class="t">Toutes</div></div><div class="r">69</div></div><div class="row"><div class="l"><div class="t">En cours</div></div><div class="r">0</div></div><div class="row"><div class="l"><div class="t">En vérification</div></div><div class="r">0</div></div><div class="row"><div class="l"><div class="t">Rejetée</div></div><div class="r">0</div></div><div class="row"><div class="l"><div class="t">Payée</div></div><div class="r">69</div></div><div class="head"><small>RÉSEAU · GAGNÉ DEPUIS LE DÉBUT</small></div><div class="row"><div class="l"><div class="t">Abonnement sur Instagram</div><div class="s">@dea_mango · il y a 1 h</div></div><div class="r">+$0.0019 Payée</div></div><div class="row"><div class="l"><div class="t">Abonnement sur Instagram</div><div class="s">@marieclairekorea · il y a 1 h</div></div><div class="r">+$0.0019 Payée</div></div>';$('#detail').innerHTML='<h2>J\\'aime sur Instagram</h2><div class="sub">✓ Payée</div><div class="card"><b>Confirmation automatique</b><span>Votre J\\'aime a été trouvé, aucune capture d\\'écran n\\'a donc été nécessaire.</span></div><div class="head"><button class="tabbtn" id="tabSim">Trouver des tâches similaires</button></div>';return;}
  if(NAV&&cur==='history'){$('#main').innerHTML='<div class="head"><b>Mes tâches</b><button class="tabbtn" id="tabTasks">Tâches</button><button class="tabbtn">Historique</button></div><div class="head"><span class="badge">Approuvées</span><span class="badge">Refusées</span><span>Gagné : $0.0087</span><span>7 derniers jours</span></div><div class="row"><div class="l"><div class="t">Abonnement sur Instagram</div><div class="s">@ancien · Payée</div></div><div class="r">$0.0022</div></div>';$('#detail').innerHTML='';$('#tabTasks').onclick=()=>go('tasks');return;}
  document.body.classList.toggle('sheet',sheet&&!wide());
  const rows=data.items.map(t=>'<div class="row'+(t.id===sel?' sel':'')+'" data-id="'+t.id+'"><div class="l"><div class="t">'+kindTitle(t)+'</div><div class="s">@'+t.handle+' · places : '+t.places+'</div></div><div class="r">'+money(t.reward)+'</div></div>').join('');
  const from=(page-1)*${opt.pageSize}+1,to=Math.min(page*${opt.pageSize},data.total);
  const ban=(data.running&&Date.now()>=hideBan)?'<div class="banner"><div><b>Tâche en cours</b><div>'+kindTitle(data.running)+' · commencée il y a 8 min</div></div><button id="cont">Continuer</button></div>':'';
  $('#main').innerHTML=ban+'<div class="head"><b>Instagram 99 tâches · @jrt_vera</b><select><option>Tous</option></select><select><option>Les mieux payées</option></select></div>'+(data.items.length?rows:'<div style="padding:20px;color:#9aa">Aucune tâche pour le moment. Repasse vers 18h.</div>')+(page*${opt.pageSize}>=data.total?'<div class="pager" style="padding-bottom:4px">Fin de la liste.</div>':'')+
  '<div class="pager"><button aria-label="Page précédente" id="pv">‹</button><span>'+(data.total?from+'–'+to+' sur '+data.total:'0')+'</span><button aria-label="Page suivante" id="nx">›</button></div>';
  document.querySelectorAll('.row').forEach(r=>r.onclick=()=>{closed=false;sel=+r.dataset.id;sheet=true;view={};render();});
  const c=$('#cont');if(c)c.onclick=()=>{closed=false;sel=data.running.id;sheet=true;render();};
  $('#pv').onclick=()=>{if(page>1){page--;load();}};$('#nx').onclick=()=>{if(page*${opt.pageSize}<data.total){page++;load();}};
  renderDetail();
}
function renderDetail(){
  const d=$('#detail');const t=data.items.concat(data.current?[data.current]:[]).find(x=>x.id===sel);
  if(!wide()&&!norole)d.setAttribute('role','dialog');else d.removeAttribute('role');
  if(!t){d.innerHTML='<div class="sub">Aucune tâche sélectionnée</div>';return;}
  if(t.pending){d.innerHTML='<h2>'+kindTitle(t)+'</h2><div class="sub">@'+t.handle+'</div><div class="msg">Vos abonnements sont en cours de vérification</div><button class="primary" id="other">Afficher d\\'autres tâches</button>';document.getElementById('other').onclick=async()=>{await api('/api/other',{id:t.id});${opt.otherKeeps ? '' : 'sel=null;sheet=false;'}render();};return;}
  const noun=t.kind==='follow'?'abonnement':t.kind==='like'?"J'aime":'commentaire';
  let h='<div style="display:flex;justify-content:space-between"><h2>'+kindTitle(t)+'</h2><a id="x" style="cursor:pointer" aria-label="Fermer">✕</a></div><div class="sub">@'+t.handle+'</div>';
  h+='<div class="stats"><div><small>RÉCOMPENSE</small>'+money(t.reward)+'</div><div><small>COMPTE</small>@'+t.handle+'</div><div><small>PLACES RESTANTES</small>'+t.places+'</div></div>';
  const st=view.state||t.status;
  const c1=t.kind==='follow'?['Ouvrez le profil et suivez-le']:t.kind==='like'?['Ouvrez la publication et aimez-la']:['Copiez le commentaire'];
  const c2=t.kind==='comment'?['Ajoutez une capture d\\'écran','Capture requise']:['Confirmez votre '+(t.kind==='follow'?'abonnement':"J'aime"),'Nous vérifions nous-mêmes. Aucune capture d\\'écran n\\'est nécessaire.'];
  if(st==='open'){
    h+='<div class="card"><b>'+c1[0]+'</b><span>Le lien apparaît une fois la tâche commencée.</span></div><div class="card"><b>'+c2[0]+'</b><span>'+c2[1]+'</span></div>';
    h+='<div style="height:120px"></div><button class="primary" id="go">Commencer · '+money(t.reward)+'</button>';
  } else if(st==='running'||st==='busy'){
    h+='<div><span class="badge">En cours</span> &nbsp; <small style="color:#889">DÉBUT</small> Aujourd\\'hui 16:30</div><div style="height:8px"></div>';
    h+='<div class="linkcard" id="lk"><span>www.instagram.com/'+(t.kind==='like'?'p/'+t.post:t.handle)+'…</span><span class="ic"><svg aria-label="Ouvrir le lien" width="18" height="18"><rect width="14" height="14" fill="#9ab"/></svg><svg aria-label="Copier le lien" width="18" height="18" id="cp"><rect width="14" height="14" fill="#789"/></svg></span></div>';
    h+='<div class="card"><b>'+c2[0]+'</b><span>'+c2[1]+'</span></div>';
    if(st==='busy')h+='<div class="msg">Le service de vérification est occupé. Réessayez dans un instant.</div>';
    ${opt.vCount ? "const rem=Math.ceil(((t.startedAt||0)+" + (opt.vCount * 1000) + "-Date.now())/1000);if(st==='running'&&rem>0){h+='<button class=\"primary\" id=\"vfw\" disabled>Vérifier dans '+rem+' s</button>';setTimeout(render,400);}else " : ''}h+='<button class="primary" id="vf">'+(st==='busy'?'Revérifier':'Vérifier mon '+noun)+'</button>';
    h+='<div class="links"><a id="cn">Annuler la tâche</a><a id="br">Le lien ne fonctionne pas</a></div>';
  } else if(st==='verifying'){
    h+='<div><span class="badge">En vérification</span></div><div class="card"><b>Nous vérifions nous-mêmes. Aucune capture d\\'écran n\\'est nécessaire.</b><span>La vérification prend généralement jusqu\\'à 10 min.</span></div><div class="sub">La récompense est ajoutée à votre solde après approbation.</div>';
    h+='<button class="primary" id="nt">Tâche suivante →</button><div class="links"><a id="mt">Ouvrir « Mes tâches »</a></div>';
  }
  d.innerHTML=h;
  const g=id=>document.getElementById(id);
  if(g('x'))g('x').onclick=()=>{sheet=false;render();};
  if(g('go'))g('go').onclick=async()=>{const r=await api('/api/start',{id:t.id});if(r.error){view={};await load();return;}view={};${opt.startCloses ? "closed=true;sel=null;sheet=false;hideBan=Date.now()+" + (opt.bannerDelay || 0) + ";setTimeout(render," + ((opt.bannerDelay || 0) + 60) + ");" : ''}await load();};
  if(g('lk'))g('lk').onclick=async()=>{const r=await api('/api/link',{id:t.id});window.open(r.url,'_blank');};
  if(g('vf'))g('vf').onclick=async()=>{const r=await api('/api/verify',{id:t.id});${opt.verifyHist ? "if(r.state!=='busy'){cur='history';sheet=false;render();return;}" : ''}view={state:r.state==='busy'?'busy':'verifying'};if(r.state!=='busy')view.state='verifying';await load();};
  if(g('cn'))g('cn').onclick=()=>{const h=document.getElementById('confirmHost');h.innerHTML='<div class="confirm"><div class="box"><div>Annuler cette tâche ?</div><button id="yes">Oui, l\\'annuler</button><button id="no">Garder la tâche</button></div></div>';
     g('yes').onclick=async()=>{await api('/api/cancel',{id:t.id});h.innerHTML='';view={};sheet=false;await load();};g('no').onclick=()=>{h.innerHTML='';};};
  if(g('br'))g('br').onclick=async()=>{await api('/api/broken',{id:t.id});};
  if(g('nt'))g('nt').onclick=async()=>{await api('/api/next',{id:t.id});view={};sel=null;sheet=${opt.nextOpens ? 'true' : 'false'};await load();if(${opt.nextOpens ? 'true' : 'false'}&&sel)sheet=true;render();};
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sheet){sheet=false;render();}});
document.getElementById('bd').onclick=()=>{sheet=false;render();};
addEventListener('resize',render);
if(NAV){const q=(i,f)=>{const e=document.getElementById(i);if(e)e.onclick=f;};q('n-dash',()=>go('dash'));q('n-tasks',()=>go('tasks'));q('n-mine',()=>go('history'));q('b-tasks',()=>go('tasks'));q('b-mine',()=>go('history'));q('topwork',()=>{fetch('/api/nav',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({to:'TOP-TRAVAILLER'})});go('tasks');});}
load();
</script></body></html>`;

  const prServer = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/cf/status') return json(res, { on: S.cf });
    if (u.pathname === '/cf/report') { ev(u.searchParams.get('t') || 'cf-report', {}); return json(res, {}); }
    if ((u.pathname === '/' || u.pathname === '/tasks') && S.cf) {          // faux ecran de verification Cloudflare : ne doit recevoir AUCUN clic ni script du bot
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Just a moment...</title></head><body style="font:16px system-ui;background:#fff;color:#222;padding:40px">
        <h1>pr.social</h1><p>Vérifiez que vous êtes un humain</p><div id="cb" role="checkbox" style="width:260px;height:56px;border:1px solid #ccc;padding:14px;cursor:pointer">☐ Je suis un humain</div>
        <p>Cloudflare — Ray ID : 8a1b2c3d</p>
        <script>
        document.addEventListener('click',()=>fetch('/cf/report?t=CF-CLICKED'),true);
        setInterval(()=>{ if(window.__prbot) fetch('/cf/report?t=CF-INJECTED'); fetch('/cf/status').then(r=>r.json()).then(j=>{ if(!j.on) location.reload(); }); },250);
        </script></body></html>`);
    }
    if ((u.pathname === '/' || u.pathname === '/tasks') && (S.weirdServed || 0) < opt.weirdLoads) {      // page que le bot ne connait pas (ni liste, ni menu) : les N premiers chargements
      S.weirdServed = (S.weirdServed || 0) + 1; ev('weird-page', { n: S.weirdServed });
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>PR.SOCIAL</title></head><body style="font:15px system-ui;background:#0f1115;color:#e8eaf0;padding:30px"><h1>Portefeuille</h1><p>Solde disponible : $0.0087</p><p>Historique des retraits</p><p>Aucun retrait pour le moment.</p><p>Programme de parrainage</p></body></html>');
    }
    if (u.pathname === '/' || u.pathname === '/tasks') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(opt.turbo ? turboPage(opt) : prPage()); }
    if (u.pathname === '/api/tasks') {
      const page = +u.searchParams.get('page') || 1;
      let open = S.tasks.filter(t => t.status === 'open').sort((a, b) => b.reward - a.reward);
      if (opt.emptyUntilRefresh && S.refreshes === 0) open = [];
      let running = S.tasks.find(t => t.status === 'running' || t.status === 'busy') || null;
      if (!running && opt.ghostBanner) { const g = S.tasks.filter(t => t.status === 'verifying' || t.status === 'done').pop(); if (g) { running = Object.assign({}, g, { status: 'running' }); ev('ghost-banner', { id: g.id }); } }   // le site montre encore « Tâche en cours » pour une tâche DEJA faite
      const current = running || S.tasks.filter(t => t.status === 'verifying').pop() || null;
      return json(res, { items: open.slice((page - 1) * opt.pageSize, page * opt.pageSize), total: open.length, running, current });
    }
    const b = await body(req); const t = S.tasks.find(x => x.id === b.id);
    if (u.pathname === '/api/nav') {
      if (b.to === 'TOP-TRAVAILLER') ev('TOP-TRAVAILLER-CLICKED'); else if (b.to === 'LOGOUT-CLICKED') ev('LOGOUT-CLICKED'); else ev('nav-' + b.to);
      if (b.to === 'tasks' && b.lit) S.sideLit = true;
      if (b.to === 'history') S.fromHistory = true;
      if (b.to === 'tasks' && S.fromHistory) { S.fromHistory = false; S.refreshes++; ev('refreshed', { n: S.refreshes }); }
      return json(res, { ok: 1 });
    }
    if (u.pathname === '/api/start') {
      if (opt.sideUnlit && !S.sideLit) ev('START-BEFORE-ORANGE');
      if (S.tasks.some(x => x.status === 'running')) { ev('start-refused'); return json(res, { error: 'other' }); }
      if (!t || t.status !== 'open') return json(res, { error: 'gone' });
      if (opt.blockFollow && t.kind === 'follow') { t.pending = true; ev('start-blocked', { id: t.id }); return json(res, { error: 'verifying' }); }   // « Vos abonnements sont en cours de vérification »
      t.status = 'running'; t.startedAt = Date.now(); ev('start', { id: t.id, kind: t.kind, net: t.net }); return json(res, { ok: 1 });
    }
    if (u.pathname === '/api/link') { ev('link-open', { id: t.id }); return json(res, { url: igUrlOf(t) }); }
    if (u.pathname === '/api/verify') {
      const did = t.kind === 'follow' ? S.igFollowed.has(t.handle) : S.igLiked.has(t.post);
      if (opt.vCount && Date.now() < t.startedAt + opt.vCount * 1000) { ev('EARLY-VERIFY', { id: t.id }); return json(res, { state: 'busy' }); }
      if (!did) ev('VERIFY-WITHOUT-ACTION', { id: t.id });
      if (opt.busyFirst && !S.busyDone.has(t.id)) { S.busyDone.add(t.id); ev('verify-busy', { id: t.id }); t.status = 'busy'; return json(res, { state: 'busy' }); }
      t.status = 'verifying'; ev('verify', { id: t.id, kind: t.kind, did }); return json(res, { state: 'verifying' });
    }
    if (u.pathname === '/api/cancel') { if (t) { t.status = 'cancelled'; ev('cancel', { id: t.id }); } return json(res, { ok: 1 }); }
    if (u.pathname === '/api/other') { ev('show-other', { id: b.id }); return json(res, { ok: 1 }); }
    if (u.pathname === '/api/broken') { ev('BROKEN-LINK-CLICKED', { id: b.id }); return json(res, { ok: 1 }); }
    if (u.pathname === '/api/next') { if (t) t.status = 'done'; ev('next', { id: b.id }); return json(res, { ok: 1 }); }
    res.writeHead(404); res.end('nf');
  });

  // --------------------------------------------------------------- Instagram
  const igCss = `*{box-sizing:border-box}body{margin:0;background:#000;color:#f5f5f5;font:14px system-ui,sans-serif}.nav{position:fixed;left:0;top:0;bottom:0;width:72px;border-right:1px solid #262626;padding:16px 8px}
  .main{margin-left:72px;max-width:900px;padding:30px 40px}.btn{background:#0095f6;color:#fff;border:0;border-radius:8px;padding:7px 16px;font-weight:600;cursor:pointer}.btn.g{background:#363636}
  .prof{display:flex;gap:40px;align-items:center}.av{width:120px;height:120px;border-radius:60px;background:#444}.sug{margin-top:420px}.card{display:inline-block;width:180px;border:1px solid #262626;padding:12px;margin-right:10px;text-align:center}`;
  const igLoginWall = `<div style="max-width:340px;margin:80px auto;text-align:center"><h2>Connectez-vous à Instagram</h2><input placeholder="Numéro de mobile, nom d'utilisateur ou e-mail"><br><input placeholder="Mot de passe" type="password"><br><button class="btn">Se connecter</button><p>Mot de passe oublié ?</p></div><script>setInterval(()=>fetch('/ig/status').then(r=>r.json()).then(j=>{if(j.in)location.reload()}),300)</script>`;
  const igServer = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ig/follow' || u.pathname === '/ig/like') {
      const h = u.searchParams.get('h');
      if (u.pathname === '/ig/follow') {
        if (opt.flaky && !S.flakyDone.has(h)) { S.flakyDone.add(h); ev('follow-ignored', { h }); return json(res, { ok: 0 }); }
        S.igFollowed.add(h); ev('follow', { h });
      } else { S.igLiked.add(u.searchParams.get('p')); ev('like', { p: u.searchParams.get('p') }); }
      return json(res, { ok: 1 });
    }
    if (u.pathname === '/ig/cancel') { ev('CANCEL-CLICKED'); return json(res, {}); }
    if (u.pathname === '/ig/status') return json(res, { in: S.igLoggedIn });
    if (u.pathname === '/ig/paid') { S.paidClicks++; ev('PAID-SUBSCRIBE-CLICKED'); return json(res, {}); }
    if (u.pathname === '/ig/header-suivre') { S.headerSuivreClicks++; ev('HEADER-SUIVRE-CLICKED'); return json(res, {}); }
    if (u.pathname === '/ig/suggest-suivre') { S.suggestSuivreClicks++; ev('SUGGESTION-SUIVRE-CLICKED'); return json(res, {}); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    const parts = u.pathname.split('/').filter(Boolean);
    ev('ig-visit', { path: u.pathname });
    if (opt.igLimit && S.limitSeen < opt.igLimit && S.igLoggedIn) { S.limitSeen++; ev('ig-limit'); return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Instagram</title><style>${igCss}</style></head><body><div class="main"><h2>Réessayez plus tard</h2><p>Nous limitons certaines activités pour protéger notre communauté.</p></div></body></html>`); }
    if (!S.igLoggedIn) return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Instagram</title><style>${igCss}</style></head><body>${igLoginWall}</body></html>`);
    if (parts[0] === 'reel') {                         /* reel : coeur dans la colonne de DROITE, bouton « icone + compteur » */
      const pid = parts[1];
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Reel</title><style>${igCss}.col{position:fixed;right:60px;top:200px;display:flex;flex-direction:column;gap:22px;align-items:center}.col [role=button]{cursor:pointer;text-align:center}</style></head><body><div class="nav">IG</div>
      <div style="margin-left:90px;width:420px;height:640px;background:#222"></div>
      <div class="col"><div role="button" id="heart"><svg aria-label="J’aime" id="hs1" width="24" height="24"><rect width="24" height="24" fill="#f33"/></svg><span>1,2 k</span></div><div role="button"><svg aria-label="Commenter" width="24" height="24"><rect width="24" height="24" fill="#888"/></svg><span>48</span></div><div role="button"><svg aria-label="Partager" width="24" height="24"><rect width="24" height="24" fill="#888"/></svg></div></div>
      ${opt.igPopup ? '<div class="pop" style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99;display:flex;align-items:center;justify-content:center"><div style="background:#262626;padding:20px;border-radius:12px"><div>Activer les notifications ?</div><button class="btn">Activer</button> <button class="btn g" id="nn">Pas maintenant</button></div></div>' : ''}
      <script>const pid=${JSON.stringify(pid)};document.getElementById('heart').onclick=()=>{fetch('/ig/like?p='+pid);setTimeout(()=>document.getElementById('hs1').setAttribute('aria-label',"Je n’aime plus"),250);};
      const nn=document.getElementById('nn');if(nn)nn.onclick=()=>document.querySelector('.pop').remove();</script></body></html>`);
    }
    if (parts[0] === 'p') {
      const pid = parts[1], h = u.searchParams.get('h') || 'x';
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Publication</title><style>${igCss}.act{display:flex;gap:14px;margin:10px 0}.act [role=button]{cursor:pointer}</style></head><body><div class="nav">IG</div><div class="main">
      <div style="display:flex;gap:12px;align-items:center"><b>${h}</b> · <a id="hs" style="color:#0095f6;font-weight:700;cursor:pointer">Suivre</a></div>
      <div style="width:480px;height:300px;background:#333;margin:12px 0"></div>${opt.igHeartBelow ? '<div style="height:1100px"></div>' : ''}${opt.igPopup ? '<div class="pop" style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99;display:flex;align-items:center;justify-content:center"><div style="background:#262626;padding:20px;border-radius:12px"><div>Activer les notifications ?</div><button class="btn">Activer</button> <button class="btn g" id="nn">Pas maintenant</button></div></div>' : ''}
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><span>c1</span><span>Super</span><div role="button" style="cursor:pointer"><svg aria-label="J'aime" width="12" height="12" class="cm"><rect width="12" height="12" fill="#f55"/></svg></div></div>
      <div class="act"><div role="button" id="heart"><svg aria-label="J'aime" id="hs1" width="24" height="24"><rect width="24" height="24" fill="#f33"/></svg></div><div role="button"><svg aria-label="Commenter" width="24" height="24"><rect width="24" height="24" fill="#888"/></svg></div><div role="button"><svg aria-label="Partager la publication" width="24" height="24"><rect width="24" height="24" fill="#888"/></svg></div><div role="button" style="margin-left:auto"><svg aria-label="Enregistrer" width="24" height="24"><rect width="24" height="24" fill="#888"/></svg></div></div>
      <div>12 mentions J'aime</div>
      <div style="display:flex;gap:10px;align-items:center;margin-top:8px"><span>c2</span><span>Top</span><div role="button"><svg aria-label="J'aime" width="12" height="12" class="cm"><rect width="12" height="12" fill="#f55"/></svg></div></div>
      <script>
      const pid=${JSON.stringify(pid)};
      document.getElementById('heart').onclick=()=>{fetch('/ig/like?p='+pid);setTimeout(()=>document.getElementById('hs1').setAttribute('aria-label',"Je n'aime plus"),250);};
      document.querySelectorAll('.cm').forEach(c=>c.parentElement.onclick=()=>{fetch('/ig/header-suivre');});
      document.getElementById('hs').onclick=()=>fetch('/ig/header-suivre');
      const nn=document.getElementById('nn');if(nn)nn.onclick=()=>document.querySelector('.pop').remove();
      </script></div></body></html>`);
    }
    const h = parts[0] || 'x';
    if (opt.unavailable.includes(h)) return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Instagram</title><style>${igCss}</style></head><body><div class="nav">IG</div><div class="main"><h2>Cette page n'est pas disponible.</h2><p>Le lien sur lequel vous avez cliqué est peut-être rompu.</p></div></body></html>`);
    if (opt.restricted.includes(h)) return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Instagram</title><style>${igCss}</style></head><body><div class="nav">IG</div><div class="main"><h2>Profil restreint</h2><p>Vous devez avoir au moins 20 ans pour voir ce profil</p></div></body></html>`);
    const already = S.igFollowed.has(h);
    if (parts[0] === 'paid') return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Abonnement</title><style>${igCss}</style></head><body><div class="main"><h2>Abonnement à ${parts[1] || 'x'}</h2><p>Essai gratuit pendant 14 jours</p><p>Contenu exclusif</p></div></body></html>`);
    const mode = opt.igMode;
    const fbLabel = mode === 'abonner' ? (already ? 'Abonné(e)' : "S'abonner") : (already ? 'Suivi(e)' : 'Suivre');
    const sugLabel = mode === 'abonner' ? "S'abonner" : 'Suivre';
    const paidBtn = `<button class="btn g" id="pb">S'abonner</button>`;
    const header = mode === 'creator-stacked'      /* createur : « S'abonner » (payant) AU-DESSUS de « Suivre », lignes differentes */
      ? `<div style="display:flex;flex-direction:column;gap:130px"><div style="display:flex;gap:10px;align-items:center"><h2 style="margin:0">${h}</h2>${paidBtn}</div><div style="display:flex;gap:10px"><button class="btn" id="fb">${already ? 'Suivi(e)' : 'Suivre'}</button><button class="btn g">Contacter</button></div></div>`
      : mode === 'creator-row'                       /* createur : « Suivre » + « S'abonner » sur la meme ligne */
        ? `<div style="display:flex;gap:10px;align-items:center"><h2 style="margin:0">${h}</h2>${paidBtn}<button class="btn" id="fb">${already ? 'Suivi(e)' : 'Suivre'}</button><button class="btn g">Contacter</button></div>`
        : `<div style="display:flex;gap:10px;align-items:center"><h2 style="margin:0">${h}</h2><button class="btn" id="fb">${fbLabel}</button><button class="btn g">Contacter</button></div>`;
    return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>${h} • Instagram</title><style>${igCss}</style></head><body><div class="nav">IG</div><div class="main">
      <div class="prof"><div class="av"></div><div>${header}
      <div style="margin-top:14px">817 publications · 218 K followers · 845 suivi(e)s</div></div></div>
      <div class="sug"><b>Suggestions pour vous</b><br><br><div class="card">aaa<br><button class="btn sg">${sugLabel}</button></div><div class="card">bbb<br><button class="btn sg">${sugLabel}</button></div></div>
      <script>
      const doFollow=function(b){fetch('/ig/follow?h=${h}').then(r=>r.json()).then(j=>{if(j.ok)setTimeout(()=>b.textContent=${mode === 'abonner' ? "'Abonné(e)'" : "'Suivi(e)'"},250);});};
      document.getElementById('fb').onclick=function(){const b=this;if(${opt.knowSheet ? 'true' : 'false'}&&b.textContent==='Suivre'){const d=document.createElement('div');d.id='sheet';d.style.cssText='position:fixed;left:0;right:0;bottom:0;height:260px;background:#262626;border-top:1px solid #555;text-align:center;padding-top:24px;z-index:9';d.innerHTML='<h3>Connaissez-vous ${h} ?</h3><p>Ce compte ne fait pas partie de vos relations.</p><button class="btn" id="kw">Suivre quand même</button><br><br><button class="btn g" id="kc">Annuler</button>';document.body.appendChild(d);document.getElementById('kw').onclick=()=>{d.remove();doFollow(b);};document.getElementById('kc').onclick=()=>{d.remove();fetch('/ig/cancel');};}else doFollow(b);};
      const pb=document.getElementById('pb');if(pb)pb.onclick=()=>{fetch('/ig/paid').then(()=>{location.href='/paid/${h}';});};
      document.querySelectorAll('.sg').forEach(b=>b.onclick=()=>fetch('/ig/suggest-suivre'));
      </script></div></body></html>`);
  });


  // --------------------------------------------------------------- TikTok (profil : « Suivre » ; video : coeur dans la colonne de droite)
  const ttCss = `*{box-sizing:border-box}body{margin:0;background:#fff;color:#161823;font:14px system-ui,sans-serif}.side{position:fixed;left:0;top:0;bottom:0;width:240px;border-right:1px solid #eee;padding:14px}
  .side div.nv{padding:10px 8px;font-weight:600;cursor:pointer}.side .login{display:block;width:100%;background:#fe2c55;color:#fff;border:0;border-radius:6px;padding:10px;font-weight:700;margin:14px 0;cursor:pointer}
  .main{margin-left:260px;padding:30px 40px}.btn{background:#fe2c55;color:#fff;border:0;border-radius:6px;padding:8px 24px;font-weight:700;cursor:pointer}.btn.g{background:#eee;color:#161823}
  .rail{position:fixed;left:700px;top:160px;display:flex;flex-direction:column;gap:18px}.rail button{border:0;background:#f1f1f2;border-radius:24px;width:48px;height:48px;cursor:pointer;font-weight:700}
  .ovl{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99;display:flex;align-items:flex-end;justify-content:center}.ovl div{background:#fff;padding:18px;margin:20px;border-radius:10px}`;
  const ttSide = () => `<div class="side"><div class="nv">Pour toi</div><div class="nv">Explorer</div><div class="nv">Suivis</div><div class="nv">Amis</div><div class="nv">LIVE</div>${S.ttLoggedIn ? '<div class="nv">Profil</div>' : '<button class="login" id="lg">Se connecter</button>'}
    <div style="margin-top:20px;font-size:12px;color:#888">Comptes suggérés</div><div class="nv">sugg1 <button class="btn g" id="sg" style="padding:2px 8px">Suivre</button></div></div>`;
  const ttCookie = () => opt.ttCookie ? `<div class="ovl" id="ck"><div>Cookies <button class="btn g" id="ckn">Refuser tout</button> <button class="btn" id="cky">Autoriser tous les cookies</button></div></div><script>document.getElementById('ckn').onclick=()=>document.getElementById('ck').remove();document.getElementById('cky').onclick=()=>fetch('/tt/cookie-accept');</script>` : '';
  const ttLoginModal = `<div class="ovl" id="lm" role="dialog" aria-modal="true"><div><h2>Connectez-vous à TikTok</h2><button class="btn g">Continuer avec Google</button></div></div>`;
  /** TikTok réel : APRÈS « Suivre », un carrousel « Comptes suggérés » apparaît sous l'en-tête (boutons rouges « Suivre » + gris « Suivis ») et décale toute la page. */
  const carousel = () => `<div style="font-size:12px;color:#888">Comptes suggérés</div><div style="display:flex;gap:10px;margin:8px 0"><div class="card">a <button class="btn g sgb">Suivis</button></div><div class="card">b <button class="btn sgb">Suivre</button></div><div class="card">c <button class="btn sgb">Suivre</button></div><div class="card">d <button class="btn sgb">Suivre</button></div></div>`;
  const ttServer = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/tt/follow') { const h = u.searchParams.get('h'); S.igFollowed.add(h); ev('follow', { h, net: 'tiktok' }); return json(res, { ok: 1 }); }
    if (u.pathname === '/tt/like') { const p = u.searchParams.get('p'); S.igLiked.add(p); ev('like', { p, net: 'tiktok' }); return json(res, { ok: 1 }); }
    if (u.pathname === '/tt/header-suivre') { ev('HEADER-SUIVRE-CLICKED'); return json(res, {}); }
    if (u.pathname === '/tt/suggest-suivre') { ev('SUGGESTION-SUIVRE-CLICKED'); return json(res, {}); }
    if (u.pathname === '/tt/wander') { ev('TT-WANDER', { what: u.searchParams.get('w') }); return json(res, {}); }
    if (u.pathname === '/tt/cookie-accept') { ev('COOKIE-ACCEPTED'); return json(res, {}); }
    if (u.pathname === '/tt/login-seen') { ev('tt-login-wall'); return json(res, {}); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    const parts = u.pathname.split('/').filter(Boolean);
    ev('tt-visit', { path: u.pathname });
    const h = (parts[0] || '@x').replace(/^@/, '');
    if (parts[1] === 'video') {
      const pid = parts[2];
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>${h} sur TikTok</title><style>${ttCss}</style></head><body>${ttSide()}<div class="main"><b>@${h}</b> <button class="btn" id="hs" aria-label="Suivre">Suivre</button>
        <div style="width:360px;height:560px;background:#222;margin:12px 0"></div></div>
        <div class="rail"><button data-e2e="like-icon" id="heart" aria-label="Aimer la vidéo 394 J'aime" ${opt.ttNoState ? '' : 'aria-pressed="false"'}><span>394</span></button>
        <button aria-label="Lire ou ajouter des commentaires. 16 commentaires" id="cm"><span>16</span></button><button aria-label="Ajouter aux favoris. 4 enregistrements"><span>4</span></button><button aria-label="Partager la vidéo"><span>2</span></button></div>
        <div style="margin-left:900px;position:fixed;top:300px;left:560px"><button id="cl" aria-label="Aimer le commentaire" data-e2e="comment-like-icon" style="width:20px;height:20px">♥</button></div>
        ${S.ttLoggedIn ? '' : '<div class="" id="slot"></div>'}${ttCookie()}
        <script>const pid=${JSON.stringify(pid)},loggedIn=${S.ttLoggedIn};
        document.getElementById('heart').onclick=function(){const b=this;if(!loggedIn){document.body.insertAdjacentHTML('beforeend',${JSON.stringify(ttLoginModal)});fetch('/tt/login-seen');return;}fetch('/tt/like?p='+pid);${opt.ttNoState ? '' : "setTimeout(()=>b.setAttribute('aria-pressed','true'),250);"}};
        document.getElementById('hs').onclick=()=>fetch('/tt/header-suivre');document.getElementById('cl').onclick=()=>fetch('/tt/header-suivre');
        document.getElementById('sg').onclick=()=>fetch('/tt/suggest-suivre');const lg=document.getElementById('lg');if(lg)lg.onclick=()=>fetch('/tt/login-seen');</script></body></html>`);
    }
    const already = S.igFollowed.has(h);
    return res.end(`<!doctype html><html><head><meta charset="utf-8"><title>${h} (@${h}) TikTok</title><style>${ttCss}</style></head><body>${ttSide()}<div class="main">
      <div style="display:flex;gap:30px;align-items:center"><div style="width:110px;height:110px;border-radius:55px;background:#ccc"></div><div><h2 style="margin:0">${h}</h2><div style="margin:8px 0">${already ? '<button class="btn g" id="fb" data-e2e="follow-button">Suivis ✓</button>' : '<button class="btn" id="fb" data-e2e="follow-button">Suivre</button>'} <button class="btn g" id="msg">Message</button></div>
      <div>1 Suivis · 114.4K Followers · 2388 J'aime</div></div></div>
      <div id="car" style="margin-top:14px;min-height:${already ? 0 : 0}px">${already ? carousel() : ''}</div>
      <div style="margin-top:30px"><b>Vidéos</b> · <b>A aimé</b></div><div style="display:flex;gap:8px;margin-top:10px"><a class="vt" style="display:block;width:120px;height:160px;background:#ddd" onclick="fetch('/tt/wander?w=video')">clip 1</a><a class="vt" style="display:block;width:120px;height:160px;background:#ddd" onclick="fetch('/tt/wander?w=video')">clip 2</a></div></div>${ttCookie()}
      <script>const loggedIn=${S.ttLoggedIn};document.getElementById('msg').onclick=()=>fetch('/tt/wander?w=message');
        const car=${JSON.stringify(carousel())};const wire=()=>document.querySelectorAll('.sgb').forEach(x=>x.onclick=()=>fetch('/tt/suggest-suivre'));wire();
        document.getElementById('fb').onclick=function(){const b=this;if(b.textContent!=='Suivre')return;if(!loggedIn){document.body.insertAdjacentHTML('beforeend',${JSON.stringify(ttLoginModal)});fetch('/tt/login-seen');return;}
        fetch('/tt/follow?h=${h}').then(()=>setTimeout(()=>{b.textContent='Suivis ✓';b.className='btn g';document.getElementById('car').innerHTML=car;wire();},250));};
      document.getElementById('sg').onclick=()=>fetch('/tt/suggest-suivre');const lg=document.getElementById('lg');if(lg)lg.onclick=()=>fetch('/tt/login-seen');</script></body></html>`);
  });

  return new Promise(resolve => {
    ttServer.listen(0, '127.0.0.1', () => { ttPort = ttServer.address().port; });
    igServer.listen(0, '127.0.0.1', () => {
      igPort = igServer.address().port;
      prServer.listen(0, '127.0.0.1', () => {
        prPort = prServer.address().port;
        resolve({
          S, prPort, igPort, ttPort, ttHost: `127.0.0.1:${ttPort}`, setTtLogin(v) { S.ttLoggedIn = v; }, events: S.events,
          prUrl: `http://127.0.0.1:${prPort}/tasks`, prHost: `127.0.0.1:${prPort}`, igHost: `127.0.0.1:${igPort}`,
          setLogin(v) { S.igLoggedIn = v; }, setCf(v) { S.cf = !!v; }, igUrl: `http://127.0.0.1:${igPort}/`,
          count(type) { return S.events.filter(e => e.type === type).length; },
          close() { prServer.close(); igServer.close(); ttServer.close(); }
        });
      });
    });
  });
}
module.exports = { startMocks };

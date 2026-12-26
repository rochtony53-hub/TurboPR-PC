/* Faux TurboAbonnés (page « Tâches ») pour les tests : mise en page d'apres les captures d'ecran du client (app.turboabonnes.com/tasks).
 * ATTENTION : ce n'est PAS le vrai site. Memes routes d'API que le faux PR.SOCIAL (tests/mock/servers.js). */
'use strict';

function turboPage(opt) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TurboAbonnés — Tâches</title>
<style>
*{box-sizing:border-box} body{margin:0;font:14px system-ui,sans-serif;background:#12141c;color:#e8eaf0;height:100vh;overflow:hidden}
.app{display:flex;height:100vh}
.side{width:210px;background:#171a24;border-right:1px solid #262b3a;padding:14px 10px;display:flex;flex-direction:column}
.side .logo{font-weight:800;margin:0 8px 14px}
.side .head{color:#7d84a0;font-size:11px;letter-spacing:.08em;padding:6px 10px;margin-top:6px}
.side .it{display:block;position:relative;padding:9px 12px;border-radius:8px;color:#b9bfd6;cursor:pointer;margin:1px 0;text-decoration:none}
.side .it:hover{color:#fff}
.side .it.s{background:#262a3b;color:#fff}
.side .it.s::before{content:"";position:absolute;left:0;top:7px;bottom:7px;width:3px;border-radius:2px;background:#7c5cfc}
.side .sp{flex:1}
.mid{flex:1;min-width:0;overflow:auto;padding:16px}
.cards{display:flex;gap:12px;margin-bottom:14px}.cards div{background:#1b1f2c;border:1px solid #262b3a;border-radius:12px;padding:10px 14px;flex:1}
.chips{display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap}
.chip{background:#1b1f2c;border:1px solid #2c3246;border-radius:999px;padding:6px 12px;cursor:pointer;color:#cfd3e6}
.chip.on{background:#2d2650;border-color:#7c5cfc}
.filters{display:flex;gap:18px;margin:8px 0 12px;color:#8e95b0}
.trow{display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;background:#1b1f2c;border:1px solid #262b3a;border-radius:12px;padding:14px;margin-bottom:10px;height:70px;color:inherit;font:inherit;cursor:pointer}
.trow.sel{border-color:#7c5cfc}
.trow .t{font-weight:700;display:block}.trow small{color:#8e95b0}
.trow .p{font-weight:700;color:#8be28b}
.pager{display:flex;align-items:center;justify-content:center;gap:14px;padding:12px;color:#8e95b0}
.pager button{background:#262a3b;border:0;color:#fff;border-radius:8px;width:34px;height:34px;cursor:pointer}
.lnk{display:block;text-align:center;color:#a99bff;cursor:pointer;margin:8px 0}
.detail{width:390px;background:#171a24;border-left:1px solid #262b3a;padding:16px;overflow-y:auto;height:100vh}
.detail h2{margin:0 0 8px;font-size:18px}
.stats{display:flex;gap:16px;margin:8px 0 12px}.stats small{display:block;color:#7d84a0;font-size:11px;letter-spacing:.06em}
.step{border:1px solid #2b3144;border-radius:12px;padding:12px;margin-bottom:10px}.step b{display:block}.step span{color:#8e95b0}
.go{width:100%;background:#7c5cfc;color:#fff;border:0;border-radius:12px;padding:14px;font-weight:700;font-size:15px;cursor:pointer}
.badge{display:inline-block;background:#3b2f78;color:#d9d0ff;border-radius:999px;padding:3px 10px;font-size:12px}
.lrow{display:flex;align-items:center;gap:10px;border:1px solid #3a4162;border-radius:12px;padding:10px 12px;margin:10px 0;background:#1b2036}
.lrow .lt{flex:1;color:#cfd3e6;cursor:default}
.lrow .ico{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:#262a3b;cursor:pointer}
.lrow button{background:#262a3b;border:0;color:#fff;border-radius:8px;padding:6px 10px;cursor:pointer}
.links{display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:12px}.links a{color:#8e95b0;cursor:pointer;text-decoration:underline}
.ov{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99;display:flex;align-items:center;justify-content:center}.ov .bx{background:#222;padding:18px;border-radius:14px;width:320px}
.ov button{margin:8px 8px 0 0;padding:8px 12px;border-radius:8px;border:0;cursor:pointer}
.confirm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:50;background:rgba(0,0,0,.5)}
.confirm .box{background:#1f2430;padding:18px;border-radius:14px;width:300px}.confirm button{margin:8px 8px 0 0;padding:8px 12px;border-radius:8px;border:0;cursor:pointer}
</style></head><body>
<div class="app">
  <div class="side">
    <div class="logo">TurboAbonnés</div>
    <div class="head" id="gagner">Gagner</div>
    <a class="it" id="n-vues">Vues rémunérées</a>
    <a class="it" id="n-tasks">Tâches</a>
    <a class="it" id="n-mine">Mes tâches</a>
    <a class="it" id="n-prem">Premium</a>
    <a class="it" id="n-rew">Récompenses</a>
    <a class="it" id="n-top">Top Membres</a>
    <div class="sp"></div>
    <a class="it" id="n-theme">Thème sombre</a><a class="it" id="n-lang">Français</a><a class="it" id="n-logout">Déconnexion</a>
  </div>
  <div class="mid" id="mid"></div>
  <div class="detail" id="detail"></div>
</div>
<div id="host"></div>
${opt.igPopup ? '' : ''}
<script>
const ME='me_user', PS=${opt.pageSize};
let page=1,data={items:[],total:0,running:null},sel=null,view={},cur=${JSON.stringify(opt.startView === 'tasks' ? 'tasks' : opt.startView === 'history' ? 'mine' : 'vues')},filt='all',lit=${opt.sideUnlit ? 'false' : 'true'};
const $=s=>document.querySelector(s);
const eur=n=>n.toFixed(4).replace('.',',')+' €';
const NET={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',x:'X'};const TRUNC=${opt.turboTrunc?'true':'false'},NOTITLE=${opt.turboNoTitle?'true':'false'},PBLANK=${opt.pagerBlank?'true':'false'},TALL=${opt.turboTall?'true':'false'};
const title=t=>(t.kind==='follow'?"S'abonner":t.kind==='like'?'Liker':'Commenter')+' sur '+NET[t.net];
const rtitle=t=>TRUNC&&t.net==='instagram'?(t.kind==='follow'?"S'abonner":t.kind==='like'?'Liker':'Commenter')+' sur Inst…':title(t);
const subl=t=>(t.kind==='follow'?'Profil':t.kind==='like'?'Publication Instagram':'Publication')+' · '+t.places+' restantes';
async function api(p,b){const r=await fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b||{})});return r.json();}
function paintSide(){
  const m={vues:'n-vues',tasks:'n-tasks',mine:'n-mine'};
  ['n-vues','n-tasks','n-mine','n-prem','n-rew','n-top'].forEach(i=>{const e=document.getElementById(i);e.classList.toggle('s',${opt.sideNever ? 'false' : 'm[cur]===i&&(i!=="n-tasks"||lit)'});});
}
function go(v){cur=v;if(PBLANK&&v==='tasks')page=1;if(v==='tasks')lit=true;api('/api/nav',{to:v==='mine'?'history':v,lit:lit&&v==='tasks'});if(v==='tasks'){view={};load();}else render();}
async function load(){const r=await fetch('/api/tasks?page='+page);data=await r.json();const all=data.items.concat(data.current?[data.current]:[]);if(sel&&!all.find(x=>x.id===sel))sel=null;render();}
function render(){
  paintSide();
  if(cur==='vues'){$('#mid').innerHTML='<h2>Vues rémunérées</h2><div class="step"><b>Regardez des vidéos</b><span>Bientôt de nouvelles vidéos.</span></div>';$('#detail').innerHTML='';return;}
  if(cur==='mine'){$('#mid').innerHTML='<h2>Mes tâches</h2><div class="chips"><span class="chip on">Toutes</span><span class="chip">En vérification</span><span class="chip">Validées</span></div><div class="step"><b>S\\'abonner sur Instagram</b><span>Validée · 0,0022 €</span></div><div class="step"><b>Liker sur Instagram</b><span>En vérification · 0,0009 €</span></div>';$('#detail').innerHTML='';return;}
  const rows=data.items.filter(t=>filt==='all'||t.net===filt).map(t=>'<button class="trow'+(t.id===sel?' sel':'')+'" data-id="'+t.id+'"><span><span class="t">'+rtitle(t)+'</span><small>'+subl(t)+'</small></span><span class="p">'+eur(t.reward)+'</span></button>').join('');
  const from=(page-1)*PS+1,to=Math.min(page*PS,data.total);
  const HD=TALL?'<div class="step" style="background:#222;margin:-16px -16px 16px"><b>INVITÉ · Tu es invité à postuler aux tâches premium</b></div><div class="step"><b>NOUVELLE</b><span>Explication du délai de paiement</span></div><h1 style="margin:10px 0">Tâches</h1><div class="cards"><div><b>0 / 350</b><br>aujourd\\'hui</div><div><b>0,0000 €</b><br>en vérification</div><div><b>'+data.total+'</b><br>ouvertes</div></div><div class="step"><b>50 abonnés : prêt</b><span>Touche pour en profiter</span></div><div style="height:140px"></div>':'';
  const LST=TALL?'<div style="margin:14px 0"><b>Tous les réseaux</b> · '+data.total+' tâches</div>':'';
  $('#mid').innerHTML=HD+'<div class="cards"><div><small>SOLDE</small><br><b>0,0420 €</b></div><div><small>AUJOURD\\'HUI</small><br><b>0,0029 €</b></div><div><small>TÂCHES</small><br><b>'+data.total+'</b></div></div>'+
   '<div class="chips"><span class="chip '+(filt==='all'?'on':'')+'" data-f="all">Tout '+data.total+'</span><span class="chip '+(filt==='instagram'?'on':'')+'" data-f="instagram">Instagram '+data.total+'</span><span class="chip" data-f="tiktok">TikTok · lien</span><span class="chip">YouTube · lien</span><span class="chip">Facebook · lien</span></div>'+
   '<div class="filters"><span>Type Tous les types</span><span>Trier Meilleure récompense</span></div>'+
   LST+(data.items.length?rows:'<div style="padding:20px;color:#8e95b0">Aucune tâche pour le moment. Reviens bientôt.</div>')+
   '<div class="pager"><button aria-label="Page précédente" id="pv">‹</button><span>'+(data.total?from+'–'+to+' sur '+data.total:'0')+'</span><button aria-label="Page suivante" id="nx">›</button></div><a class="lnk" id="mt2">Mes tâches et vérifications</a>';
  document.querySelectorAll('.trow').forEach(r=>r.onclick=()=>{sel=+r.dataset.id;view={};render();});
  document.querySelectorAll('.chip[data-f]').forEach(c=>c.onclick=()=>{filt=c.dataset.f;render();});
  $('#pv').onclick=()=>{if(page>1){page--;load();}};$('#nx').onclick=()=>{if(page*PS<data.total){page++;if(PBLANK){$('#mid').innerHTML='<div style="padding:30px">Chargement…</div>';$('#detail').innerHTML='';setTimeout(load,600);}else load();}};
  $('#mt2').onclick=()=>go('mine');
  renderDetail();
}
function renderDetail(){
  const d=$('#detail');const t=data.items.concat(data.current?[data.current]:[]).find(x=>x.id===sel);
  if(!t){d.innerHTML='<div class="step"><b>Choisis une tâche dans la liste…</b><span>Les détails apparaissent ici.</span></div>';return;}
  const noun=t.kind==='follow'?'abonnement':'like';
  const st=view.state||t.status;
  let h='<h2>'+(NOTITLE?'Détails':title(t))+'</h2>';
  h+='<div class="stats"><div><small>RÉCOMPENSE</small>'+eur(t.reward)+'</div><div><small>COMPTE</small><b>@'+ME+'</b></div><div><small>PLACES RESTANTES</small>'+t.places+'</div></div>';
  if(st==='open'){
    h+='<div class="step"><b>'+(t.kind==='follow'?'Ouvre le profil et abonne-toi':'Ouvre la publication et like-la')+'</b><span>Le lien apparaît dès que tu commences.</span></div>';
    h+='<div class="step"><b>Confirme ton '+noun+'</b><span>Pas de capture d\\'écran nécessaire.</span></div>';
    h+='<div style="height:560px"></div><button class="go" id="go">Commencer · '+eur(t.reward)+'</button>';
  } else if(st==='running'||st==='busy'){
    h+='<div><span class="badge">En cours · 13:49</span></div><h2 style="margin-top:10px">@'+t.handle+'</h2><div>Depuis le compte <b>@'+ME+'</b></div><div style="color:#7d84a0">Commencée 14:46</div>';
    h+='<div class="lrow"><span class="lt">instagram.com/'+(t.kind==='like'?'p/'+t.post:t.handle).slice(0,8)+'…</span><a class="ico" id="op" href="#"><svg width="16" height="16"><rect width="12" height="12" fill="#9ab"/></svg></a><button id="cp">Copier</button></div>';
    h+='<div style="height:520px"></div>';
    if(st==='busy')h+='<div class="step">Le service de vérification est occupé. Réessayez dans un instant.</div>';
    h+='<button class="go" id="vf">'+(st==='busy'?'Revérifier':'Vérifier mon '+noun)+'</button>';
    h+='<div class="links"><a id="cn">Annuler la tâche</a><a id="br">Le lien ne marche pas</a></div>';
  } else if(st==='verifying'){
    h+='<div class="step"><b>C\\'est noté, on vérifie bientôt</b><span>Tu seras payé après validation.</span></div><button class="go" id="nt">Tâche suivante →</button><div class="links"><a id="mt">Ouvrir Mes tâches</a></div>';
  }
  d.innerHTML=h;
  const g=id=>document.getElementById(id);
  if(g('go'))g('go').onclick=async()=>{const r=await api('/api/start',{id:t.id});view={};await load();};
  if(g('op'))g('op').onclick=async e=>{e.preventDefault();const r=await api('/api/link',{id:t.id});window.open(r.url,'_blank');};
  if(g('cp'))g('cp').onclick=async()=>{const r=await api('/api/link',{id:t.id});try{await navigator.clipboard.writeText(r.url);}catch(e){}};
  if(g('vf'))g('vf').onclick=async()=>{const r=await api('/api/verify',{id:t.id});view={state:r.state==='busy'?'busy':'verifying'};await load();};
  if(g('cn'))g('cn').onclick=()=>{const hh=$('#host');hh.innerHTML='<div class="confirm"><div class="box"><div>Annuler cette tâche ?</div><button id="yes">Oui, l\\'annuler</button><button id="no">Garder la tâche</button></div></div>';
     g('yes').onclick=async()=>{await api('/api/cancel',{id:t.id});hh.innerHTML='';view={};sel=null;await load();};g('no').onclick=()=>{hh.innerHTML='';};};
  if(g('br'))g('br').onclick=async()=>{await api('/api/broken',{id:t.id});};
  if(g('nt'))g('nt').onclick=async()=>{await api('/api/next',{id:t.id});view={};sel=null;await load();};
  if(g('mt'))g('mt').onclick=()=>go('mine');
}
[['n-vues','vues'],['n-tasks','tasks'],['n-mine','mine']].forEach(([i,v])=>document.getElementById(i).onclick=()=>go(v));
document.getElementById('n-logout').onclick=()=>api('/api/nav',{to:'LOGOUT-CLICKED'});
load();
</script></body></html>`;
}
module.exports = { turboPage };

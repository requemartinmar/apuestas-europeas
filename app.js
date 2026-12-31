/* ===== DATOS DE EJEMPLO (sustituye este objeto por datos de Supabase). ===== */
const DATA={demo:true,season:'2026/27',accuracy:73.8,
 teams:{RMA:['Real Madrid','#ece6d2','#18233c'],SEV:['Sevilla','#d8232a'],MCI:['Man. City','#6cabdd','#10243d'],EVE:['Everton','#1b4aa3'],FCB:['Bayern Múnich','#dc052d'],RBL:['Leipzig','#c3161c'],INT:['Inter','#0a2a6b'],NAP:['Napoli','#12a0d7'],BAR:['Barcelona','#a50044'],VIL:['Villarreal','#f5d300','#2a2400'],OSA:['Osasuna','#c8102e']},
 dates:[['Ayer'],['Hoy','21 Dic'],['Mañana','22 Dic']],activeDate:1,
 featured:[['LaLiga · Jornada 18','16:15','RMA','SEV','flame','Alta expectación','f'],['Premier League · Jornada 18','16:00','MCI','EVE','star','Partido clave',''],['Bundesliga · Jornada 15','17:30','FCB','RBL','trophy','Duelo top','t'],['Serie A · Jornada 16','18:00','INT','NAP','star','Gran partido','']],
 match:{lg:'LaLiga · Jornada 18',when:'Hoy, 21 Dic · 16:15',home:{id:'RMA',form:'GGEGG',pos:'2º',pts:36,streak:'5 G seguidos'},away:{id:'SEV',form:'EPGEG',pos:'13º',pts:19,streak:'2 E, 1 P'},score:'2 - 0',xg:'2.1 – 0.7'},
 pred:{p1:68.4,px:19.2,p2:12.4,o15:82.1,o25:58.7,btts:52.3,conf:'Alta'},
 keys:['Real Madrid llega en gran forma (5 victorias seguidas).','Sevilla ha marcado solo 1.0 goles de media.','Alta probabilidad de victoria local (68.4%).','Más de 1.5 goles: 82.1%'],
 odds:[['Bet365',1.25,6.5,11],['Betfair',1.28,6.2,10.5],['Bwin',1.27,6.25,10]],
 recent:{RMA:[2.4,15.8,6.9,6.1,2.2],SEV:[1.0,10.2,3.7,4.1,3.1]},metrics:['Goles','Tiros','T. puerta','Córners','Tarjetas'],
 table:{name:'LaLiga',rows:[[1,'BAR',17,40,'GGGGG'],[2,'RMA',17,36,'GGGGG'],[3,'VIL',17,34,'GEPGG']]},
 scorers:[[1,'Lewandowski','BAR',19],[2,'Mbappé','RMA',16],[3,'Ante Budimir','OSA',14]],
 model:{brier:.196,logloss:.99,n:629,series:[40,46,44,52,50,58,55,64,60,70,66,74]}};
/* ===== utilidades ===== */
const P={home:'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',trophy:'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',trend:'M3 17l6-6 4 4 8-8M15 7h6v6',bars:'M5 21V10M12 21V4M19 21v-8',globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',star:'M12 2l3 7 7 .6-5.3 4.7 1.6 7.2-6.3-3.7-6.3 3.7 1.6-7.2L2 9.6 9 9z',hist:'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',info:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 11v6M12 7.5h.01',cal:'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18M8 2v4M16 2v4',bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',user:'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',check:'M5 12l5 5 9-10',shield:'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5',flame:'M12 2s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8z',bulb:'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z',chart:'M4 20V10M10 20V4M16 20v-7M22 20H2',ball:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8l4 3-1.5 5h-5L8 11z'};
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic=(n,c='')=>`<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]||P.ball}"/></svg>`;
const f=(n,d=1)=>Number(n??0).toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d});
const T=id=>DATA.teams[id]||[id,'#556'];
const cr=(id,s=32)=>{const t=T(id);return `<span class="cr" style="--c:${t[1]};--t:${t[2]||'#fff'};--s:${s}px" title="${e(t[0])}">${e(id.slice(0,3))}</span>`};
const frm=(s='',c='')=>`<span class="${c}">${[...s].map(x=>`<span class="fb ${x}">${x}</span>`).join('')}</span>`;
const bar=p=>`<div class="bar" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p}%"></i></div>`;
const spark=(s,w=130,h=46)=>{const mx=Math.max(...s),mn=Math.min(...s),pts=s.map((v,i)=>[i*w/Math.max(1,s.length-1),h-4-(v-mn)/(mx-mn||1)*(h-8)]);return `<div class="spwrap"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="M${pts.map(p=>p.join(',')).join('L')}" fill="none" stroke="#58e068" stroke-width="2.4" stroke-linejoin="round"/></svg><div class="ends"><span>${f(s[0],0)}%</span><span>${f(s[s.length-1],0)}%</span></div></div>`};
const $=id=>document.getElementById(id);
/* ===== render ===== */
const D=DATA,m=D.match,p=D.pred;
['search','bell','user','star'].forEach(k=>{const el=$('i-'+k);if(el)el.innerHTML=ic(k)});
$('demo').hidden=!D.demo;
const NAV=[['home','Inicio'],['trophy','Partidos'],['trend','Predicciones'],['bars','Estadísticas'],['globe','Ligas'],['star','Goleadores'],['hist','Histórico'],['info','Sobre CANCHA']];
$('nav').innerHTML=NAV.map((n,i)=>`<button type="button"${i?'':' class="on" aria-current="page"'}>${ic(n[0])}${n[1]}</button>`).join('');
$('nav').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;$('nav').querySelectorAll('button').forEach(x=>{x.classList.remove('on');x.removeAttribute('aria-current')});b.classList.add('on');b.setAttribute('aria-current','page')});
$('gacc').innerHTML=`<div style="display:flex;gap:10px;align-items:center;color:var(--g)">${ic('trend')}<span style="color:#dbe6fb">Precisión global</span></div><b>${f(D.accuracy)}%</b><small>en ${e(D.season)}</small>${spark(D.model.series,150,34)}`;
$('tabs').innerHTML=D.dates.map((d,i)=>`<button type="button" class="tab${i===D.activeDate?' on':''}" aria-pressed="${i===D.activeDate}">${ic('cal')}<span>${e(d[0])}${d[1]?`<small>${e(d[1])}</small>`:''}</span></button>`).join('');
$('tabs').addEventListener('click',ev=>{const b=ev.target.closest('.tab');if(!b)return;$('tabs').querySelectorAll('.tab').forEach(x=>{x.classList.remove('on');x.setAttribute('aria-pressed','false')});b.classList.add('on');b.setAttribute('aria-pressed','true')});

const side=(s,c='')=>`<div class="tm ${c}">${cr(s.id,84)}<div><h4>${e(T(s.id)[0])}</h4>${frm(s.form,'frm')}</div></div>`;
const blk=id=>{const vals=D.recent[id]||[0,0,0,0,0];return `<div><h4>${cr(id,24)}${e(T(id)[0])}</h4><div class="met">${D.metrics.map((k,i)=>`<div><small>${e(k)}</small><b>${f(vals[i])}</b></div>`).join('')}</div></div>`;};
const row=(l,v)=>`<div class="pr"><div class="t"><span>${l}</span><span>${f(v)}%</span></div>${bar(v)}</div>`;

function renderMatch(homeId,awayId,lg,when){
  const h=homeId===m.home.id?m.home:{id:homeId,form:'GGEGP',pos:'—',pts:'—',streak:'—'};
  const a=awayId===m.away.id?m.away:{id:awayId,form:'EGPGE',pos:'—',pts:'—',streak:'—'};
  const isDefault=homeId===m.home.id&&awayId===m.away.id;
  $('match').innerHTML=`<div class="mh"><span>${ic('ball')} ${e(lg||m.lg)}</span><span>● ${e(when||m.when)}</span></div><div class="vs">${side(h)}<span class="vsx">VS</span>${side(a,'r')}</div><div class="mi"><div class="l">Clasificación<b>${e(h.pos)} · ${e(h.pts)} pts</b>Racha<b style="margin:0">${e(h.streak)}</b></div><div class="sc"><small style="color:#fff;font-weight:600">Marcador probable</small><b>${e(isDefault?m.score:'—')}</b><small>xG: ${e(isDefault?m.xg:'—')}</small></div><div class="l r">Clasificación<b>${e(a.pos)} · ${e(a.pts)} pts</b>Racha<b style="margin:0">${e(a.streak)}</b></div></div>`;
  $('recent').innerHTML=`<h3>${ic('bars')}Estadísticas recientes (últimos 5 partidos) <span class="unit">· media por partido</span></h3><div class="rs">${blk(h.id)}${blk(a.id)}</div>`;
}

function renderFeat(filter=''){
  const entries=D.featured.map((x,idx)=>({x,idx})).filter(({x})=>{
    const hay=(x[0]+' '+T(x[2])[0]+' '+T(x[3])[0]).toLowerCase();
    return hay.includes(filter.toLowerCase());
  });
  $('feat').innerHTML=entries.length?entries.map(({x,idx},i)=>`<button type="button" class="fc${i===0?' sel':''}" data-idx="${idx}"><div class="fm"><span>${e(x[0])}</span><span>${e(x[1])}</span></div><div class="fv">${cr(x[2],46)}<span>VS</span>${cr(x[3],46)}</div><div class="fn">${e(T(x[2])[0])} – ${e(T(x[3])[0])}</div><div class="pill ${x[6]}">${ic(x[4])}${e(x[5])}</div></button>`).join(''):`<p class="hint">Sin resultados para "${e(filter)}".</p>`;
  const first=entries[0]?.x;
  if(first)renderMatch(first[2],first[3],first[0],`${D.dates[D.activeDate]?.[0]||'Hoy'} · ${first[1]}`);
}

$('feat').addEventListener('click',ev=>{
  const b=ev.target.closest('.fc');if(!b)return;
  $('feat').querySelectorAll('.fc').forEach(x=>x.classList.remove('sel'));
  b.classList.add('sel');
  const x=D.featured[Number(b.dataset.idx)];
  if(x)renderMatch(x[2],x[3],x[0],`${D.dates[D.activeDate]?.[0]||'Hoy'} · ${x[1]}`);
});

renderFeat();
const q=$('q')||document.querySelector('.search input');
if(q)q.addEventListener('input',ev=>renderFeat(ev.target.value));

$('pred').innerHTML=`<h3>${ic('chart')}Predicciones CANCHA</h3><div class="x3"><div class="o"><small>1 · Local</small><b>${f(p.p1)}%</b>${bar(p.p1)}</div><div class="o"><small>X · Empate</small><b>${f(p.px)}%</b>${bar(p.px)}</div><div class="o"><small>2 · Visitante</small><b>${f(p.p2)}%</b>${bar(p.p2)}</div></div>${row('+1,5 goles',p.o15)}${row('+2,5 goles',p.o25)}${row('Ambos marcan',p.btts)}<div class="cf">${ic('shield')}Confianza: ${e(p.conf)}</div>`;
$('keys').innerHTML=`<h3 style="color:#fff">${ic('bulb')}Claves del partido</h3><ul class="ck">${D.keys.map(k=>`<li>${ic('check')}<span>${e(k)}</span></li>`).join('')}</ul>`;
$('odds').innerHTML=`<h3>${ic('bars')}Cuotas de mercado</h3><div class="tw"><table class="od"><tbody>${D.odds.map(o=>`<tr><td>${e(o[0])}</td><td>${f(o[1],2)}</td><td>${f(o[2],2)}</td><td>${f(o[3],2)}</td></tr>`).join('')}</tbody></table></div><a class="link" href="#">Ver más cuotas →</a>`;
$('table').innerHTML=`<h3>${ic('ball')}Tabla de ${e(D.table.name)}<a href="#">Ver clasificación →</a></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>Pts</th><th>Forma</th></tr></thead><tbody>${D.table.rows.map(r=>`<tr><td>${r[0]}</td><td><span class="nm">${cr(r[1],22)}${e(T(r[1])[0])}</span></td><td>${r[2]}</td><td><b>${r[3]}</b></td><td>${frm(r[4],'mf')}</td></tr>`).join('')}</tbody></table></div>`;
$('scorers').innerHTML=`<h3>${ic('ball')}Top Goleadores<a href="#">Ver todos →</a></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Jugador</th><th style="text-align:left">Equipo</th><th>G</th></tr></thead><tbody>${D.scorers.map(r=>`<tr><td>${r[0]}</td><td><span class="nm">${ic('user')}${e(r[1])}</span></td><td style="text-align:left"><span class="nm">${cr(r[2],22)}${e(T(r[2])[0])}</span></td><td><b>${r[3]}</b></td></tr>`).join('')}</tbody></table></div>`;
$('perf').innerHTML=`<h3>${ic('trend')}Rendimiento del modelo</h3><div class="pf"><div><div class="big">${f(D.accuracy)}%</div><div style="margin-top:6px">Acierto en ${e(D.season)}</div></div>${spark(D.model.series,110,60)}<ul><li>${ic('check')}Brier 1X2: ${f(D.model.brier,3)}</li><li>${ic('check')}Log Loss: ${f(D.model.logloss,2)}</li><li>${ic('check')}Muestras: ${f(D.model.n,0)}</li></ul></div>`;

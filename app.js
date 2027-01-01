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

async function loadCanchaData(){
 const url='https://ieqwkcznmbvewtavbpbn.supabase.co';
 const key='sb_publishable_b1DCBTU0VrJz0pAY4Gx3lg_2mpCB-ev';
 const client=window.supabase.createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const now=new Date(), end=new Date(now.getTime()+7*86400000);
 const iso=x=>x.toISOString();
 const [fixturesRes,teamsRes,compsRes,histRes,standRes]=await Promise.all([
  client.from('partidos').select('id,competid_id,temporada,jornada,fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado').gte('fecha_utc',iso(new Date(now.getTime()-86400000))).lt('fecha_utc',iso(end)).order('fecha_utc').limit(250),
  client.from('equipos').select('id,nombre,nombre_corto,escudo_url').limit(500),
  client.from('competiciones').select('id,nombre,pais,temporada_actual,activo').eq('activo',true).limit(100),
  client.from('historical_matches').select('league_code,season,match_date,home_team,away_team,home_goals,away_goals,home_shots,away_shots,home_shots_on_target,away_shots_on_target,home_corners,away_corners,home_yellow,away_yellow,home_red,away_red').order('match_date',{ascending:false}).limit(5000),
  client.from('partidos').select('id,competid_id,temporada,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado').eq('temporada','2026/27').eq('estado','FINISHED').not('goles_local','is',null).limit(2000)
 ]);
 for(const r of [fixturesRes,teamsRes,compsRes,histRes,standRes])if(r.error)throw r.error;
 const fixtures=fixturesRes.data||[], teams=teamsRes.data||[], comps=compsRes.data||[], history=histRes.data||[], finished=standRes.data||[];
 const teamById=new Map(teams.map(t=>[String(t.id),t])), compById=new Map(comps.map(c=>[String(c.id),c]));
 if(!fixtures.length)throw new Error('No hay partidos próximos guardados en Supabase.');
 const ids=fixtures.map(x=>x.id);
 const [snapRes,oddsRes,eventsRes]=await Promise.all([
  client.from('cancha_prediction_snapshots').select('match_id,prediction_payload,model_version,status,captured_at').in('match_id',ids).order('captured_at',{ascending:false}).limit(500),
  client.from('cuotas_mercado').select('partido_id,casa_apuestas,mercado,seleccion,cuota,hora_captura').in('partido_id',ids).order('hora_captura',{ascending:false}).limit(1000),
  client.from('partido_eventos').select('partido_id,jugador,equipo,tipo').limit(2000)
 ]);
 for(const r of [snapRes,oddsRes,eventsRes])if(r.error)throw r.error;
 const snapshots=new Map();for(const s of snapRes.data||[])if(!snapshots.has(String(s.match_id)))snapshots.set(String(s.match_id),s);
 const odds=oddsRes.data||[],events=eventsRes.data||[];
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(fc|cf|afc|club|football|de|del|the)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
 const leagueCode={'39':'E0','140':'SP1','78':'D1','135':'I1','61':'F1','2':'CL'};
 const teamCodes=new Map(teams.map(t=>[String(t.id),'T'+t.id]));
 const teamData={};for(const t of teams)teamData['T'+t.id]=[t.nombre_corto||t.nombre,'#35506f','#fff'];
 const dateFmt=new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'Europe/Madrid'});
 const timeFmt=new Intl.DateTimeFormat('es-ES',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'});
 const byTeam=(teamName,compId,kickoff)=>history.filter(h=>h.league_code===leagueCode[String(compId)]&&new Date(h.match_date+'T23:59:59')<new Date(kickoff)&&[norm(h.home_team),norm(h.away_team)].includes(norm(teamName))).slice(0,5);
 const recentFor=(team,compId,kickoff)=>{
  const rows=byTeam(team.nombre,compId,kickoff);if(!rows.length)return {form:'',pos:'—',pts:'—',streak:'Sin histórico',values:[null,null,null,null,null]};
  let vals=[0,0,0,0,0],form='';
  for(const h of rows){const home=norm(h.home_team)===norm(team.nombre);const gf=home?h.home_goals:h.away_goals,ga=home?h.away_goals:h.home_goals;form+=(gf>ga?'G':gf===ga?'E':'P');vals[0]+=Number(gf||0);vals[1]+=Number(home?h.home_shots:h.away_shots)||0;vals[2]+=Number(home?h.home_shots_on_target:h.away_shots_on_target)||0;vals[3]+=Number(home?h.home_corners:h.away_corners)||0;vals[4]+=(Number(home?h.home_yellow:h.away_yellow)||0)+(Number(home?h.home_red:h.away_red)||0);}
  return {form,pos:'—',pts:'—',streak:rows.length+' partidos analizados',values:vals.map(v=>v/rows.length)};
 };
 const fixtureInfo=fixtures.map(f=>{
  const h=teamById.get(String(f.equipo_local_id)),a=teamById.get(String(f.equipo_visitante_id)),c=compById.get(String(f.competid_id));
  if(!h||!a)return null;
  return {raw:f,home:h,away:a,comp:c||{nombre:'Competición'},snapshot:snapshots.get(String(f.id)),recentH:recentFor(h,f.competid_id,f.fecha_utc),recentA:recentFor(a,f.competid_id,f.fecha_utc)};
 }).filter(Boolean);
 const selected=fixtureInfo[0];
 const makeMatch=x=>{
  const payload=x.snapshot?.prediction_payload||{},met=payload.metrics||{};
  return {lg:x.comp.nombre+' · Jornada '+(x.raw.jornada??'—'),when:dateFmt.format(new Date(x.raw.fecha_utc))+' · '+timeFmt.format(new Date(x.raw.fecha_utc)),home:{id:teamCodes.get(String(x.home.id)),form:x.recentH.form,pos:'—',pts:'—',streak:x.recentH.streak},away:{id:teamCodes.get(String(x.away.id)),form:x.recentA.form,pos:'—',pts:'—',streak:x.recentA.streak},score:payload.scoreline||'—',xg:payload.lambda_home!=null&&payload.lambda_away!=null?Number(payload.lambda_home).toFixed(2)+' – '+Number(payload.lambda_away).toFixed(2):'—',fixtureId:x.raw.id};
 };
 const payload=selected.snapshot?.prediction_payload||{},metrics=payload.metrics||{};
 const pred=selected.snapshot?{p1:metrics.home_win_pct??null,px:metrics.draw_pct??null,p2:metrics.away_win_pct??null,o15:metrics.over_1_5_pct??null,o25:metrics.over_2_5_pct??null,btts:metrics.btts_pct??null,conf:(payload.sample?.home>=5&&payload.sample?.away>=5)?'Según muestra histórica':'Muestra limitada'}:null;
 const standings={};
 for(const x of finished){const comp=String(x.competid_id);if(!standings[comp])standings[comp]=new Map();for(const [id,gf,ga] of [[x.equipo_local_id,x.goles_local,x.goles_visitante],[x.equipo_visitante_id,x.goles_visitante,x.goles_local]]){if(!standings[comp].has(String(id)))standings[comp].set(String(id),{id,pts:0,gf:0,ga:0,pl:0,form:''});const t=standings[comp].get(String(id));t.pl++;t.gf+=Number(gf||0);t.ga+=Number(ga||0);t.pts+=gf>ga?3:gf===ga?1:0;}}
 const tableRows=[...(standings[String(selected.raw.competid_id)]||new Map()).values()].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf).slice(0,8).map((t,i)=>[i+1,teamCodes.get(String(t.id)),t.pl,t.pts,'']);
 const scorersMap=new Map();for(const ev of events){if(!/goal|gol/i.test(String(ev.tipo||''))||!ev.jugador)continue;const key=ev.jugador+'|'+ev.equipo;const old=scorersMap.get(key)||{name:ev.jugador,team:ev.equipo,goals:0};old.goals++;scorersMap.set(key,old);}
 const scorers=[...scorersMap.values()].sort((a,b)=>b.goals-a.goals).slice(0,8).map((s,i)=>[i+1,s.name,teamCodes.get(String(teams.find(t=>norm(t.nombre)===norm(s.team)||norm(t.nombre_corto)===norm(s.team))?.id||''))||'—',s.goals]);
 const featured=fixtureInfo.slice(0,12).map(x=>[x.comp.nombre+' · J'+(x.raw.jornada??'—'),timeFmt.format(new Date(x.raw.fecha_utc)),teamCodes.get(String(x.home.id)),teamCodes.get(String(x.away.id)),'ball',x.snapshot?'Análisis disponible':'Pendiente de análisis',x.snapshot?'f':'']);
 const recent={};for(const x of fixtureInfo){recent[teamCodes.get(String(x.home.id))]=x.recentH.values;recent[teamCodes.get(String(x.away.id))]=x.recentA.values;}
 const match=makeMatch(selected);
 const oddsFor=odds.filter(o=>String(o.partido_id)===String(selected.raw.id)&&/bet365|betfair/i.test(o.casa_apuestas||'')).map(o=>[o.casa_apuestas,o.cuota,o.mercado,o.seleccion]);
 const keys=[];if(selected.snapshot){keys.push('Predicción calculada con el modelo '+selected.snapshot.model_version+'.');if(payload.sample)keys.push('Muestra histórica: '+payload.sample.home+' partidos local y '+payload.sample.away+' visitante.');if(metrics.expected_goals!=null)keys.push('Goles esperados totales: '+Number(metrics.expected_goals).toFixed(2)+'.');}else keys.push('Este partido todavía no tiene una predicción validada disponible.','Se muestra el calendario oficial guardado, sin inventar probabilidades.');
 return {demo:false,season:selected.raw.temporada||'2026/27',accuracy:null,teams:teamData,dates:[['Hoy',dateFmt.format(now)],['Mañana',dateFmt.format(new Date(now.getTime()+86400000))],['7 días','Calendario']],activeDate:0,featured,match,pred,keys,odds:oddsFor,recent,metrics:['Goles','Tiros','T. puerta','Córners','Tarjetas'],table:{name:selected.comp.nombre,rows:tableRows},scorers,model:{brier:null,logloss:null,n:0,series:[]},_fixtures:fixtureInfo,_odds:odds,_snapshots:snapshots};
}

(async()=>{try{DATA=await loadCanchaData();}catch(err){console.error('CANCHA Supabase:',err);const box=document.createElement('div');box.className='connection-error';box.textContent='No se pudieron cargar datos reales de Supabase: '+(err.message||'error de conexión');document.querySelector('.main')?.prepend(box);return;}
/* ===== render ===== */
const D=DATA,m=D.match,p=D.pred;
['search','bell','user','star'].forEach(k=>{const el=$('i-'+k);if(el)el.innerHTML=ic(k)});
$('demo').hidden=true;
const NAV=[['home','Inicio'],['trophy','Partidos'],['trend','Predicciones'],['bars','Estadísticas'],['globe','Ligas'],['star','Goleadores'],['hist','Histórico'],['info','Sobre CANCHA']];
$('nav').innerHTML=NAV.map((n,i)=>`<button type="button" data-target="${['feat','feat','pred','recent','table','scorers','recent','th'][i]||'feat'}"${i?'':' class="on" aria-current="page"'}>${ic(n[0])}<span class="nav-label">${n[1]}</span></button>`).join('');
$('nav').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;$('nav').querySelectorAll('button').forEach(x=>{x.classList.remove('on');x.removeAttribute('aria-current')});b.classList.add('on');b.setAttribute('aria-current','page');document.getElementById(b.dataset.target||'feat')?.scrollIntoView({behavior:'smooth',block:'start'});});
$('gacc').innerHTML=`<div style="display:flex;gap:10px;align-items:center;color:var(--g)">${ic('trend')}<span style="color:#dbe6fb">Datos conectados</span></div><b>${D._fixtures.length}</b><small>partidos próximos · Supabase</small>`;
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

$('pred').innerHTML=p?`<h3>${ic('chart')}Predicciones CANCHA</h3><div class="x3"><div class="o"><small>1 · Local</small><b>${f(p.p1)}%</b>${bar(p.p1)}</div><div class="o"><small>X · Empate</small><b>${f(p.px)}%</b>${bar(p.px)}</div><div class="o"><small>2 · Visitante</small><b>${f(p.p2)}%</b>${bar(p.p2)}</div></div>${row('+1,5 goles',p.o15)}${row('+2,5 goles',p.o25)}${row('Ambos marcan',p.btts)}<div class="cf">${ic('shield')}Confianza: ${e(p.conf)}</div>`:`<h3>${ic('chart')}Predicciones CANCHA</h3><p class="hint">Este encuentro aún no tiene una predicción guardada y validada. No mostramos porcentajes inventados.</p>`;
$('keys').innerHTML=`<h3 style="color:#fff">${ic('bulb')}Claves del partido</h3><ul class="ck">${D.keys.map(k=>`<li>${ic('check')}<span>${e(k)}</span></li>`).join('')}</ul>`;
$('odds').innerHTML=`<h3>${ic('bars')}Cuotas verificadas · Betfair / Bet365</h3>${D.odds.length?`<div class="tw"><table class="od"><tbody>${D.odds.map(o=>`<tr><td>${e(o[0])}</td><td>${f(o[1],2)}</td><td>${f(o[2],2)}</td><td>${f(o[3],2)}</td></tr>`).join('')}</tbody></table></div><a class="link" href="#">Ver más cuotas →</a>`;
$('table').innerHTML=`<h3>${ic('ball')}Tabla de ${e(D.table.name)}<a href="#">Ver clasificación →</a></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>Pts</th><th>Forma</th></tr></thead><tbody>${D.table.rows.map(r=>`<tr><td>${r[0]}</td><td><span class="nm">${cr(r[1],22)}${e(T(r[1])[0])}</span></td><td>${r[2]}</td><td><b>${r[3]}</b></td><td>${frm(r[4],'mf')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="hint">Sin cuotas verificadas disponibles para este partido.</p>'};
$('scorers').innerHTML=`<h3>${ic('ball')}Top Goleadores<a href="#">Ver todos →</a></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Jugador</th><th style="text-align:left">Equipo</th><th>G</th></tr></thead><tbody>${D.scorers.map(r=>`<tr><td>${r[0]}</td><td><span class="nm">${ic('user')}${e(r[1])}</span></td><td style="text-align:left"><span class="nm">${cr(r[2],22)}${e(T(r[2])[0])}</span></td><td><b>${r[3]}</b></td></tr>`).join('')}</tbody></table></div>`;
$('perf').innerHTML=`<h3>${ic('trend')}Rendimiento del modelo</h3><div class="pf"><div><div class="big">${f(D.accuracy)}%</div><div style="margin-top:6px">Acierto en ${e(D.season)}</div></div>${spark(D.model.series,110,60)}<ul><li>${ic('check')}Brier 1X2: ${f(D.model.brier,3)}</li><li>${ic('check')}Log Loss: ${f(D.model.logloss,2)}</li><li>${ic('check')}Muestras: ${f(D.model.n,0)}</li></ul></div>`;

})();
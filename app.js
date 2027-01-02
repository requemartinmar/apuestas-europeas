let DATA={demo:false,season:'2026/27',accuracy:null,teams:{},dates:[],activeDate:0,featured:[],match:null,pred:null,keys:[],odds:[],recent:{},metrics:['Goles','Remates','A puerta','Córners','Tarjetas'],table:{name:'',rows:[]},scorers:[],model:{brier:null,logloss:null,n:0,series:[]}};
/* ===== utilidades ===== */
const P={home:'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',trophy:'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',trend:'M3 17l6-6 4 4 8-8M15 7h6v6',bars:'M5 21V10M12 21V4M19 21v-8',globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',star:'M12 2l3 7 7 .6-5.3 4.7 1.6 7.2-6.3-3.7-6.3 3.7 1.6-7.2L2 9.6 9 9z',hist:'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',info:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 11v6M12 7.5h.01',cal:'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18M8 2v4M16 2v4',bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',user:'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',check:'M5 12l5 5 9-10',shield:'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5',flame:'M12 2s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8z',bulb:'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z',chart:'M4 20V10M10 20V4M16 20v-7M22 20H2',ball:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8l4 3-1.5 5h-5L8 11z'};
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic=(n,c='')=>`<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]||P.ball}"/></svg>`;
const f=(n,d=1)=>n==null||n===''?'—':Number(n).toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d});
const T=id=>DATA.teams[id]||[id,'#556'];
const cr=(id,s=32)=>{const t=T(id),initials=String(t[0]||'').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'•';return `<span class="cr" style="--c:${t[1]};--t:${t[2]||'#fff'};--s:${s}px" title="${e(t[0])}">${e(initials)}</span>`};
const frm=(s='',c='',results=[])=>`<span class="${c}" aria-label="Últimos resultados">${[...s].map((x,i)=>{const label=x==='G'?'V':x==='E'?'E':'D',title=results[i]?`${label} · ${results[i].score} · ${new Intl.DateTimeFormat('es-ES',{day:'2-digit',month:'2-digit'}).format(new Date(results[i].date))}`:label;return `<span class="fb ${x}" title="${title}" aria-label="${title}">${label}</span>`;}).join('')}</span>`;
const bar=p=>`<div class="bar" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p}%"></i></div>`;
const spark=(s,w=130,h=46)=>{if(!s?.length)return '<div class="spwrap"><small class="hint">Sin muestras evaluables</small></div>';const mx=Math.max(...s),mn=Math.min(...s),pts=s.map((v,i)=>[i*w/Math.max(1,s.length-1),h-4-(v-mn)/(mx-mn||1)*(h-8)]);return `<div class="spwrap"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="M${pts.map(p=>p.join(',')).join('L')}" fill="none" stroke="#58e068" stroke-width="2.4" stroke-linejoin="round"/></svg><div class="ends"><span>${f(s[0],0)}%</span><span>${f(s[s.length-1],0)}%</span></div></div>`};
const $=id=>document.getElementById(id);

async function loadCanchaData(){
 const url='https://ieqwkcznmbvewtavbpbn.supabase.co';
 const key='sb_publishable_b1DCBTU0VrJz0pAY4Gx3lg_2mpCB-ev';
 const client=window.supabase.createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const now=new Date(), end=new Date(now.getTime()+7*86400000);
 const iso=x=>x.toISOString();
 const playerAveragesPromise=(async()=>{
  const current=await client.from('v_cancha_player_averages_public').select('competition_id,player_id,player_name,current_team_id,team_name,games_l5,avg_minutes_l5,avg_shots_l5,avg_sot_l5,hit_1plus_shot_l5,hit_2plus_shots_l5,hit_1plus_sot_l5,hit_2plus_sot_l5,avg_fouls_committed_l5,hit_1plus_foul_l5,hit_2plus_fouls_l5,avg_yellow_cards_l5,yellow_cards_l5,red_cards_l5,total_cards_l5,hit_1plus_card_l5,goals_l5,assists_l5,last_match_at').gte('games_l5',1).order('last_match_at',{ascending:false}).limit(7000);
  if(!current.error)return {...current,source:'open-matchday'};
  const legacy=await client.from('v_player_averages_public').select('player_id,player_name,current_team_id,team_name,games_l5,avg_minutes_l5,avg_shots_l5,avg_sot_l5,hit_1plus_shot_l5,hit_2plus_shots_l5,hit_1plus_sot_l5,hit_2plus_sot_l5,avg_fouls_committed_l5,hit_1plus_foul_l5,hit_2plus_fouls_l5,avg_yellow_cards_l5,yellow_cards_l5,red_cards_l5,total_cards_l5,hit_1plus_card_l5,goals_l5,assists_l5,last_match_at').gte('games_l5',1).limit(2000);
  return legacy.error?current:{...legacy,source:'legacy'};
 })();
 const [fixturesRes,teamsRes,compsRes,histRes,standRes,aliasesRes,playerAveragesRes,playerStatsRes]=await Promise.all([
  client.from('partidos').select('id,competid_id,temporada,jornada,fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado').gte('fecha_utc',iso(new Date(now.getTime()-86400000))).lt('fecha_utc',iso(end)).order('fecha_utc').limit(250),
  client.from('equipos').select('id,nombre,nombre_corto,escudo_url').limit(500),
  client.from('competiciones').select('id,nombre,pais,temporada_actual,activo').eq('activo',true).limit(100),
  client.from('historical_matches').select('league_code,season,match_date,home_team,away_team,home_goals,away_goals,home_shots,away_shots,home_shots_on_target,away_shots_on_target,home_corners,away_corners,home_yellow,away_yellow,home_red,away_red').in('season',['2024/25','2025/26','2026/27']).order('match_date',{ascending:false}).limit(5000),
  client.from('partidos').select('id,competid_id,temporada,jornada,fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado').eq('temporada','2026/27').eq('estado','FINISHED').not('goles_local','is',null).not('goles_visitante','is',null).order('fecha_utc',{ascending:true}).limit(3000),
  client.from('equipo_alias').select('equipo_id,hist_league,hist_team').limit(1000),
  playerAveragesPromise,
  client.from('player_match_stats').select('fixture_id,match_date,team_name,player_name,minutes_played,shots_total,shots_on_target,goals,assists,fouls_committed,yellow_cards,red_cards').order('match_date',{ascending:false}).limit(5000)
 ]);
 for(const r of [fixturesRes,teamsRes,compsRes,histRes,standRes,playerAveragesRes])if(r.error)throw r.error; const aliases=aliasesRes.error?[]:(aliasesRes.data||[]);
 const playerAverages=playerAveragesRes.data||[];const playerAveragesSource=playerAveragesRes.source||'legacy';
 const playerMatchStats=playerStatsRes.error?[]:(playerStatsRes.data||[]);
 const fixtures=(fixturesRes.data||[]).filter(f=>!['FINISHED','CANCELLED','POSTPONED'].includes(String(f.estado||'').toUpperCase())), teams=teamsRes.data||[], comps=compsRes.data||[], history=histRes.data||[], finished=standRes.data||[];
 const teamById=new Map(teams.map(t=>[String(t.id),t])), compById=new Map(comps.map(c=>[String(c.id),c]));
 if(!fixtures.length)throw new Error('No hay partidos próximos guardados en Supabase.');
 const ids=fixtures.map(x=>x.id);
 const [snapRes,oddsRes,eventsRes,performanceRes]=await Promise.all([
  client.from('cancha_prediction_snapshots').select('match_id,prediction_payload,model_version,status,captured_at').in('match_id',ids).order('captured_at',{ascending:false}).limit(500),
  client.from('cuotas_mercado').select('partido_id,casa_apuestas,mercado,seleccion,cuota,hora_captura').in('partido_id',ids).order('hora_captura',{ascending:false}).limit(1000),
  client.from('partido_eventos').select('partido_id,jugador,equipo,tipo').limit(5000),
  client.from('cancha_prediction_snapshots').select('prediction_payload,actual_payload,kickoff_at,model_version,status').eq('status','SETTLED').eq('model_version','cancha-poisson-v1').gte('kickoff_at','2026-07-01T00:00:00Z').lt('kickoff_at','2027-07-01T00:00:00Z').order('kickoff_at',{ascending:true}).limit(1000)
 ]);
 for(const r of [snapRes,oddsRes,eventsRes])if(r.error)throw r.error;
 if(performanceRes.error)console.warn('CANCHA rendimiento:',performanceRes.error);
 const performanceRows=performanceRes.data||[];
 const evaluated=performanceRows.map(s=>{
  const m=s.prediction_payload?.metrics||{},a=s.actual_payload||{};
  const raw=[m.home_win_pct,m.draw_pct,m.away_win_pct].map(Number);
  const divisor=raw.some(v=>v>1)?100:1;
  const total=raw.reduce((sum,v)=>sum+(Number.isFinite(v)&&v>=0?v/divisor:0),0);
  const probs=raw.map(v=>Number.isFinite(v)&&v>=0&&total>0?(v/divisor)/total:NaN);
  const result=String(a.result||'').toLowerCase();
  let outcome=({home:0,draw:1,away:2}[result]);
  if(!Number.isInteger(outcome)&&Number.isFinite(Number(a.home_goals))&&Number.isFinite(Number(a.away_goals))){
   outcome=Number(a.home_goals)>Number(a.away_goals)?0:Number(a.home_goals)===Number(a.away_goals)?1:2;
  }
  return {probs,outcome};
 }).filter(x=>Number.isInteger(x.outcome)&&x.probs.length===3&&x.probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
 let correct=0,brierSum=0,logLossSum=0,series=[];
 evaluated.forEach((x,i)=>{
  const predicted=x.probs.indexOf(Math.max(...x.probs));
  if(predicted===x.outcome)correct++;
  brierSum+=x.probs.reduce((sum,p,j)=>sum+(p-(j===x.outcome?1:0))**2,0);
  logLossSum-=Math.log(Math.max(x.probs[x.outcome],1e-15));
  if((i+1)%10===0||i===evaluated.length-1)series.push(correct/(i+1)*100);
 });
 const model={brier:evaluated.length?brierSum/evaluated.length:null,logloss:evaluated.length?logLossSum/evaluated.length:null,n:evaluated.length,series};
 const accuracy=evaluated.length?correct/evaluated.length*100:null;
 const snapshots=new Map();for(const s of snapRes.data||[])if(!snapshots.has(String(s.match_id)))snapshots.set(String(s.match_id),s);
 const odds=oddsRes.data||[],events=eventsRes.data||[];
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(fc|cf|afc|club|football|de|del|the)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
 const leagueCode={'39':'E0','140':'SP1','78':'D1','135':'I1','61':'F1','2':'CL','5':'UNL','848':'UECL'};
 const teamCodes=new Map(teams.map(t=>[String(t.id),'T'+t.id]));
 const teamData={};for(const t of teams)teamData['T'+t.id]=[t.nombre||t.nombre_corto||'Equipo','#35506f','#fff'];
 const dateFmt=new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'Europe/Madrid'});
 const timeFmt=new Intl.DateTimeFormat('es-ES',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'});
 const aliasByTeam=new Map();for(const a of aliases){const k=String(a.equipo_id);if(!aliasByTeam.has(k))aliasByTeam.set(k,[]);aliasByTeam.get(k).push(a);}
 const byTeam=(team,compId,kickoff)=>{
  const league=leagueCode[String(compId)],teamAliases=(aliasByTeam.get(String(team.id))||[]).filter(a=>a.hist_league===league).map(a=>norm(a.hist_team));
  const names=[norm(team.nombre),norm(team.nombre_corto),...teamAliases].filter(Boolean);
  return history.filter(h=>h.league_code===league&&h.home_goals!=null&&h.away_goals!=null&&Number.isFinite(Number(h.home_goals))&&Number.isFinite(Number(h.away_goals))&&Number.isInteger(Number(h.home_goals))&&Number.isInteger(Number(h.away_goals))&&Number(h.home_goals)>=0&&Number(h.away_goals)>=0&&new Date(h.match_date+'T23:59:59')<new Date(kickoff)&&[norm(h.home_team),norm(h.away_team)].some(n=>names.includes(n))).slice(0,12)
   .map(h=>({...h,_isHome:names.includes(norm(h.home_team))}));
 };
 const byTeamAll=(team,compId,kickoff)=>{
  const league=leagueCode[String(compId)],teamAliases=(aliasByTeam.get(String(team.id))||[]).filter(a=>a.hist_league===league).map(a=>norm(a.hist_team));
  const names=[norm(team.nombre),norm(team.nombre_corto),...teamAliases].filter(Boolean);
  return history.filter(h=>h.league_code===league&&h.home_goals!=null&&h.away_goals!=null&&new Date(h.match_date+'T23:59:59')<new Date(kickoff)&&[norm(h.home_team),norm(h.away_team)].some(n=>names.includes(n))).map(h=>({...h,_isHome:names.includes(norm(h.home_team))}));
 };
 const resultRowsFor=(team,compId,kickoff)=>finished.filter(m=>
  String(m.competid_id)===String(compId)&&
  (String(m.equipo_local_id)===String(team.id)||String(m.equipo_visitante_id)===String(team.id))&&
  m.goles_local!==null&&m.goles_visitante!==null&&new Date(m.fecha_utc)<new Date(kickoff)
 ).sort((a,b)=>new Date(b.fecha_utc)-new Date(a.fecha_utc)).slice(0,5).map(m=>{
  const isHome=String(m.equipo_local_id)===String(team.id),gf=Number(isHome?m.goles_local:m.goles_visitante),ga=Number(isHome?m.goles_visitante:m.goles_local);
  return {result:gf>ga?'G':gf===ga?'E':'P',score:gf+'-'+ga,date:m.fecha_utc,opponent:String(isHome?m.equipo_visitante_id:m.equipo_local_id)};
 });
 const recentFor=(team,compId,kickoff)=>{
  const rows=byTeam(team,compId,kickoff),results=resultRowsFor(team,compId,kickoff);
  const valuesFor=(h,key)=>{
   const home=h._isHome;
   if(key==='gf')return home?h.home_goals:h.away_goals;
   if(key==='ga')return home?h.away_goals:h.home_goals;
   if(key==='shots')return home?h.home_shots:h.away_shots;
   if(key==='sot')return home?h.home_shots_on_target:h.away_shots_on_target;
   if(key==='corners')return home?h.home_corners:h.away_corners;
   if(key==='cards'){const y=home?h.home_yellow:h.away_yellow,r=home?h.home_red:h.away_red;return y==null||r==null?null:Number(y)+Number(r);}
   return null;
  };
  const average=(list)=>{const valid=list.filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))).map(Number);return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:null;};
  const metric=(key)=>{
   const all=rows.map(h=>valuesFor(h,key));
   const venueRows=rows.filter(h=>teamVenue(h,team));
   const venue=venueRows.map(h=>valuesFor(h,key));
   const allAvg=average(all),venueAvg=average(venue);
   return venueAvg!=null&&venue.filter(v=>v!=null&&Number.isFinite(Number(v))).length>=3&&allAvg!=null?.7*venueAvg+.3*allAvg:venueAvg??allAvg;
  };
  const teamVenue=(h,t)=>h._isHome;
  return {form:results.map(r=>r.result).join(''),results,pos:'—',pts:'—',streak:results.length+' partidos recientes',n:rows.length,gf:metric('gf'),ga:metric('ga'),values:[metric('gf'),metric('shots'),metric('sot'),metric('corners'),metric('cards')]};
 };
 const fixtureInfo=fixtures.map(f=>{
  const h=teamById.get(String(f.equipo_local_id)),a=teamById.get(String(f.equipo_visitante_id)),c=compById.get(String(f.competid_id));
  if(!h||!a)return null;
  return {raw:f,home:h,away:a,comp:c||{nombre:'Competición'},snapshot:snapshots.get(String(f.id)),recentH:recentFor(h,f.competid_id,f.fecha_utc),recentA:recentFor(a,f.competid_id,f.fecha_utc),historyH:byTeamAll(h,f.competid_id,f.fecha_utc),historyA:byTeamAll(a,f.competid_id,f.fecha_utc)};
 }).filter(Boolean);
 const selected=fixtureInfo[0];
 const makeMatch=x=>{
  const payload=x.snapshot?.prediction_payload||{},met=payload.metrics||{};
  return {raw:x.raw,lg:x.comp.nombre+' · Jornada '+(x.raw.jornada??'—'),when:dateFmt.format(new Date(x.raw.fecha_utc))+' · '+timeFmt.format(new Date(x.raw.fecha_utc)),home:{id:teamCodes.get(String(x.home.id)),nombre:x.home.nombre,nombre_corto:x.home.nombre_corto,form:x.recentH.form,pos:'—',pts:'—',streak:x.recentH.streak},away:{id:teamCodes.get(String(x.away.id)),nombre:x.away.nombre,nombre_corto:x.away.nombre_corto,form:x.recentA.form,pos:'—',pts:'—',streak:x.recentA.streak},score:payload.scoreline||'—',xg:payload.lambda_home!=null&&payload.lambda_away!=null?Number(payload.lambda_home).toFixed(2)+' – '+Number(payload.lambda_away).toFixed(2):'—',fixtureId:x.raw.id};
 };
 const payload=selected.snapshot?.prediction_payload||{},metrics=payload.metrics||{};
 const pred=selected.snapshot?{p1:metrics.home_win_pct??null,px:metrics.draw_pct??null,p2:metrics.away_win_pct??null,o15:metrics.over_1_5_pct??null,o25:metrics.over_2_5_pct??null,btts:metrics.btts_pct??null,conf:(payload.sample?.home>=5&&payload.sample?.away>=5)?'Según muestra histórica':'Muestra limitada'}:null;
 const standings={};
 for(const x of finished){const comp=String(x.competid_id);if(!standings[comp])standings[comp]=new Map();for(const [id,gf,ga] of [[x.equipo_local_id,x.goles_local,x.goles_visitante],[x.equipo_visitante_id,x.goles_visitante,x.goles_local]]){if(!standings[comp].has(String(id)))standings[comp].set(String(id),{id,pts:0,gf:0,ga:0,pl:0,form:''});const t=standings[comp].get(String(id));t.pl++;t.gf+=Number(gf||0);t.ga+=Number(ga||0);t.pts+=gf>ga?3:gf===ga?1:0;t.form=(t.form||'')+(gf>ga?'G':gf===ga?'E':'P');t.form=t.form.slice(-5);}}
 const standingsIndex={};for(const [comp,teamsMap] of Object.entries(standings)){standingsIndex[comp]={};[...teamsMap.values()].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf).forEach((t,i)=>standingsIndex[comp][String(t.id)]={pos:i+1,pts:t.pts,pl:t.pl,gf:t.gf,ga:t.ga,form:t.form});}
 const tableRows=[...(standings[String(selected.raw.competid_id)]||new Map()).values()].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf).slice(0,20).map((t,i)=>[i+1,teamCodes.get(String(t.id)),t.pl,t.pts,t.form||'']);
 const scorersMap=new Map();for(const ev of events){if(!/goal|gol/i.test(String(ev.tipo||''))||!ev.jugador)continue;const key=ev.jugador+'|'+ev.equipo;const old=scorersMap.get(key)||{name:ev.jugador,team:ev.equipo,goals:0};old.goals++;scorersMap.set(key,old);}
 const scorers=[...scorersMap.values()].sort((a,b)=>b.goals-a.goals).slice(0,8).map((s,i)=>[i+1,s.name,teamCodes.get(String(teams.find(t=>norm(t.nombre)===norm(s.team)||norm(t.nombre_corto)===norm(s.team))?.id||''))||'—',s.goals]);
 const featured=fixtureInfo.slice(0,250).map((x,idx)=>[x.comp.nombre+' · J'+(x.raw.jornada??'—'),timeFmt.format(new Date(x.raw.fecha_utc)),teamCodes.get(String(x.home.id)),teamCodes.get(String(x.away.id)),'ball',x.snapshot?'Análisis disponible':'Pendiente de análisis',x.snapshot?'f':'',new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x.raw.fecha_utc)),idx]);
 const recent={};for(const x of fixtureInfo){recent[teamCodes.get(String(x.home.id))]=x.recentH.values;recent[teamCodes.get(String(x.away.id))]=x.recentA.values;}
 const match=makeMatch(selected);
 const oddsFor=odds.filter(o=>String(o.partido_id)===String(selected.raw.id)&&/bet365|betfair/i.test(o.casa_apuestas||'')).map(o=>[o.casa_apuestas,o.cuota,o.mercado,o.seleccion]);
 const keys=[];
 const avg=(v)=>v==null?'':Number(v).toFixed(1);
 const delta=(a,b)=>a==null||b==null?null:Number(a)-Number(b);
 const hm=selected.recentH.values,am=selected.recentA.values;
 const labels=['goles','tiros','tiros a puerta','córners','tarjetas'];
 if(selected.snapshot){
  const tm=payload.team_metrics||{},th=tm.home||{},ta=tm.away||{};
  const sampleH=Number(payload.sample?.home||0),sampleA=Number(payload.sample?.away||0);
  if(sampleH>=5&&sampleA>=5){
   keys.push('Muestra del modelo: '+sampleH+' partidos del local y '+sampleA+' del visitante.');
   if(metrics.home_win_pct!=null&&metrics.draw_pct!=null&&metrics.away_win_pct!=null){
    const probs=[['victoria local',metrics.home_win_pct],['empate',metrics.draw_pct],['victoria visitante',metrics.away_win_pct]].sort((a,b)=>b[1]-a[1]);
    keys.push('El escenario más probable según el modelo es '+probs[0][0]+' ('+Number(probs[0][1]).toFixed(1)+'%).');
   }
  }else keys.push('La muestra del modelo es limitada ('+sampleH+' local / '+sampleA+' visitante); interpreta las probabilidades con cautela.');
  if(metrics.expected_goals!=null)keys.push('Proyección total: '+Number(metrics.expected_goals).toFixed(2)+' goles esperados; '+(metrics.over_1_5_pct!=null?Number(metrics.over_1_5_pct).toFixed(1)+'% para más de 1,5':'sin porcentaje validado')+'.');
  const comparisons=[['tiros a puerta',th.shots_on_target,ta.shots_on_target],['córners',th.corners,ta.corners],['tarjetas',th.cards,ta.cards]];
  for(const [label,hv,av] of comparisons)if(hv!=null&&av!=null){
   const diff=Math.abs(Number(hv)-Number(av));
   if(diff>=0.5)keys.push((Number(hv)>Number(av)?'El local':'El visitante')+' presenta mayor media proyectada de '+label+': '+avg(hv)+' frente a '+avg(av)+'.');
   else keys.push('Las medias proyectadas de '+label+' son parecidas: '+avg(hv)+' y '+avg(av)+'.');
  }
  for(const [i,label] of [[0,'goles'],[2,'tiros a puerta']]){
   if(hm[i]!=null&&am[i]!=null)keys.push('En los últimos partidos, la media de '+label+' es '+avg(hm[i])+' para el local y '+avg(am[i])+' para el visitante.');
  }
 }else{
  keys.push('No hay una predicción guardada para este partido; por eso no se generan porcentajes ni conclusiones del modelo.');
  if(hm[0]!=null&&am[0]!=null)keys.push('Últimos partidos: media de goles '+avg(hm[0])+' del local y '+avg(am[0])+' del visitante.');
  if(hm[2]!=null&&am[2]!=null)keys.push('Tiros a puerta recientes: '+avg(hm[2])+' del local y '+avg(am[2])+' del visitante.');
 }
 if(!keys.length)keys.push('Todavía no hay suficientes estadísticas verificadas para extraer claves de este encuentro.');
 return {demo:false,season:'2026/27',accuracy,model,teams:teamData,_playerAverages:playerAverages,_playerAveragesSource:playerAveragesSource,_playerMatchStats:playerMatchStats,dates:[['Hoy',dateFmt.format(now)],['Mañana',dateFmt.format(new Date(now.getTime()+86400000))],['7 días','Calendario']],activeDate:0,featured,match,pred,keys,odds:oddsFor,recent,metrics:['Goles','Tiros','T. puerta','Córners','Tarjetas'],table:{name:selected.comp.nombre,rows:tableRows},scorers,model,_fixtures:fixtureInfo,_odds:odds,_events:events,_snapshots:snapshots,_standings:standingsIndex};
}


function madridDateKey(date){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const get=t=>p.find(x=>x.type===t)?.value||'';
 return get('year')+'-'+get('month')+'-'+get('day');
}
function madridMidnightUtc(dateKey){
 const [y,m,d]=dateKey.split('-').map(Number),target=Date.UTC(y,m-1,d);
 let guess=target;
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 for(let i=0;i<3;i++){
  const p=Object.fromEntries(fmt.formatToParts(new Date(guess)).map(x=>[x.type,x.value]));
  const represented=Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute),Number(p.second));
  guess+=target-represented;
 }
 return new Date(guess);
}
let todayResultsCache={rows:[],competitions:[]};
async function fetchTodayResults(){
 const url='https://ieqwkcznmbvewtavbpbn.supabase.co';
 const key='sb_publishable_b1DCBTU0VrJz0pAY4Gx3lg_2mpCB-ev';
 const client=window.supabase.createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const today=madridDateKey(new Date());
 const start=madridMidnightUtc(today),end=madridMidnightUtc((()=>{const [y,m,d]=today.split('-').map(Number);return new Date(Date.UTC(y,m-1,d+1)).toISOString().slice(0,10);})());
 const matchesRes=await client.from('partidos')
  .select('id,fecha_utc,jornada,estado,goles_local,goles_visitante,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)')
  .gte('fecha_utc',start.toISOString()).lt('fecha_utc',end.toISOString())
  .order('fecha_utc',{ascending:true}).limit(500);
 if(matchesRes.error)throw matchesRes.error;
 const rows=matchesRes.data||[];
 const finished=rows.filter(m=>['FINISHED','FT','AET','PEN','FINALIZADO','FINAL'].includes(String(m.estado||'').toUpperCase())&&m.goles_local!=null&&m.goles_visitante!=null);
 let goals=[];
 if(finished.length){
  const eventsRes=await client.from('partido_eventos').select('partido_id,jugador,equipo,minuto,tipo,detalle').in('partido_id',finished.map(m=>m.id)).or('tipo.ilike.%goal%,tipo.ilike.%gol%').order('minuto',{ascending:true});
  if(!eventsRes.error)goals=eventsRes.data||[];
 }
 return {rows,goals};
}
function renderTodayResults(result,updatedAt){
 const list=document.getElementById('today-results-list'),filter=document.getElementById('today-results-filter');
 if(!list||!filter)return;
 const rows=result?.rows||[],goals=result?.goals||[];
 const name=v=>Array.isArray(v)?(v[0]?.nombre||''):v?.nombre||'';
 const leagues=[...new Set(rows.map(m=>name(m.competicion)||'Otras competiciones'))].sort((a,b)=>a.localeCompare(b,'es'));
 const previous=filter.value||'ALL';
 filter.innerHTML='<option value="ALL">Todas las ligas de hoy</option>'+leagues.map(l=>'<option value="'+e(l)+'">'+e(l)+'</option>').join('');
 filter.value=leagues.includes(previous)?previous:'ALL';
 const chosen=filter.value==='ALL'?leagues:leagues.filter(l=>l===filter.value);
 const live=new Set(['IN_PLAY','PAUSED','LIVE','HALFTIME','1H','2H','HT']);
 const finished=new Set(['FINISHED','FT','AET','PEN']);
 const status=m=>{
  const s=String(m.estado||'').toUpperCase();
  if(live.has(s))return {label:s==='PAUSED'||s==='HT'||s==='HALFTIME'?'DESCANSO':'EN DIRECTO',cls:'live'};
  if(finished.has(s)||s==='FINALIZADO'||s==='FINAL')return {label:'FINALIZADO',cls:'finished'};
  if(s==='POSTPONED')return {label:'APLAZADO',cls:'other'};
  if(s==='CANCELLED'||s==='ABANDONED')return {label:'CANCELADO',cls:'other'};
  return {label:'PENDIENTE',cls:'pending'};
 };
 const timeFmt=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const sections=chosen.map((league,index)=>{
  const matches=rows.filter(m=>(name(m.competicion)||'Otras competiciones')===league);
  const jornadas=[...new Set(matches.map(m=>m.jornada).filter(v=>v!=null&&v!==''))];
  const jornadaLabel=jornadas.length===1?' · Jornada '+e(jornadas[0]):jornadas.length>1?' · '+jornadas.length+' jornadas':'';
  const items=matches.map(m=>{
   const h=name(m.equipo_local)||'Local',a=name(m.equipo_visitante)||'Visitante',s=status(m);
   const isFinished=s.cls==='finished'&&m.goles_local!=null&&m.goles_visitante!=null;
   const score=isFinished?'<strong class="today-fixture-score">'+Number(m.goles_local)+' - '+Number(m.goles_visitante)+'</strong>':'<span class="today-fixture-time">'+timeFmt.format(new Date(m.fecha_utc))+'</span>';
   const scorers=isFinished?goals.filter(g=>String(g.partido_id)===String(m.id)&&g.jugador).map(g=>e(g.jugador)+(g.minuto!=null?' ('+Number(g.minuto)+'\')':'')).join(' · '):'';
   const scorerLine=scorers?'<div class="today-fixture-scorers">⚽ '+scorers+'</div>':'';
   return '<article class="today-fixture"><div class="today-fixture-main"><div class="today-fixture-teams">'+e(h)+' <span class="today-dash">—</span> '+e(a)+'</div><div class="today-fixture-meta"><span class="today-status '+s.cls+'">'+s.label+'</span></div>'+scorerLine+'</div><div class="today-fixture-side">'+score+'<span class="today-fixture-round">'+(m.jornada!=null?'J'+e(m.jornada):'')+'</span></div></article>';
  }).join('');
  return '<details class="today-league"'+(index===0?'':'')+'><summary><span class="today-league-name">🏆 '+e(league)+'</span><span class="today-league-count">'+matches.length+' partidos'+jornadaLabel+'</span><span class="today-league-chevron">⌄</span></summary><div class="today-league-matches">'+items+'</div></details>';
 }).join('');
 list.innerHTML=sections||'<p class="hint">No hay partidos programados hoy en el calendario de CANCHA.</p>';
 const stamp=document.getElementById('today-results-updated');
 if(stamp)stamp.textContent='Jornada de hoy · calendario consultado '+new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'}).format(updatedAt||new Date())+'.';
}
async function refreshTodayResults(){
 const button=document.getElementById('today-results-refresh'),list=document.getElementById('today-results-list');
 if(button)button.disabled=true;
 try{
  const result=await fetchTodayResults();
  todayResultsCache=result;
  renderTodayResults(todayResultsCache,new Date());
 }catch(err){
  if(list)list.innerHTML='<p class="hint">No se han podido consultar los marcadores de hoy: '+e(err?.message||'error de conexión')+'.</p>';
 }finally{if(button)button.disabled=false;}
}

(async()=>{try{DATA=await loadCanchaData();
document.getElementById('today-results-refresh')?.addEventListener('click',refreshTodayResults);document.getElementById('today-results-filter')?.addEventListener('change',()=>{renderTodayResults(todayResultsCache,new Date());});await refreshTodayResults();setInterval(refreshTodayResults,600000);}catch(err){console.error('CANCHA Supabase:',err);const box=document.createElement('div');box.className='connection-error';box.textContent='No se pudieron cargar datos reales de Supabase: '+(err.message||'error de conexión');document.querySelector('.main')?.prepend(box);return;}
/* ===== render ===== */
const D=DATA,m=D.match,p=D.pred;
['search','bell','user','star'].forEach(k=>{const el=$('i-'+k);if(el)el.innerHTML=ic(k)});
$('demo').hidden=true;
const NAV=[['home','Inicio'],['trophy','Partidos'],['trend','Predicciones'],['bars','Estadísticas'],['globe','Ligas'],['star','Goleadores'],['hist','Histórico'],['info','Sobre CANCHA']];
$('nav').innerHTML=NAV.map((n,i)=>`<button type="button" data-target="${['feat','feat','pred','recent','table','scorers','recent','th'][i]||'feat'}"${i?'':' class="on" aria-current="page"'}>${ic(n[0])}<span class="nav-label">${n[1]}</span></button>`).join('');
$('nav').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;$('nav').querySelectorAll('button').forEach(x=>{x.classList.remove('on');x.removeAttribute('aria-current')});b.classList.add('on');b.setAttribute('aria-current','page');document.getElementById(b.dataset.target||'feat')?.scrollIntoView({behavior:'smooth',block:'start'});});
$('gacc').innerHTML=`<div style="display:flex;gap:10px;align-items:center;color:var(--g)">${ic('trend')}<span style="color:#dbe6fb">Datos conectados</span></div><b>${D._fixtures.length}</b><small>partidos próximos · Supabase</small>`;
$('tabs').innerHTML=D.dates.map((d,i)=>`<button type="button" class="tab${i===D.activeDate?' on':''}" aria-pressed="${i===D.activeDate}">${ic('cal')}<span>${e(d[0])}${d[1]?`<small>${e(d[1])}</small>`:''}</span></button>`).join('');
$('tabs').addEventListener('click',ev=>{const b=ev.target.closest('.tab');if(!b)return;$('tabs').querySelectorAll('.tab').forEach(x=>{x.classList.remove('on');x.setAttribute('aria-pressed','false')});b.classList.add('on');b.setAttribute('aria-pressed','true');D.activeDate=[...$('tabs').querySelectorAll('.tab')].indexOf(b);renderFeat(document.getElementById('q')?.value||'')});

const side=(s,c='',results=[])=>`<div class="tm ${c}">${cr(s.id,84)}<div><h4>${e(T(s.id)[0])}</h4>${frm(s.form,'frm',results)}<small class="form-caption">Últimos ${s.form.length||0} · V victoria / E empate / D derrota</small></div></div>`;
const blk=id=>{const vals=D.recent[id]||[null,null,null,null,null];return `<div><h4>${cr(id,24)}${e(T(id)[0])}</h4><div class="met">${D.metrics.map((k,i)=>`<div><small>${e(k)}</small><b>${f(vals[i])}</b></div>`).join('')}</div></div>`;};
const row=(l,v)=>`<div class="pr"><div class="t"><span>${l}</span><span>${f(v)}%</span></div>${bar(v)}</div>`;

/* Métricas recientes integradas también en la tarjeta de predicción */
const recentMetricStyles='<style>.prediction-recent{margin-top:18px;padding-top:14px;border-top:1px solid var(--line,rgba(255,255,255,.1))}.prediction-recent-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.recent-team-metrics{min-width:0;padding:12px;border:1px solid var(--line,rgba(255,255,255,.1));border-radius:12px;background:var(--panel,rgba(255,255,255,.025))}.recent-team-metrics h4{margin:0 0 10px;font-size:13px}.recent-metric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.recent-metric{display:flex;flex-direction:column;gap:4px;padding:8px;border-radius:8px;background:rgba(255,255,255,.035)}.recent-metric span{font-size:11px;color:var(--muted);white-space:nowrap}.recent-metric b{font-size:18px;font-variant-numeric:tabular-nums}@media(max-width:600px){.prediction-recent-grid{grid-template-columns:1fr}}</style>';
document.head.insertAdjacentHTML('beforeend',recentMetricStyles);
document.head.insertAdjacentHTML('beforeend',"<style id=\"player-picks-style\">.player-trends{margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}.player-trends>h3{margin:0 0 6px;font-size:14px}.player-picks-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}.player-pick{background:rgba(255,255,255,.035);border:1px solid var(--line);border-radius:12px;padding:12px;min-width:0}.player-pick h4{margin:0 0 8px;font-size:13px}.player-pick-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line)}.player-pick-name,.player-pick-stat{display:flex;flex-direction:column;gap:3px;min-width:0}.player-pick-name b{font-size:12px}.player-pick-name small,.player-pick-stat small{font-size:10px;color:var(--muted)}.player-pick-stat{text-align:right;flex-shrink:0}.player-pick-stat b{font-size:15px;font-variant-numeric:tabular-nums}.player-data-details{margin-top:10px;color:var(--muted);font-size:12px}.player-data-details summary{cursor:pointer;padding:9px 0;color:var(--text)}@media(max-width:600px){.player-picks-grid{grid-template-columns:1fr}}</style>");
function playerTrendsMarkup(x){
 if(!x)return '';
 const normalizeTeam=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(fc|cf|afc|club|football|de|del|the)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
 const targets=[{label:x.home.nombre||x.home.nombre_corto,names:[x.home.nombre,x.home.nombre_corto]},{label:x.away.nombre||x.away.nombre_corto,names:[x.away.nombre,x.away.nombre_corto]}];
 const kickoff=new Date(x.raw.fecha_utc).getTime();
 const competitionId=Number(x.raw.competid_id);const source=(D._playerAverages||[]).filter(p=>{const sameCompetition=p.competition_id==null||Number(p.competition_id)===competitionId;const played=new Date(p.last_match_at||0).getTime();return sameCompetition&&p.player_name&&p.team_name&&Number.isFinite(played)&&played<kickoff&&targets.some(t=>t.names.some(n=>normalizeTeam(n)===normalizeTeam(p.team_name)))&&Number(p.games_l5)>=1;});
 const eligible=source.filter(p=>Number(p.games_l5)>=3&&Number(p.avg_minutes_l5)>=25);
 const defs=[{key:'shots',label:'Remates',avg:'avg_shots_l5',hits:'hit_1plus_shot_l5',detail:'1+ remate'},{key:'sot',label:'Remates a puerta',avg:'avg_sot_l5',hits:'hit_1plus_sot_l5',detail:'1+ a puerta'},{key:'fouls',label:'Faltas cometidas',avg:'avg_fouls_committed_l5',hits:'hit_1plus_foul_l5',detail:'1+ falta'},{key:'cards',label:'Tarjetas',avg:'avg_yellow_cards_l5',hits:'hit_1plus_card_l5',detail:'1+ tarjeta'}];
 const metricAvg=(p,d)=>d.key==='cards'?Number(p.total_cards_l5||0)/Math.max(1,Number(p.games_l5)||0):Number(p[d.avg]||0);
 const picks=d=>eligible.filter(p=>d.key==='cards'?(Number(p.total_cards_l5||0)>0||Number(p.red_cards_l5||0)>0):(p[d.avg]!=null&&Number(p[d.avg])>=(d.key==='sot'?.2:.4))).sort((a,b)=>{const av=metricAvg(a,d),bv=metricAvg(b,d),ar=Number(a[d.hits]||0)/Math.max(1,Number(a.games_l5)),br=Number(b[d.hits]||0)/Math.max(1,Number(b.games_l5));return d.key==='cards'?br-ar||bv-av:bv-av||br-ar;}).slice(0,3);
 let html='<div class="player-trends"><h3>'+ic('user')+'Jugadores destacados · últimos 5 partidos</h3><p class="hint">Fuente: '+(D._playerAveragesSource==='open-matchday'?'open-matchday · estadísticas individuales por competición (uso personal no comercial).':'datos históricos disponibles en CANCHA.')+' Solo jugadores con al menos 3 apariciones y 25 minutos de media. La frecuencia indica en cuántos de sus últimos partidos alcanzaron el registro; no garantiza titularidad ni resultado.</p>';
 if(!source.length)html+='<p class="hint">No hay medias individuales disponibles para estos equipos antes del inicio del encuentro.</p>';
 else{
  html+='<div class="player-picks-grid">';
  for(const d of defs){const rows=picks(d);html+='<section class="player-pick"><h4>'+({shots:'🥅 ',sot:'🎯 ',fouls:'⚑ ',cards:'🟨 '}[d.key])+d.label+'</h4>';
   if(!rows.length)html+='<p class="hint">Sin muestra suficiente.</p>';
   else rows.forEach(p=>{const n=Math.max(1,Number(p.games_l5)||0),hits=Math.max(0,Number(p[d.hits])||0),rate=Math.round(hits/n*100),team=targets.find(t=>t.names.some(name=>normalizeTeam(name)===normalizeTeam(p.team_name)))?.label||p.team_name;html+='<div class="player-pick-row"><div class="player-pick-name"><b>'+e(p.player_name)+'</b><small>'+e(team)+' · '+n+' PJ · '+f(p.avg_minutes_l5)+' min</small></div><div class="player-pick-stat"><b>'+f(metricAvg(p,d))+'</b><small>'+(d.key==='cards'?'tarjetas':'')+d.detail+' · '+hits+'/'+n+' ('+rate+'%)</small></div></div>';});
   html+='</section>';
  }
  html+='</div>';
 }
 html+='</div>';return html;
}
function renderScorers(x){
 if(!x){$('scorers').innerHTML='<h3>'+ic('user')+'Jugadores · forma L5</h3><p class="hint">Selecciona un partido para consultar las medias individuales.</p>';return;}
 let html='';
 const normalizeEventTeam=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(fc|cf|afc|club|football|de|del|the)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
 const names=[x.home.nombre,x.home.nombre_corto,x.away.nombre,x.away.nombre_corto].map(normalizeEventTeam).filter(Boolean);
 const goals=new Map();
 for(const ev of (D._events||[])){
  if(!/goal|gol/i.test(String(ev.tipo||''))||!ev.jugador||!names.includes(normalizeEventTeam(ev.equipo)))continue;
  const k=ev.jugador+'|'+ev.equipo,z=goals.get(k)||{player:ev.jugador,team:ev.equipo,goals:0};
  z.goals++;goals.set(k,z);
 }
 const goalList=[...goals.values()].sort((a,b)=>b.goals-a.goals).slice(0,6);
 if(goalList.length){
  html+='<h3 style="margin-top:18px">'+ic('ball')+'Goleadores verificados</h3><div class="tw"><table class="lt"><thead><tr><th>Jugador</th><th>Equipo</th><th>G</th></tr></thead><tbody>';
  goalList.forEach(z=>{html+='<tr><td>'+e(z.player)+'</td><td>'+e(z.team)+'</td><td><b>'+z.goals+'</b></td></tr>';});
  html+='</tbody></table></div>';
 }
 $('scorers').innerHTML=html;
}
function renderAnalysis(x){
  if(!x)return;
  renderScorers(x);
  const homeId='T'+x.home.id,awayId='T'+x.away.id;
  const payload=x.snapshot?.prediction_payload||{},met=payload.metrics||{},tm=payload.team_metrics||{};
  const leagueTable=D._standings?.[String(x.raw.competid_id)]||{};const hs=leagueTable[String(x.home.id)]||{},as=leagueTable[String(x.away.id)]||{};
  const activeTableRows=Object.entries(leagueTable).sort((a,b)=>Number(a[1].pos||999)-Number(b[1].pos||999)).slice(0,20);
  $('table').innerHTML=`<h3>${ic('ball')}Tabla de ${e(x.comp?.nombre||'la competición')}<span class="hint" style="margin-left:8px">· clasificación 2026/27</span></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>Pts</th><th>Forma</th></tr></thead><tbody>${activeTableRows.map(([teamId,t])=>`<tr${String(teamId)===String(x.home.id)||String(teamId)===String(x.away.id)?' class="selected-team"':''}><td>${t.pos}</td><td><span class="nm">${cr('T'+teamId,22)}${e(T('T'+teamId)[0])}</span></td><td>${t.pl}</td><td><b>${t.pts}</b></td><td>${frm(t.form||'','mf')}</td></tr>`).join('')}</tbody></table></div>${activeTableRows.length?'':'<p class="hint">No hay resultados finalizados suficientes para generar la clasificación de esta competición.</p>'}`;
  const h={id:homeId,form:x.recentH.form||'',pos:hs.pos??'—',pts:hs.pts??'—',streak:x.recentH.streak||'Sin histórico'};
  const a={id:awayId,form:x.recentA.form||'',pos:as.pos??'—',pts:as.pts??'—',streak:x.recentA.streak||'Sin histórico'};
  const score=payload.scoreline||'—';
  const xg=payload.lambda_home!=null&&payload.lambda_away!=null?Number(payload.lambda_home).toFixed(2)+' – '+Number(payload.lambda_away).toFixed(2):'—';
  const when=new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(x.raw.fecha_utc));
  $('match').innerHTML=`<div class="mh"><span>${ic('ball')} ${e(x.comp?.nombre||'Competición')} · Jornada ${e(x.raw.jornada??'—')}</span><span>● ${e(when)}</span></div><div class="vs">${side(h,'',x.recentH.results)}<span class="vsx">VS</span>${side(a,'r',x.recentA.results)}</div><div class="mi"><div class="l">Clasificación<b>${h.pos==='—'?'Sin datos':'#'+h.pos+' · '+h.pts+' pts'}</b>Racha<b style="margin:0">${e(h.streak)}</b></div><div class="sc"><small style="color:#fff;font-weight:600">Marcador probable</small><b>${e(score)}</b><small>xG estimado · forma reciente: ${e(xg)}</small></div><div class="l r">Clasificación<b>${a.pos==='—'?'Sin datos':'#'+a.pos+' · '+a.pts+' pts'}</b>Racha<b style="margin:0">${e(a.streak)}</b></div></div>${playerTrendsMarkup(x)}`;
  const vals=(id,arr)=>{const v=arr?.values||[];return `<div><h4>${cr(id,24)}${e(T(id)[0])}</h4><div class="met">${D.metrics.map((k,i)=>`<div><small>${e(k)}</small><b>${f(v[i])}</b></div>`).join('')}</div></div>`;};
  $('recent').innerHTML=`<h3>${ic('bars')}Estadísticas de equipo · hasta 12 partidos <span class="unit">· media por partido</span></h3><p class="hint">Remates y demás medias por equipo. Muestra disponible: ${x.recentH.n} partidos del local · ${x.recentA.n} del visitante. Solo se usan datos históricos de la misma competición y temporada.</p><div class="rs">${vals(homeId,x.recentH)}${vals(awayId,x.recentA)}</div>`;
  const pred=x.snapshot?{p1:met.home_win_pct,px:met.draw_pct,p2:met.away_win_pct,o15:met.over_1_5_pct,o25:met.over_2_5_pct,btts:met.btts_pct,conf:(payload.sample?.home>=5&&payload.sample?.away>=5)?'Según muestra histórica':'Muestra limitada'}:null;
  $('pred').innerHTML=pred?`<h3>${ic('chart')}Predicciones CANCHA</h3><div class="x3"><div class="o"><small>1 · Local</small><b>${f(pred.p1)}%</b>${bar(pred.p1)}</div><div class="o"><small>X · Empate</small><b>${f(pred.px)}%</b>${bar(pred.px)}</div><div class="o"><small>2 · Visitante</small><b>${f(pred.p2)}%</b>${bar(pred.p2)}</div></div>${row('+1,5 goles',pred.o15)}${row('+2,5 goles',pred.o25)}${row('Ambos marcan',pred.btts)}<div class="cf">${ic('shield')}Confianza: ${e(pred.conf)}</div>`:`<h3>${ic('chart')}Predicciones CANCHA</h3><p class="hint">Este partido no tiene una predicción guardada y validada. No mostramos porcentajes inventados.</p>`;
  const recentMetricCards=(team,values)=>{const specs=[['Goles',0,'⚽'],['Remates',1,'🥅'],['A puerta',2,'🎯'],['Córners',3,'🚩'],['Tarjetas',4,'🟨']];return '<div class="recent-team-metrics"><h4>'+cr('T'+team.id,22)+e(team.nombre||team.nombre_corto)+'</h4><div class="recent-metric-grid">'+specs.map(([label,index,icon])=>'<div class="recent-metric"><span>'+icon+' '+label+'</span><b>'+f(values?.[index])+'</b></div>').join('')+'</div></div>';};
  $('pred').innerHTML+='<section class="prediction-recent"><h3>'+ic('activity')+'Estadísticas reales · muestra reciente</h3><p class="hint">Media por partido sobre los últimos 12 encuentros disponibles de la misma competición, priorizando los más recientes y ponderando la localía. La muestra efectiva se indica por equipo.</p><div class="prediction-recent-grid">'+recentMetricCards(x.home,x.recentH.values)+recentMetricCards(x.away,x.recentA.values)+'</div></section>';
  $('pred').innerHTML+=renderBetTip(x,payload,met,[]);
  const keys=[];
  if(x.snapshot){
    const sh=Number(payload.sample?.home||0),sa=Number(payload.sample?.away||0);
    if(sh>=5&&sa>=5)keys.push('Muestra del modelo: '+sh+' partidos del local y '+sa+' del visitante.');
    else keys.push('Muestra limitada: '+sh+' partidos del local y '+sa+' del visitante.');
    if(met.expected_goals!=null)keys.push('Proyección total: '+Number(met.expected_goals).toFixed(2)+' goles esperados.');
    for(const [label,hv,av] of [['tiros a puerta',tm.home?.shots_on_target,tm.away?.shots_on_target],['córners',tm.home?.corners,tm.away?.corners],['tarjetas',tm.home?.cards,tm.away?.cards]])if(hv!=null&&av!=null)keys.push(label+': '+Number(hv).toFixed(1)+' local / '+Number(av).toFixed(1)+' visitante.');
  }else keys.push('No hay predicción guardada para este partido. Se muestran únicamente estadísticas históricas disponibles.');
  const hv=x.recentH.values||[],av=x.recentA.values||[];
  if(hv[0]!=null&&av[0]!=null)keys.push('Media reciente de goles: '+f(hv[0])+' local / '+f(av[0])+' visitante.');
  if(hv[2]!=null&&av[2]!=null)keys.push('Media reciente de tiros a puerta: '+f(hv[2])+' local / '+f(av[2])+' visitante.');
  $('keys').innerHTML=`<h3 style="color:#fff">${ic('bulb')}Claves del partido</h3><ul class="ck">${keys.map(k=>`<li>${ic('check')}<span>${e(k)}</span></li>`).join('')}</ul>`;
  const odds=(D._odds||[]).filter(o=>String(o.partido_id)===String(x.raw.id)&&/bet365|betfair/i.test(o.casa_apuestas||''));
  const betfair=odds.filter(o=>/betfair/i.test(o.casa_apuestas||''));
  const bet365=odds.filter(o=>/bet365/i.test(o.casa_apuestas||''));
  $('odds').innerHTML=`<h3>${ic('chart')}Cuotas verificadas</h3><div class="odds-status"><div class="odds-book"><b>🔵 Betfair</b><span>${betfair.length?'✓ '+betfair.length+' cuotas registradas':'Sin cuotas para este partido'}</span></div><div class="odds-book"><b>🟢 Bet365</b><span>${bet365.length?'✓ '+bet365.length+' cuotas registradas':'⚠️ Sin datos recibidos en Supabase'}</span></div></div>${odds.length?`<div class="tw"><table class="od"><thead><tr><th>Casa</th><th>Cuota</th><th>Mercado</th><th>Selección</th></tr></thead><tbody>${odds.map(o=>`<tr><td>${/bet365/i.test(o.casa_apuestas||'')?'🟢':'🔵'} ${e(o.casa_apuestas)}</td><td><b>${f(o.cuota,2)}</b></td><td>${e(o.mercado)}</td><td>${e(o.seleccion)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="hint">No hay cuotas verificadas para este partido. No se estiman ni se inventan precios.</p>'}<p class="hint">Bet365 solo aparecerá con cuotas cuando la fuente de datos las entregue y queden guardadas en Supabase.</p>`;

}

function renderBetTip(x,payload,met,odds){
 const home=x.recentH||{},away=x.recentA||{},hv=home.values||[],av=away.values||[];
 const sampleH=Number(home.n||0),sampleA=Number(away.n||0);
 const compId=Number(x.raw.competid_id),kickoff=new Date(x.raw.fecha_utc).getTime();
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(fc|cf|afc|club|football|de|del|the)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
 const targets=[{label:x.home.nombre||x.home.nombre_corto,names:[x.home.nombre,x.home.nombre_corto],rows:x.historyH||[],recent:home},{label:x.away.nombre||x.away.nombre_corto,names:[x.away.nombre,x.away.nombre_corto],rows:x.historyA||[],recent:away}];
 const valid=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v));
 const get=(r,side,key)=>{
  const homeSide=side==='home';
  if(key==='shots')return homeSide?r.home_shots:r.away_shots;
  if(key==='sot')return homeSide?r.home_shots_on_target:r.away_shots_on_target;
  if(key==='corners')return homeSide?r.home_corners:r.away_corners;
  if(key==='cards'){const y=homeSide?r.home_yellow:r.away_yellow,red=homeSide?r.home_red:r.away_red;return valid(y)&&valid(red)?Number(y)+Number(red):null;}
  if(key==='gf')return homeSide?r.home_goals:r.away_goals;
  if(key==='ga')return homeSide?r.away_goals:r.home_goals;
  return null;
 };
 const average=a=>a.length?a.reduce((v,n)=>v+n,0)/a.length:null;
 const teamHistory=(idx,key)=>{
  const own=targets[idx].rows.filter(r=>r._isHome===(idx===0)).map(r=>get(r,idx===0?'home':'away',key)).filter(valid).map(Number);
  const oppRows=targets[1-idx].rows.filter(r=>r._isHome===(idx===1)).map(r=>get(r,idx===0?'home':'away',key)).filter(valid).map(Number);
  return {own,opp:oppRows,all:[...own,...oppRows]};
 };
 const defs=[
  {key:'shots',label:'remates',lines:[12.5,14.5,16.5,17.5],recentIndex:1},
  {key:'sot',label:'tiros a puerta',lines:[2.5,3.5,4.5],recentIndex:2},
  {key:'corners',label:'córners',lines:[3.5,4.5,5.5],recentIndex:3},
  {key:'cards',label:'tarjetas',lines:[1.5,2.5,3.5],recentIndex:4}
 ];
 const summary=[];
 for(let ti=0;ti<2;ti++)for(const d of defs){
  const h=teamHistory(ti,d.key),n=h.all.length;
  if(n<12)continue;
  const avg=average(h.all);if(avg==null)continue;
  const viable=d.lines.filter(line=>avg>=line+.15).map(line=>({line,hit:h.all.filter(v=>v>line).length}));
  if(!viable.length)continue;
  const best=viable.sort((a,b)=>b.line-a.line)[0],rate=best.hit/n*100;
  if(rate<60)continue;
  const tier=n>=30&&rate>=70?'Tendencia alta':n>=18&&rate>=65?'Tendencia media':'Señal moderada';
  summary.push({name:targets[ti].label+' · más de '+best.line.toFixed(1).replace('.',',')+' '+d.label,detail:Math.round(rate)+'% combinado ('+best.hit+'/'+n+') · media '+f(avg)+' · muestra equipo '+h.own.length+' / rival concede '+h.opp.length,tier,sort:rate+(Math.min(n,40)*.15)});
 }
 const goals=[];
 for(let ti=0;ti<2;ti++){
  const rows=targets[ti].rows;
  for(const r of rows){
   const gf=Number(get(r,r._isHome?'home':'away','gf')),ga=Number(get(r,r._isHome?'home':'away','ga'));
   if(Number.isFinite(gf)&&Number.isFinite(ga))goals.push({gf,ga,total:gf+ga,btts:gf>0&&ga>0});
  }
 }
 if(goals.length>=20){
  for(const [name,fn] of [['Ambos equipos marcan',g=>g.btts],['Más de 1,5 goles',g=>g.total>1.5],['Más de 2,5 goles',g=>g.total>2.5],['Más de 3,5 goles',g=>g.total>3.5]]){
   const hits=goals.filter(fn).length,rate=hits/goals.length*100;
   if(rate>=60)summary.push({name,detail:Math.round(rate)+'% histórico ('+hits+'/'+goals.length+')',tier:'Frecuencia histórica',sort:rate+Math.min(goals.length,40)*.15});
  }
 }
 const players=(D._playerAverages||[]).filter(p=>(p.competition_id==null||Number(p.competition_id)===compId)&&p.player_name&&p.team_name&&new Date(p.last_match_at||0).getTime()<kickoff&&Number(p.games_l5)>=3&&Number(p.avg_minutes_l5)>=25&&targets.some(t=>t.names.some(n=>norm(n)===norm(p.team_name))));
 const playerRows=[];
 const defsPlayer=[
  {field:'avg_shots_l5',hit:'hit_2plus_shots_l5',label:'2+ remates',min:1.5},
  {field:'avg_sot_l5',hit:'hit_1plus_sot_l5',label:'1+ tiro a puerta',min:.5},
  {field:'avg_fouls_committed_l5',hit:'hit_2plus_fouls_l5',label:'2+ faltas',min:1.5},
  {field:'avg_yellow_cards_l5',hit:'hit_1plus_card_l5',label:'1+ tarjeta',min:.25}
 ];
 for(const d of defsPlayer)for(const p of players){
  const avg=d.field==='avg_yellow_cards_l5'?Number(p.total_cards_l5||0)/Math.max(1,Number(p.games_l5)):Number(p[d.field]),hits=Number(p[d.hit]),n=Number(p.games_l5);
  if(Number.isFinite(avg)&&avg>=d.min&&Number.isFinite(hits)&&hits>=0&&n>=3&&hits/n>=.4)playerRows.push({player:p.player_name,team:p.team_name,label:d.label,avg,rate:hits/n,hits,n});
 }
 playerRows.sort((a,b)=>b.rate-a.rate||b.avg-a.avg);
 playerRows.slice(0,4).forEach(p=>summary.push({name:p.player+' · '+p.label,detail:p.team+' · '+f(p.avg)+' por partido · '+p.hits+'/'+p.n+' ('+Math.round(p.rate*100)+'%)',tier:'Tendencia individual',sort:p.rate*100+10}));
 const btts=Number(met.btts_pct),over15=Number(met.over_1_5_pct),over25=Number(met.over_2_5_pct);
 for(const [name,value] of [['Ambos marcan · modelo CANCHA',btts],['Más de 1,5 goles · modelo CANCHA',over15],['Más de 2,5 goles · modelo CANCHA',over25]]){
  if(Number.isFinite(value)&&value>=60)summary.push({name,detail:'Proyección '+f(value)+'% · muestra '+Number(payload.sample?.home||0)+' local / '+Number(payload.sample?.away||0)+' visitante',tier:'Modelo',sort:value});
 }
 summary.sort((a,b)=>b.sort-a.sort);
 let html='<section class="bet-tip bet-tip-summary" style="margin-top:16px;padding:14px;border:1px solid var(--line);border-radius:12px;background:rgba(30,45,58,.35)"><h3>🤖 Tips IA · predicción estadística</h3><p class="hint">Cruce de histórico de la competición (hasta 3 temporadas), rendimiento reciente, rival y modelo CANCHA. Se muestran frecuencias observadas cuando hay muestra suficiente.</p>';
 if(summary.length)html+='<ol class="ck">'+summary.slice(0,8).map(v=>'<li><span><b>'+e(v.name)+'</b><br><small class="hint">'+e(v.detail)+' · '+e(v.tier)+'</small></span></li>').join('')+'</ol>';
 else html+='<p class="hint">No hay líneas con respaldo estadístico suficiente en el histórico disponible. No se fuerzan recomendaciones.</p>';
 html+='<p class="hint">Las frecuencias describen partidos anteriores, no garantizan el resultado futuro. Los históricos de cada competición se mantienen separados; los mercados individuales solo aparecen si hay datos verificables del jugador.</p></section>';
 return html;
}
function renderFeat(filter=''){
  const entries=D.featured.map((x,idx)=>({x,idx})).filter(({x})=>{
    const hay=(x[0]+' '+T(x[2])[0]+' '+T(x[3])[0]).toLowerCase();
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
    const dayOk=D.activeDate===2||(D.activeDate===0?x[7]===today:x[7]===tomorrow);
    return dayOk&&hay.includes(filter.toLowerCase());
  });
  $('feat').innerHTML=entries.length?entries.map(({x,idx},i)=>`<button type="button" class="fc${i===0?' sel':''}" data-idx="${idx}"><div class="fm"><span>${e(x[0])}</span><span>${e(x[1])}</span></div><div class="fv">${cr(x[2],46)}<span>VS</span>${cr(x[3],46)}</div><div class="fn"><span class="team-name">${e(T(x[2])[0])}</span><span class="team-separator">–</span><span class="team-name">${e(T(x[3])[0])}</span></div><div class="pill ${x[6]}">${ic(x[4])}${e(x[5])}</div></button>`).join(''):`<p class="hint">Sin resultados para "${e(filter)}".</p>`;
  const first=entries[0]?.x;
  if(first){const fx=D._fixtures[Number(first._idx??entries[0].idx)];if(fx)renderAnalysis(fx);}
}

$('feat').addEventListener('click',ev=>{
  const b=ev.target.closest('.fc');if(!b)return;
  $('feat').querySelectorAll('.fc').forEach(x=>x.classList.remove('sel'));
  b.classList.add('sel');
  const x=D.featured[Number(b.dataset.idx)];
  if(x){const fx=D._fixtures[Number(b.dataset.idx)];if(fx)renderAnalysis(fx);}
});

/* Navegación con ratón: arrastrar y rueda vertical sobre el carrusel */
const rail=$('feat');
let mouseDown=false,dragged=false,startX=0,startScroll=0;
rail.addEventListener('mousedown',ev=>{
  if(ev.button!==0||ev.target.closest('button.fc')){if(ev.button!==0)return;}
  mouseDown=true;dragged=false;startX=ev.clientX;startScroll=rail.scrollLeft;rail.classList.add('is-dragging');
});
window.addEventListener('mousemove',ev=>{
  if(!mouseDown)return;
  const dx=ev.clientX-startX;
  if(Math.abs(dx)>4)dragged=true;
  if(dragged)rail.scrollLeft=startScroll-dx;
});
window.addEventListener('mouseup',()=>{if(mouseDown){mouseDown=false;rail.classList.remove('is-dragging');}});
rail.addEventListener('click',ev=>{
  if(dragged){ev.preventDefault();ev.stopPropagation();dragged=false;}
},true);
rail.addEventListener('wheel',ev=>{
  if(Math.abs(ev.deltaY)>Math.abs(ev.deltaX)&&rail.scrollWidth>rail.clientWidth){
    rail.scrollLeft+=ev.deltaY;ev.preventDefault();
  }
},{passive:false});

renderFeat();
const q=$('q')||document.querySelector('.search input');
if(q)q.addEventListener('input',ev=>renderFeat(ev.target.value));


$('keys').innerHTML=`<h3 style="color:#fff">${ic('bulb')}Claves del partido</h3><ul class="ck">${D.keys.map(k=>`<li>${ic('check')}<span>${e(k)}</span></li>`).join('')}</ul>`;
$('odds').innerHTML=`<h3>${ic('bars')}Cuotas verificadas · Betfair / Bet365</h3>${D.odds.length?`<div class="tw"><table class="od"><thead><tr><th>Casa</th><th>Cuota</th><th>Mercado</th><th>Selección</th></tr></thead><tbody>${D.odds.map(o=>`<tr><td>${e(o[0])}</td><td><b>${f(o[1],2)}</b></td><td>${e(o[2])}</td><td>${e(o[3])}</td></tr>`).join('')}</tbody></table></div>` :'<p class="hint">Sin cuotas verificadas disponibles para este partido.</p>'}`;
$('table').innerHTML=`<h3>${ic('ball')}Tabla de ${e(D.table.name)}<a href="#">Ver clasificación →</a></h3><div class="tw"><table class="lt"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>Pts</th><th>Forma</th></tr></thead><tbody>${D.table.rows.map(r=>`<tr><td>${r[0]}</td><td><span class="nm">${cr(r[1],22)}${e(T(r[1])[0])}</span></td><td>${r[2]}</td><td><b>${r[3]}</b></td><td>${frm(r[4],'mf')}</td></tr>`).join('')}</tbody></table></div>`;
renderScorers(D._fixtures[0]);
$('perf').innerHTML=`<h3>${ic('trend')}Rendimiento del modelo</h3><div class="pf"><div><div class="big">${f(D.accuracy)}%</div><div style="margin-top:6px">Acierto en ${e(D.season)}</div></div>${spark(D.model.series,110,60)}<ul><li>${ic('check')}Brier 1X2: ${f(D.model.brier,3)}</li><li>${ic('check')}Log Loss: ${f(D.model.logloss,2)}</li><li>${ic('check')}Muestras: ${f(D.model.n,0)}</li></ul></div>`;

})();
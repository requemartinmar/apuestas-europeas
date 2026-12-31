/* CANCHA · datos reales de Supabase. Sin datos de demostración. */
(function(){
'use strict';
const SUPABASE_URL='https://ieqwkcznmbvewtavbpbn.supabase.co';
const SUPABASE_KEY='sb_publishable_b1DCBTU0VrJz0pAY4Gx3lg_2mpCB-ev';
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const $=id=>document.getElementById(id);
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=1)=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d});
const dateKey=d=>{const x=new Date(d);return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(x)};
const dateLabel=d=>new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',weekday:'short',day:'2-digit',month:'short'}).format(new Date(d));
const timeLabel=d=>new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'}).format(new Date(d));
let serverNow=new Date();
let today=dateKey(serverNow);
const ICON={home:'M3 11l9-8 9 8v9h-6v-6H9v6H3z',trophy:'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',trend:'M3 17l6-6 4 4 8-8M15 7h6v6',bars:'M5 21V10M12 21V4M19 21v-8',globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20',star:'M12 2l3 7 7 .6-5.3 4.7 1.6 7.2-6.3-3.7-6.3 3.7 1.6-7.2L2 9.6 9 9z',hist:'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',info:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 11v6M12 7h.01',cal:'M5 4h14a2 2 0 0 1 2 2v13H3V6a2 2 0 0 1 2-2zM3 10h18M8 2v4M16 2v4',bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',user:'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',check:'M5 12l5 5 9-10',shield:'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5',flame:'M12 2s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8z',bulb:'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z',chart:'M4 20V10M10 20V4M16 20v-7M22 20H2',ball:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8l4 3-1.5 5h-5L8 11z'};
const ic=(n)=>'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(ICON[n]||ICON.ball)+'"/></svg>';
const state={competitions:[],matches:[],visible:[],selected:null,selectionVersion:0,selectedDate:today,competition:'all',search:'',prediction:null};
function setMsg(s,error){const el=$('demo');el.hidden=true;let node=$('connection-message');if(!node){node=document.createElement('div');node.id='connection-message';node.className='hint';$('tabs').after(node)}node.textContent=s;node.style.color=error?'#e98b8b':'var(--mu)'}
function teamName(m,side){const x=side==='home'?m.equipo_local:m.equipo_visitante;return x&&x.nombre||'Equipo sin nombre'}
function teamId(m,side){return side==='home'?m.equipo_local_id:m.equipo_visitante_id}
function badge(name,url){const initials=String(name||'?').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();return url?'<span class="cr" style="--c:#172b4d"><img src="'+esc(url)+'" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:50%"></span>':'<span class="cr" style="--c:#17345b">'+esc(initials)+'</span>'}
function compName(id){return (state.competitions.find(c=>String(c.id)===String(id))||{}).nombre||'Competición'}
function empty(title,sub){return '<h3>'+esc(title)+'</h3><p class="hint">'+esc(sub||'Datos no disponibles en Supabase para este apartado.')+'</p>'}
function activeMatches(){return state.matches.filter(m=>(state.competition==='all'||String(m.competid_id)===state.competition)&&dateKey(m.fecha_utc)===state.selectedDate).sort((a,b)=>new Date(a.fecha_utc)-new Date(b.fecha_utc))}
function renderNav(){
 const items=[['home','Inicio','match'],['trophy','Partidos','feat'],['trend','Predicciones','pred'],['bars','Estadísticas','recent'],['globe','Ligas','table'],['star','Goleadores','scorers'],['hist','Histórico','perf'],['info','Sobre CANCHA','match']];
 $('nav').innerHTML=items.map((n,i)=>'<button type="button"'+(i===0?' class="on"':'')+' data-target="'+n[2]+'">'+ic(n[0])+n[1]+'</button>').join('');
 $('nav').onclick=e=>{const b=e.target.closest('button[data-target]');if(!b)return;$('nav').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));$(b.dataset.target).scrollIntoView({behavior:'smooth',block:'start'})};
 $('i-search').innerHTML=ic('search');$('i-bell').innerHTML=ic('bell');$('i-user').innerHTML=ic('user');$('i-star').innerHTML=ic('star');
}
function renderDates(){
 const scoped=state.matches.filter(m=>(state.competition==='all'||String(m.competid_id)===state.competition)&&dateKey(m.fecha_utc)>=today);const dates=[...new Set(scoped.map(m=>dateKey(m.fecha_utc)))].sort();
 if(!dates.includes(state.selectedDate))dates.unshift(state.selectedDate);
 const show=dates.slice(0,7);
 $('tabs').innerHTML=show.map(d=>'<button type="button" class="tab'+(d===state.selectedDate?' on':'')+'" data-date="'+d+'" aria-pressed="'+(d===state.selectedDate)+'">'+ic('cal')+'<span>'+(d===today?'Hoy':dateLabel(d))+'<small>'+d.split('-').reverse().join('/')+'</small></span></button>').join('')+'<select id="competition-filter" class="tab" aria-label="Filtrar competición"><option value="all">Todas las competiciones</option>'+state.competitions.map(c=>'<option value="'+esc(c.id)+'"'+(String(c.id)===state.competition?' selected':'')+'>'+esc(c.nombre)+'</option>').join('')+'</select>'; 
 $('tabs').onclick=e=>{const b=e.target.closest('[data-date]');if(!b)return;state.selectedDate=b.dataset.date;render();loadDay().catch(err=>setMsg(err.message,true))};$('tabs').onchange=e=>{if(e.target.id!=='competition-filter')return;state.competition=e.target.value;const days=state.matches.filter(m=>(state.competition==='all'||String(m.competid_id)===state.competition)&&dateKey(m.fecha_utc)>=today).map(m=>dateKey(m.fecha_utc)).sort();if(!days.includes(state.selectedDate))state.selectedDate=days[0]||today;render()};
}
function renderFeatured(){
 const rows=activeMatches().filter(m=>m.estado!=='FINISHED');
 const list=(rows.length?rows:activeMatches()).slice(0,4);
 $('feat').innerHTML=list.length?list.map((m,i)=>'<button type="button" class="fc'+(String(m.id)===String(state.selected?.id)?' sel':'')+'" data-match="'+m.id+'"><div class="fm"><span>'+esc(compName(m.competid_id))+(m.jornada_nombre?' · '+esc(m.jornada_nombre):'')+'</span><span>· '+timeLabel(m.fecha_utc)+'</span></div><div class="fv">'+badge(teamName(m,'home'),m.equipo_local?.escudo_url)+'<span>VS</span>'+badge(teamName(m,'away'),m.equipo_visitante?.escudo_url)+'</div><div class="fn">'+esc(teamName(m,'home'))+' – '+esc(teamName(m,'away'))+'</div><div class="pill">'+(m.estado==='FINISHED'?'Finalizado':'Programado')+'</div></button>').join(''):empty('No hay partidos para esta fecha','Selecciona otro día o espera a la próxima jornada.');
 $('feat').onclick=e=>{const b=e.target.closest('[data-match]');if(!b)return;const m=state.matches.find(x=>String(x.id)===b.dataset.match);if(m)selectMatch(m)};
 if(!state.selected&&list[0])selectMatch(list[0]);
}
function selectMatch(m){state.selected=m;state.prediction=null;const version=++state.selectionVersion;renderFeatured();renderMatch();renderPerformance(m,version).catch(err=>{if(version===state.selectionVersion)$('perf').innerHTML=empty('Rendimiento del modelo',err.message)});loadMatchDetails(m,version).catch(err=>{if(version===state.selectionVersion)setMsg('Partido cargado; algunos detalles no están disponibles: '+err.message,true)})}
function renderMatch(){
 const m=state.selected;if(!m){$('match').innerHTML=empty('Selecciona un partido');return}
 const h=teamName(m,'home'),a=teamName(m,'away'),finished=m.estado==='FINISHED';
 const score=finished&&m.goles_local!=null&&m.goles_visitante!=null?m.goles_local+' – '+m.goles_visitante:'VS';
 $('match').innerHTML='<div class="mh"><span>'+ic('ball')+esc(compName(m.competid_id))+(m.jornada_nombre?' · '+esc(m.jornada_nombre):'')+'</span><span>'+esc(dateLabel(m.fecha_utc))+' · '+timeLabel(m.fecha_utc)+'</span></div><div class="vs"><div class="tm">'+badge(h,m.equipo_local?.escudo_url)+'<div><h4>'+esc(h)+'</h4><p class="hint">Local</p></div></div><span class="vsx">'+score+'</span><div class="tm r">'+badge(a,m.equipo_visitante?.escudo_url)+'<div><h4>'+esc(a)+'</h4><p class="hint">Visitante</p></div></div></div><div class="mi"><div class="l">Estado<b>'+esc(m.estado||'—')+'</b>Jornada<b style="margin:0">'+esc(m.jornada_nombre||m.jornada||'—')+'</b></div><div class="sc"><small>Resultado</small><b>'+score+'</b><small>'+ (finished?'Marcador oficial':'Pendiente de jugar')+'</small></div><div class="l r">Competición<b>'+esc(compName(m.competid_id))+'</b>Temporada<b style="margin:0">'+esc(m.temporada||'—')+'</b></div></div>';
}
function pct(v){return v==null?'—':fmt(v,1)+'%'}
function renderPred(snap){
 const payload=snap?.prediction_payload||{},x=payload.metrics||{},sample=payload.sample||{};
 const enough=Number(sample.home)>=5&&Number(sample.away)>=5;
 if(!snap||!enough){$('pred').innerHTML='<h3>'+ic('chart')+'Predicciones CANCHA</h3>'+empty('Pronóstico no disponible','No hay una predicción guardada con una muestra mínima de 5 partidos válidos por equipo.');return}
 const rows=[['1 · Local',x.home_win_pct],['X · Empate',x.draw_pct],['2 · Visitante',x.away_win_pct],['+1,5 goles',x.over_1_5_pct],['+2,5 goles',x.over_2_5_pct],['Ambos marcan',x.btts_pct]];
 $('pred').innerHTML='<h3>'+ic('chart')+'Predicciones CANCHA</h3>'+rows.map(r=>'<div class="pr"><div class="t"><span>'+r[0]+'</span><span>'+pct(r[1])+'</span></div>'+ (r[1]==null?'<p class="hint">No disponible</p>':'<div class="bar"><i style="width:'+Math.max(0,Math.min(100,Number(r[1])))+'%"></i></div>')+'</div>').join('')+'<div class="met" style="margin-top:12px"><div><small>Goles esperados</small><b>'+fmt(x.expected_goals)+'</b></div><div><small>Tiros a puerta</small><b>'+fmt(x.expected_shots_on_target)+'</b></div><div><small>Córners</small><b>'+fmt(x.expected_corners)+'</b></div><div><small>Tarjetas</small><b>'+fmt(x.expected_cards)+'</b></div></div><div class="cf">'+ic('shield')+'Confianza: '+(Math.min(Number(sample.home),Number(sample.away))>=10?'Muestra ≥ 10':'Muestra limitada')+'</div><p class="hint">Marcador estimado: '+esc(payload.scoreline||'No disponible')+' · Muestra local '+esc(sample.home)+' / visitante '+esc(sample.away)+'</p>';
}
function renderOdds(rows,match){
 const home=String(teamName(match,'home')||'').toLowerCase().replace(/\b(fc|cf|afc|cfc|sc)\b/g,'').trim();
 const away=String(teamName(match,'away')||'').toLowerCase().replace(/\b(fc|cf|afc|cfc|sc)\b/g,'').trim();
 const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\b(fc|cf|afc|cfc|sc)\b/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 const matchName=(selection,name)=>{const a=norm(selection),b=norm(name);return !!a&&!!b&&(a===b||a.startsWith(b)||b.startsWith(a))};
 const allowed=(rows||[]).filter(r=>/betfair|bet365/i.test(r.casa_apuestas||r.proveedor||'')&&!/lay/i.test(r.mercado||'')&&(/1x2|h2h|resultado/i.test(r.mercado||'')));
 const newest=allowed.reduce((v,r)=>Math.max(v,new Date(r.hora_captura||0).getTime()||0),0);
 const fresh=allowed.filter(r=>new Date(r.hora_captura||0).getTime()>=serverNow.getTime()-24*60*60*1000);
 if(!fresh.length){
  const stamp=newest?new Date(newest).toLocaleString('es-ES'):'sin captura registrada';
  $('odds').innerHTML='<h3>'+ic('bars')+'Cuotas de mercado</h3>'+empty('No hay cuotas recientes','La última captura disponible es '+stamp+'. No se muestran como cuotas actuales.');return;
 }
 const map=new Map();fresh.sort((a,b)=>new Date(b.hora_captura||0)-new Date(a.hora_captura||0)).forEach(r=>{const k=r.casa_apuestas||r.proveedor;if(!map.has(k))map.set(k,[]);map.get(k).push(r)});
 const lines=[];map.forEach((items,k)=>{const vals={};items.forEach(r=>{const s=String(r.seleccion||'').toLowerCase().trim();if(['x','draw','empate'].includes(s))vals.draw=r.cuota;else if(matchName(s,home))vals.one=r.cuota;else if(matchName(s,away))vals.two=r.cuota});lines.push([k,vals.one,vals.draw,vals.two])});
 $('odds').innerHTML='<h3>'+ic('bars')+'Cuotas de mercado</h3>'+(lines.length?'<div class="tw"><table class="od"><thead><tr><th>Casa</th><th>1</th><th>X</th><th>2</th></tr></thead><tbody>'+lines.map(r=>'<tr><td>'+esc(r[0])+'</td><td>'+fmt(r[1],2)+'</td><td>'+fmt(r[2],2)+'</td><td>'+fmt(r[3],2)+'</td></tr>').join('')+'</tbody></table></div><p class="hint">Capturas de las últimas 24 horas · Betfair / Bet365</p>':empty('Cuotas no disponibles','No hay cuotas 1X2 válidas para este partido.'));
}
function avg(list,key){const v=list.map(x=>x?.[key]).filter(x=>x!=null&&Number.isFinite(Number(x))).map(Number);return v.length? v.reduce((a,b)=>a+b,0)/v.length:null}
function renderRecent(home,away,statsH,statsA){
 const metrics=[['Goles', 'gf'],['Tiros','shots'],['T. puerta','sot'],['Córners','corners'],['Tarjetas','cards']];
 const mk=(name,stats)=>'<div><h4>'+esc(name)+'</h4><div class="met">'+metrics.map((m,i)=>'<div><small>'+m[0]+'</small><b>'+fmt(stats[i])+'</b></div>').join('')+'</div></div>';
 $('recent').innerHTML='<h3>'+ic('bars')+'Estadísticas recientes <span class="unit">· últimos 5 partidos de la misma competición</span></h3><div class="rs">'+mk(home,statsH)+mk(away,statsA)+'</div>';
}
function renderKeys(m,snap,stats,model){
 const list=[],home=teamName(m,'home'),away=teamName(m,'away');
 const f=v=>v==null?'—':Number(v).toFixed(1).replace('.',',');
 if(model?.h&&model?.a){
  const h=model.h,a=model.a;
  list.push('Muestra histórica del modelo: '+h.n+' partidos de '+home+' y '+a.n+' de '+away+'.');
  if(h.n>=5&&a.n>=5){
   list.push(home+' (local): '+f(h.gf)+' goles a favor y '+f(h.ga)+' en contra por partido.');
   list.push(away+' (visitante): '+f(a.gf)+' goles a favor y '+f(a.ga)+' en contra por partido.');
   list.push('Medias recientes · remates: '+f(h.shots)+' / '+f(a.shots)+' · a puerta: '+f(h.sot)+' / '+f(a.sot)+'.');
   list.push('Medias recientes · córners: '+f(h.corner)+' / '+f(a.corner)+' · tarjetas: '+f(h.card)+' / '+f(a.card)+'.');
   const dif=(x,y)=>x!=null&&y!=null&&Math.abs(Number(x)-Number(y))>=0.5;
   if(dif(h.gf,a.gf))list.push((h.gf>a.gf?home:away)+' presenta mayor producción goleadora reciente.');
   if(dif(h.ga,a.ga))list.push((h.ga<a.ga?home:away)+' llega con mejor dato defensivo: encaja menos goles por partido.');
   if(dif(h.sot,a.sot))list.push((h.sot>a.sot?home:away)+' genera más remates a puerta de media.');
   if(dif(h.corner,a.corner))list.push((h.corner>a.corner?home:away)+' obtiene más córners de media.');
  }else list.push('La muestra histórica no alcanza los 5 partidos por equipo exigidos por el modelo; no se extraen conclusiones adicionales.');
 }else list.push('No hay datos históricos suficientes o equivalencias de equipos para reproducir el análisis de Telegram.');
 
 if(m.estado==='FINISHED'&&!stats)list.push('Estadísticas del encuentro aún no recibidas desde la fuente de datos.');
 if(m.estado!=='FINISHED')list.push('Partido pendiente: las estadísticas propias del encuentro se añadirán cuando se dispute y la fuente las publique.');
 $('keys').innerHTML='<h3>'+ic('bulb')+'Claves del partido</h3><ul class="ck">'+list.map(x=>'<li>'+ic('check')+'<span>'+esc(x)+'</span></li>').join('')+'</ul>';
}
async function loadMatchDetails(m,version){
 const id=Number(m.id);
 const [snapR,oddsR,statsR]=await Promise.all([
  db.from('cancha_prediction_snapshots').select('match_id,prediction_payload,actual_payload,status,captured_at').eq('match_id',id).order('captured_at',{ascending:false}).limit(1),
  db.from('cuotas_mercado').select('casa_apuestas,mercado,seleccion,cuota,proveedor,hora_captura').eq('partido_id',id).order('hora_captura',{ascending:false}).limit(300),
  db.from('estadisticas_partido').select('*').eq('partido_id',id).maybeSingle()
 ]);
 if(version!==state.selectionVersion)return;
 if(snapR.error&&snapR.error.code!=='PGRST116')console.warn('Snapshots:',snapR.error.message);
 const snap=(snapR.data||[])[0]||null;state.prediction=snap;
 renderPred(snap);renderOdds(oddsR.data||[],m);
 const hId=teamId(m,'home'),aId=teamId(m,'away');
 const [hR,aR]=await Promise.all([
  db.from('partidos').select('id,fecha_utc,goles_local,goles_visitante,equipo_local_id,equipo_visitante_id,estadisticas:estadisticas_partido(*)').eq('competid_id',m.competid_id).eq('temporada',m.temporada).eq('estado','FINISHED').or('equipo_local_id.eq.'+hId+',equipo_visitante_id.eq.'+hId).lt('fecha_utc',m.fecha_utc).order('fecha_utc',{ascending:false}).limit(5),
  db.from('partidos').select('id,fecha_utc,goles_local,goles_visitante,equipo_local_id,equipo_visitante_id,estadisticas:estadisticas_partido(*)').eq('competid_id',m.competid_id).eq('temporada',m.temporada).eq('estado','FINISHED').or('equipo_local_id.eq.'+aId+',equipo_visitante_id.eq.'+aId).lt('fecha_utc',m.fecha_utc).order('fecha_utc',{ascending:false}).limit(5)
 ]);
 if(version!==state.selectionVersion)return;
 const calc=(rows,tid)=>{const s=rows||[];const st=x=>Array.isArray(x.estadisticas)?x.estadisticas[0]:x.estadisticas;return [avg(s.map(x=>({v:Number(x.equipo_local_id)===Number(tid)?x.goles_local:x.goles_visitante})), 'v'),avg(s.map(x=>({v:Number(x.equipo_local_id)===Number(tid)?st(x)?.tiros_totales_local:st(x)?.tiros_totales_visitante})), 'v'),avg(s.map(x=>({v:Number(x.equipo_local_id)===Number(tid)?st(x)?.tiros_puerta_local:st(x)?.tiros_puerta_visitante})), 'v'),avg(s.map(x=>({v:Number(x.equipo_local_id)===Number(tid)?st(x)?.corners_local:st(x)?.corners_visitante})), 'v'),avg(s.map(x=>({v:Number(x.equipo_local_id)===Number(tid)?(Number(st(x)?.tarjetas_amarillas_local||0)+Number(st(x)?.tarjetas_rojas_local||0)):(Number(st(x)?.tarjetas_amarillas_visitante||0)+Number(st(x)?.tarjetas_rojas_visitante||0))})), 'v')];};
 const statsH=calc(hR.data,hId),statsA=calc(aR.data,aId);renderRecent(teamName(m,'home'),teamName(m,'away'),statsH,statsA);
 const aliasR=await db.from('equipo_alias').select('equipo_id,hist_league,hist_team').in('equipo_id',[hId,aId]);
 let model=null;
 if(!aliasR.error&&aliasR.data?.length){
  const ah=aliasR.data.find(x=>String(x.equipo_id)===String(hId)),aa=aliasR.data.find(x=>String(x.equipo_id)===String(aId));
  if(ah?.hist_league&&ah.hist_league===aa?.hist_league&&ah.hist_team&&aa.hist_team){
   const rpcR=await db.rpc('get_historical_model_inputs',{p_league_codes:[ah.hist_league],p_teams:[ah.hist_team,aa.hist_team],p_before_date:today});
   if(!rpcR.error){
    const data=Array.isArray(rpcR.data)?rpcR.data[0]:rpcR.data,rows=(data?.matches||[]).slice().sort((x,y)=>String(y.match_date).localeCompare(String(x.match_date)));
    const valid=x=>x.home_goals!=null&&x.away_goals!=null&&Number.isInteger(Number(x.home_goals))&&Number.isInteger(Number(x.away_goals))&&Number(x.home_goals)>=0&&Number(x.away_goals)>=0;
    const team=(name,venue)=>{
     const all=rows.filter(x=>valid(x)&&x.match_date<dateKey(m.fecha_utc)&&(x.home_team===name||x.away_team===name)).slice(0,12);
     const at=all.filter(x=>venue==='home'?x.home_team===name:x.away_team===name).slice(0,8);
     const val=(x,k)=>{const isHome=x.home_team===name;if(k==='gf')return isHome?x.home_goals:x.away_goals;if(k==='ga')return isHome?x.away_goals:x.home_goals;if(k==='shots')return isHome?x.home_shots:x.away_shots;if(k==='sot')return isHome?x.home_shots_on_target:x.away_shots_on_target;if(k==='corner')return isHome?x.home_corners:x.away_corners;if(k==='card'){const y=isHome?x.home_yellow:x.away_yellow,z=isHome?x.home_red:x.away_red;return y==null&&z==null?null:Number(y??0)+Number(z??0)}return null};
     const mean=values=>{const nums=values.filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number);return nums.length?nums.reduce((sum,v)=>sum+v,0)/nums.length:null};
     const metric=k=>{const x=mean(all.map(r=>val(r,k))),y=mean(at.map(r=>val(r,k)));return y!=null&&at.length>=3&&x!=null?.7*y+.3*x:y??x};
     return {n:all.length,gf:metric('gf'),ga:metric('ga'),shots:metric('shots'),sot:metric('sot'),corner:metric('corner'),card:metric('card')};
    };
    const h=team(ah.hist_team,'home'),a=team(aa.hist_team,'away');model={h,a};
   }
  }
 }
 if(version!==state.selectionVersion)return;
 renderKeys(m,snap,statsR.data,model);
 if(statsR.data){$('recent').insertAdjacentHTML('beforeend','<p class="hint">Estadísticas del encuentro seleccionado · '+esc(statsR.data.fuente||'fuente no especificada')+'</p>')}
}
async function renderTable(m,version){
 const {data,error}=await db.from('partidos').select('equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado,jornada,jornada_nombre').eq('competid_id',m.competid_id).eq('temporada',m.temporada).eq('estado','FINISHED').limit(1000);
 if(error)throw error;
 if(version!==state.selectionVersion)return;
 const teams=new Map();(data||[]).forEach(x=>{[[x.equipo_local_id,x.goles_local,x.goles_visitante],[x.equipo_visitante_id,x.goles_visitante,x.goles_local]].forEach(v=>{if(v[0]==null)return;const t=teams.get(String(v[0]))||{id:v[0],pj:0,w:0,d:0,l:0,gf:0,ga:0,pts:0};t.pj++;if(v[1]!=null&&v[2]!=null){t.gf+=v[1];t.ga+=v[2];if(v[1]>v[2]){t.w++;t.pts+=3}else if(v[1]===v[2]){t.d++;t.pts++}else t.l++}teams.set(String(v[0]),t)})});
 const domesticTeamCount=teams.size;const roundNumbers=(data||[]).map(x=>Number(String(x.jornada??x.jornada_nombre??'').match(/\d+/)?.[0]||0)).filter(x=>Number.isFinite(x)&&x>0);const latestRound=roundNumbers.length?Math.max(...roundNumbers):0;const minPlayed=teams.size?Math.min(...[...teams.values()].map(x=>x.pj)):0;if([18,20].includes(domesticTeamCount)&&latestRound>=8&&minPlayed<latestRound-2){$('table').innerHTML='<h3>'+ic('ball')+'Clasificación · '+esc(compName(m.competid_id))+'</h3>'+empty('Clasificación incompleta','El histórico solo cubre '+minPlayed+' partidos por equipo, pero el calendario ya alcanza la jornada '+latestRound+'. Ocultamos la tabla para no mostrar posiciones ni puntos engañosos. Primero hay que recuperar los resultados que faltan.');return;}const ids=[...teams.values()].map(x=>x.id);const names={};if(ids.length){const {data:es}=await db.from('equipos').select('id,nombre,escudo_url').in('id',ids);(es||[]).forEach(x=>names[String(x.id)]=x)}
 if(version!==state.selectionVersion)return;
 const rows=[...teams.values()].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf).slice(0,20);
 $('table').innerHTML='<h3>'+ic('ball')+'Clasificación · '+esc(compName(m.competid_id))+'</h3>'+(rows.length?'<div class="tw"><table class="lt"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>Pts</th><th>DG</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><span class="nm">'+badge(names[String(r.id)]?.nombre,names[String(r.id)]?.escudo_url)+esc(names[String(r.id)]?.nombre||'Equipo')+'</span></td><td>'+r.pj+'</td><td><b>'+r.pts+'</b></td><td>'+ (r.gf-r.ga)+'</td></tr>').join('')+'</tbody></table></div>':empty('Clasificación no disponible')) ;
}
async function renderScorers(m,version){
 const {data:games}=await db.from('partidos').select('id').eq('competid_id',m.competid_id).eq('temporada',m.temporada).eq('estado','FINISHED').limit(1000);
 if(version!==state.selectionVersion)return;
 const ids=(games||[]).map(x=>x.id);if(!ids.length){$('scorers').innerHTML=empty('Goleadores','No hay partidos finalizados para esta competición.');return}
 const {data,error}=await db.from('partido_eventos').select('partido_id,jugador,equipo,tipo,detalle').in('partido_id',ids).limit(5000);
 if(error)throw error;
 if(version!==state.selectionVersion)return;
 const goalEvents=(data||[]).filter(x=>{const t=(String(x.tipo||'')+' '+String(x.detalle||'')).toLowerCase();return !/own.?goal|autogol/.test(t)&&(/goal|gol|penalt[ií]/.test(t))&&x.jugador&&String(x.jugador).trim()});
 const covered=new Set(goalEvents.map(x=>String(x.partido_id))).size,coverage=ids.length?covered/ids.length:0;
 const counts=new Map();goalEvents.forEach(x=>{const k=String(x.jugador).trim();counts.set(k,(counts.get(k)||0)+1)});
 const top=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5);
 $('scorers').innerHTML='<h3>'+ic('ball')+'Goleadores · '+esc(compName(m.competid_id))+'</h3>'+(coverage<0.7?empty('Cobertura insuficiente para publicar el ranking','Hay eventos de gol registrados en '+covered+' de '+ids.length+' partidos finalizados ('+fmt(coverage*100,1)+'%). No mostramos una clasificación parcial como si fuese completa.'):(top.length?'<div class="tw"><table class="lt"><thead><tr><th>#</th><th>Jugador</th><th>G</th></tr></thead><tbody>'+top.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x[0])+'</td><td><b>'+x[1]+'</b></td></tr>').join('')+'</tbody></table></div><p class="hint">Eventos de gol oficiales guardados en Supabase · cobertura '+covered+'/'+ids.length+' partidos.</p>':empty('Goleadores no disponibles','No se han encontrado eventos de gol registrados para esta competición.')));
}
async function renderPerformance(match,version){
 if(!match){$('perf').innerHTML=empty('Rendimiento del modelo','Selecciona un partido para consultar el rendimiento de su competición.');return}
 const {data,error}=await db.from('cancha_prediction_snapshots').select('status,actual_payload,prediction_payload').eq('competition_id',Number(match.competid_id)).eq('status','SETTLED').limit(1000);
 if(error){$('perf').innerHTML=empty('Rendimiento del modelo','No se pudo consultar el histórico de predicciones.');return}
 if(version!==state.selectionVersion)return;
 const rows=data||[];const score={oneXtwo:{ok:0,n:0},over15:{ok:0,n:0},over25:{ok:0,n:0},btts:{ok:0,n:0}};
 rows.forEach(r=>{const p=r.prediction_payload||{},m=p.metrics||{},a=r.actual_payload||{};const probs=[['home',Number(m.home_win_pct)],['draw',Number(m.draw_pct)],['away',Number(m.away_win_pct)]].filter(x=>Number.isFinite(x[1]));if(a.result&&probs.length===3){probs.sort((x,y)=>y[1]-x[1]);score.oneXtwo.n++;if(probs[0][0]===String(a.result).toLowerCase())score.oneXtwo.ok++}const goals=Number(a.total_goals??(Number(a.home_goals)+Number(a.away_goals)));if(Number.isFinite(goals)){if(m.over_1_5_pct!=null){score.over15.n++;if((Number(m.over_1_5_pct)>=50)===(goals>=2))score.over15.ok++}if(m.over_2_5_pct!=null){score.over25.n++;if((Number(m.over_2_5_pct)>=50)===(goals>=3))score.over25.ok++}if(m.btts_pct!=null&&a.home_goals!=null&&a.away_goals!=null){score.btts.n++;if((Number(m.btts_pct)>=50)===((Number(a.home_goals)>0)&&(Number(a.away_goals)>0)))score.btts.ok++}}});
 const rate=x=>x.n?fmt(x.ok/x.n*100,1)+'%':'—';
 $('perf').innerHTML='<h3>'+ic('trend')+'Rendimiento · '+esc(compName(match.competid_id))+'</h3><div class="pf"><div><div class="big">'+rows.length+'</div><div style="margin-top:6px">Predicciones liquidadas</div></div><ul><li>'+ic('check')+'1X2: <b>'+rate(score.oneXtwo)+'</b> <span class="hint">('+score.oneXtwo.ok+'/'+score.oneXtwo.n+')</span></li><li>'+ic('check')+'Más de 1,5: <b>'+rate(score.over15)+'</b> <span class="hint">('+score.over15.ok+'/'+score.over15.n+')</span></li><li>'+ic('check')+'Más de 2,5: <b>'+rate(score.over25)+'</b> <span class="hint">('+score.over25.ok+'/'+score.over25.n+')</span></li><li>'+ic('check')+'Ambos marcan: <b>'+rate(score.btts)+'</b> <span class="hint">('+score.btts.ok+'/'+score.btts.n+')</span></li></ul></div><p class="hint">Acierto binario por mercado: se considera acertado si la probabilidad publicada era ≥ 50% y el resultado se produjo (o no) según corresponda. No equivale a rentabilidad ni a calibración del modelo.</p>';
}
async function loadDay(){
 const matches=state.matches.filter(m=>(state.competition==='all'||String(m.competid_id)===state.competition)&&dateKey(m.fecha_utc)===state.selectedDate);
 if(matches.length){if(!state.selected||!matches.some(m=>String(m.id)===String(state.selected.id)))selectMatch(matches.find(m=>m.estado!=='FINISHED')||matches[0]);}
 else {state.selected=null;renderMatch();$('pred').innerHTML=empty('Predicciones CANCHA');$('keys').innerHTML=empty('Claves del partido');$('odds').innerHTML=empty('Cuotas de mercado');$('recent').innerHTML=empty('Estadísticas recientes');}
}
async function loadAll(){
 setMsg('Obteniendo hora oficial y conectando con Supabase…',false);
 const clock=await db.rpc('cancha_server_time');
 if(clock.error)throw new Error('No se pudo obtener la hora oficial de Supabase: '+clock.error.message);
 const clockValue=Array.isArray(clock.data)?clock.data[0]:clock.data;
 serverNow=new Date(clockValue);
 if(!Number.isFinite(serverNow.getTime()))throw new Error('Supabase devolvió una hora no válida.');
 today=dateKey(serverNow);
 const {data:comps,error:ce}=await db.from('competiciones').select('id,nombre,temporada_actual,activo').eq('activo',true).order('nombre');
 if(ce)throw ce;state.competitions=comps||[];
 const ids=state.competitions.map(c=>String(c.id));if(!ids.length)throw new Error('No hay competiciones activas visibles.');
 const from=new Date(serverNow.getTime()-14*86400000).toISOString(),to=new Date(serverNow.getTime()+30*86400000).toISOString();
 const {data,error}=await db.from('partidos').select('id,competid_id,temporada,jornada,jornada_nombre,fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre,escudo_url),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre,escudo_url)').in('competid_id',ids).gte('fecha_utc',from).lte('fecha_utc',to).order('fecha_utc',{ascending:true}).limit(1000);
 if(error)throw error;state.matches=data||[];
 const next=state.matches.filter(m=>m.estado!=='FINISHED'&&new Date(m.fecha_utc).getTime()>serverNow.getTime()).sort((a,b)=>new Date(a.fecha_utc)-new Date(b.fecha_utc))[0];
 const pendingToday=state.matches.filter(m=>m.estado!=='FINISHED'&&dateKey(m.fecha_utc)===today&&new Date(m.fecha_utc).getTime()>serverNow.getTime()).sort((a,b)=>new Date(a.fecha_utc)-new Date(b.fecha_utc));
 state.selectedDate=pendingToday.length?today:(next?dateKey(next.fecha_utc):today);
 state.visible=state.matches;renderNav();renderDates();render();
 setMsg(state.matches.length+' partidos cargados · '+state.competitions.length+' competiciones activas · Supabase conectado',false);
}
function render(){
 renderDates();
 const q=state.search.toLowerCase();
 const cards=activeMatches().filter(m=>(teamName(m,'home')+' '+teamName(m,'away')+' '+compName(m.competid_id)).toLowerCase().includes(q));
 const list=(cards.filter(m=>m.estado!=='FINISHED').length?cards.filter(m=>m.estado!=='FINISHED'):cards).slice(0,4);
 $('feat').innerHTML=list.length?list.map(m=>'<button type="button" class="fc'+(String(m.id)===String(state.selected?.id)?' sel':'')+'" data-match="'+m.id+'"><div class="fm"><span>'+esc(compName(m.competid_id))+(m.jornada_nombre?' · '+esc(m.jornada_nombre):'')+'</span><span>· '+timeLabel(m.fecha_utc)+'</span></div><div class="fv">'+badge(teamName(m,'home'),m.equipo_local?.escudo_url)+'<span>VS</span>'+badge(teamName(m,'away'),m.equipo_visitante?.escudo_url)+'</div><div class="fn">'+esc(teamName(m,'home'))+' – '+esc(teamName(m,'away'))+'</div><div class="pill">'+(m.estado==='FINISHED'?'Finalizado':'Programado')+'</div></button>').join(''):empty('No hay partidos para esta fecha','Prueba otra fecha o competición.');
 $('feat').onclick=e=>{const b=e.target.closest('[data-match]');if(!b)return;const m=state.matches.find(x=>String(x.id)===b.dataset.match);if(m)selectMatch(m)};
 if(state.selected&&list.some(m=>String(m.id)===String(state.selected.id))){renderMatch()}else if(list[0])selectMatch(list[0]);else{state.selected=null;state.prediction=null;state.selectionVersion++;renderMatch();$('pred').innerHTML=empty('Predicciones CANCHA','No hay partidos para los filtros seleccionados.');$('keys').innerHTML=empty('Claves del partido');$('odds').innerHTML=empty('Cuotas de mercado');$('recent').innerHTML=empty('Estadísticas recientes');$('table').innerHTML=empty('Clasificación');$('scorers').innerHTML=empty('Goleadores');$('perf').innerHTML=empty('Rendimiento del modelo');}
 if(state.selected){renderTable(state.selected,state.selectionVersion).catch(e=>$('table').innerHTML=empty('Clasificación no disponible',e.message));renderScorers(state.selected,state.selectionVersion).catch(e=>$('scorers').innerHTML=empty('Goleadores no disponibles',e.message));}
}
$('q').addEventListener('input',e=>{state.search=e.target.value;render()});
['i-bell','i-user'].forEach(id=>$(id).addEventListener('click',()=>setMsg('Esta función estará disponible cuando se configure el acceso de usuario.',false)));
loadAll().catch(err=>{console.error('CANCHA Supabase:',err);setMsg('Error de conexión con Supabase: '+err.message,true);$('feat').innerHTML=empty('No se pudieron cargar los partidos',err.message);$('match').innerHTML=empty('Sin conexión con Supabase');});
})();
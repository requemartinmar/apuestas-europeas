// Bot Quant CANCHA — refactor candidato (sin cuotas ni motores de arbitraje)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CANCHA_LOOKAHEAD_DAYS, buildNoUpcomingCanchaMessage, getCanchaWindow } from "./cancha-window.ts";
import { formatUpcomingFixturesMessages } from "./upcoming-fixtures.ts";
import { evaluatePredictionOutcome, findUniqueFixtureMatch } from "./settlement.ts";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TELEGRAM_WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
const TZ = "Europe/Madrid";
const MIN_GAMES_KNOWN = 5;
const KEYBOARD = {
  keyboard: [
    ["⚽ CANCHA", "🏆 TOP 3 CANCHA"],
    ["📅 PRÓXIMOS PARTIDOS", "🔎 BUSCAR PARTIDO"],
    ["🎯 Comparativa y aciertos", "📈 Resumen"],
    ["🎯 TIPS DE JUGADORES"],
    ["📋 Resultados", "📊 Clasificación"]
  ].map((row) => row.map((text) => ({ text }))),
  resize_keyboard: true,
};
async function getBettingSession(chatId: string) {
  const { data, error } = await supabase.from("betting_sessions")
    .select("session_data, expires_at")
    .eq("telegram_chat_id", chatId)
    .maybeSingle();

  if (error) {
    throw new Error(`Error leyendo sesión de apuestas: ${error.message}`);
  }

  if (!data || new Date(data.expires_at) <= new Date()) return null;

  return data.session_data;
}

async function saveBettingSession(
  chatId: string,
  sessionData: Record<string, unknown>
) {
  const { data, error } = await supabase.from("betting_sessions").upsert({
    telegram_chat_id: chatId,
    session_data: sessionData,
    updated_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  });

  if (error) {
    throw new Error(`Error guardando sesión de apuestas: ${error.message}`);
  }

  return data;
}

async function deleteBettingSession(chatId: string) {
  const { data, error } = await supabase.from("betting_sessions")
    .delete()
    .eq("telegram_chat_id", chatId);

  if (error) {
    throw new Error(`Error eliminando sesión de apuestas: ${error.message}`);
  }

  return data;
}

function esc(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function normalizeName(name: string): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const COUNTRY_CODES = new Set([
  "eng", "esp", "ita", "ger", "fra", "por", "ned", "bel", "sui", "sco", "den", "aut", "nor", "srb",
  "ukr", "tur", "gre", "aze", "mco", "cro", "cze", "cyp", "isr", "kaz", "pol", "swe", "svk", "svn",
  "hun", "bul", "rou", "lux", "irl", "nir", "wal", "fin", "isl", "blr", "mda", "mkd", "alb", "bih",
  "mlt", "geo", "arm", "lva", "ltu", "est", "and",
]);
const STOP_TOKENS = new Set([
  "fc", "cf", "sc", "ac", "as", "afc", "ssc", "bc", "bsc", "fk", "kv", "sk", "pae", "sfp", "osc",
  "club", "de", "cd", "ud", "sd", "rcd", "ca", "the", "rc", "sv", "vfb", "vfl", "fsv", "and",
]);
const TEAM_ALIASES: Record<string, string> = {
  "ath madrid": "atletico madrid", "ath bilbao": "athletic bilbao",
  "athletic club": "athletic bilbao", "betis": "real betis",
  "sociedad": "real sociedad", "celta": "celta vigo",
  "vallecano": "rayo vallecano", "espanol": "espanyol",
  "oviedo": "real oviedo", "valladolid": "real valladolid",
  "deportivo alaves": "alaves", "internazionale milano": "inter",
  "inter milan": "inter", "bayern munchen": "bayern munich",
  "stade brestois": "brest", "sport lisboa e benfica": "benfica",
  "sporting clube portugal": "sporting cp", "psv eindhoven": "psv",
  "feyenoord rotterdam": "feyenoord", "kobenhavn": "copenhagen",
  "crvena zvezda": "red star belgrade", "olympiakos": "olympiacos",
  "qarabag agdam": "qarabag", "psg": "paris saint germain",
  "sporting lisbon": "sporting cp", "racing lens": "lens",
  "olympiakos piraeus": "olympiacos", "red bull salzburg": "salzburg",
  "rb salzburg": "salzburg", "aek athens": "aek",
  "manchester united": "man utd", "man united": "man utd",
  "tottenham hotspur": "tottenham", "wolverhampton wanderers": "wolves",
  "borussia dortmund": "dortmund", "borussia monchengladbach": "monchengladbach",
  "rb leipzig": "leipzig", "bayer 04 leverkusen": "leverkusen",
  "ac milan": "milan",
};

function teamKey(name: string): string {
  const plain = (name ?? "")
    .toLowerCase()
    .replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/ł/g, "l").replace(/đ/g, "d")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, " ").trim();
  let tokens = plain.split(" ").filter((t) => t && !/^\d+$/.test(t));
  if (tokens.length > 1 && COUNTRY_CODES.has(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1);
  const stripped = tokens.filter((t) => !STOP_TOKENS.has(t));
  const base = (stripped.length > 0 ? stripped : tokens).join(" ");
  return (TEAM_ALIASES[base] ?? base).replace(/ /g, "");
}

function addMadridCalendarDays(dateText: string, days: number): string {
  const [y, m, d] = dateText.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function madridMidnightUtc(dateText: string): Date {
  const [y, m, d] = dateText.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  let guess = target;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
    );
    const represented = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    guess += target - represented;
  }
  return new Date(guess);
}

async function getBetFixturesForDate(dateText: string) {
  const start = madridMidnightUtc(dateText);
  const end = madridMidnightUtc(addMadridCalendarDays(dateText, 1));

  const { data, error } = await supabase
    .from("partidos")
    .select("id,fecha_utc,jornada,estado,competid_id,jornada_nombre,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .gte("fecha_utc", start.toISOString())
    .lt("fecha_utc", end.toISOString())
    .order("fecha_utc", { ascending: true })
    .limit(100);

  if (error) throw new Error("Selector de partidos: " + error.message);
  return data ?? [];
}

async function showBetFixturesForDate(
  chatId: number | string,
  dateText: string,
  availableDates: string[],
) {
  const fixtures = await getBetFixturesForDate(dateText);

  if (!fixtures.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "No hay partidos disponibles para ese día. Elige otra fecha.",
    });
    return;
  }

  const grouped = new Map<string, any[]>();
  for (const fixture of fixtures) {
    const competition = (fixture.competicion as any)?.[0]?.nombre ?? (fixture.competicion as any)?.nombre ?? "Competición sin nombre";
    if (!grouped.has(competition)) grouped.set(competition, []);
    grouped.get(competition)!.push(fixture);
  }

  const lines = [`⚽ PARTIDOS DEL ${dateText.split("-").reverse().join("/")}`, ""];
  for (const [competition, matches] of grouped) {
    lines.push(`🏆 ${competition}`);
    for (const match of matches) {
      const home = (match.equipo_local as any)?.[0]?.nombre ?? (match.equipo_local as any)?.nombre ?? "Local";
      const away = (match.equipo_visitante as any)?.[0]?.nombre ?? (match.equipo_visitante as any)?.nombre ?? "Visitante";
      lines.push(`• ${fmtTime(new Date(match.fecha_utc))} — ${home} - ${away}`);
    }
    lines.push("");
  }
  lines.push("Selecciona un partido en los botones inferiores.");

  const keyboard: string[][] = [];
  for (const match of fixtures.slice(0, 50)) {
    const home = (match.equipo_local as any)?.[0]?.nombre ?? (match.equipo_local as any)?.nombre ?? "Local";
    const away = (match.equipo_visitante as any)?.[0]?.nombre ?? (match.equipo_visitante as any)?.nombre ?? "Visitante";
    const label = `⚽ ${(home + " - " + away).slice(0, 42)} #${match.id}`;
    keyboard.push([label]);
  }

  const otherDates = availableDates.filter((d) => d !== dateText);
  for (let i = 0; i < otherDates.length; i += 2) {
    keyboard.push(
      otherDates.slice(i, i + 2).map((d) => `📅 ${d}`),
    );
  }
  keyboard.push(["✍️ Partido manual"]);
  keyboard.push(["↩️ Menú"]);

  await saveBettingSession(String(chatId), {
    step: "fixture_match",
    data: { date: dateText, availableDates },
  });

  await telegram("sendMessage", {
    chat_id: chatId,
    text: lines.join("\n"),
    reply_markup: {
      keyboard,
      resize_keyboard: true,
    },
  });
}

async function startBetFixturePicker(chatId: number | string) {
  const today = madridDate(new Date());
  const endDate = addMadridCalendarDays(today, 7);
  const start = madridMidnightUtc(today);
  const end = madridMidnightUtc(endDate);

  const { data, error } = await supabase
    .from("partidos")
    .select("fecha_utc")
    .gte("fecha_utc", start.toISOString())
    .lt("fecha_utc", end.toISOString())
    .order("fecha_utc", { ascending: true })
    .limit(500);

  if (error) throw new Error("Selector de partidos: " + error.message);

  const dates: string[] = [...new Set<string>(
    (data ?? []).map((match: any) => madridDate(new Date(match.fecha_utc))),
  )].sort();

  if (!dates.length) {
    await saveBettingSession(String(chatId), {
      step: "match",
      data: {},
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "No hay partidos disponibles en los próximos 7 días. Escribe el partido manualmente:",
      reply_markup: { force_reply: true },
    });
    return;
  }

  const firstDate = dates.includes(today) ? today : dates[0];
  await showBetFixturesForDate(chatId, firstDate, dates);
}
function pct(x: number): string { return (x * 100).toFixed(1); }
function madridDate(d: Date): string { return d.toLocaleDateString("en-CA", { timeZone: TZ }); }
function fmtTime(d: Date): string {
  const parts = new Intl.DateTimeFormat("es-ES", {
    timeZone: TZ, day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")} ${get("hour")}:${get("minute")}`;
}

type Json = any;

async function telegram(method: string, payload: Record<string, unknown>) {
  if (!TELEGRAM_BOT_TOKEN) {
    throw new Error("TELEGRAM_BOT_TOKEN no está configurado en Supabase.");
  }
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  let result: any = null;
  try { result = await response.json(); } catch { /* respuesta no JSON */ }
  if (!response.ok || result?.ok !== true) {
    const description = String(result?.description ?? response.statusText ?? "Error desconocido").slice(0, 300);
    console.error("telegram_api_error", { method, status: response.status, error_code: result?.error_code ?? null, description });
    throw new Error(`Telegram ${method} rechazado: ${description}`);
  }
  return result;
}

function mean(v:any[]):number|null{const a=v.filter(x=>x!=null&&Number.isFinite(Number(x))).map(Number);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null;}
function pois(l:number):number[]{const p=[Math.exp(-l)];for(let i=1;i<=10;i++)p[i]=p[i-1]*l/i;return p;}
async function cancha(chatId:number|string,mode:"menu"|"top3"|"search",term=""){
 const now=new Date(),window=getCanchaWindow(now);
 const PAGE_SIZE=1000;
 const ms:any[]=[];let offset=0;let me:any=null;
 while(true){
  const {data:page,error}=await supabase.from("partidos").select("id,fecha_utc,equipo_local_id,equipo_visitante_id,competid_id,jornada_nombre,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)").gte("fecha_utc",window.start).lte("fecha_utc",window.end).order("fecha_utc",{ascending:true}).range(offset,offset+PAGE_SIZE-1);
  if(error){me=error;break;}
  const rows=page??[];ms.push(...rows);
  if(rows.length<PAGE_SIZE)break;
  offset+=PAGE_SIZE;
 }
 if(me)throw new Error("Cancha partidos: "+me.message);
if(!ms.length){await telegram("sendMessage",{chat_id:chatId,text:buildNoUpcomingCanchaMessage()});return;}
const firstDay=madridDate(new Date(ms[0].fecha_utc));if(mode!=="search"){const onlyNextDay=ms.filter((m:any)=>madridDate(new Date(m.fecha_utc))===firstDay);ms.length=0;ms.push(...onlyNextDay);}

if(mode==="menu"){
 const nationsLeague=ms.filter((m:any)=>String(m.competid_id)==="5");
 if(nationsLeague.length){
  const lines=nationsLeague.map((m:any)=>{
   const home=esc(m.equipo_local?.nombre??"Local");
   const away=esc(m.equipo_visitante?.nombre??"Visitante");
   const group=esc(m.jornada_nombre??"Jornada");
   return "🕒 <b>"+esc(fmtTime(new Date(m.fecha_utc)))+"</b> · "+group+"\n⚽ "+home+" — "+away;
  });
  const chunkSize=12;
  const total=Math.ceil(lines.length/chunkSize);
  for(let i=0;i<total;i++){
   const part=lines.slice(i*chunkSize,(i+1)*chunkSize);
   await telegram("sendMessage",{
    chat_id:chatId,
    text:"🇪🇺 <b>NATIONS LEAGUE · PRÓXIMA JORNADA ("+firstDay+")</b>"+(total>1?" · "+(i+1)+"/"+total:"")+"\n\n"+part.join("\n\n"),
    parse_mode:"HTML"
   });
  }
  const remaining=ms.filter((m:any)=>String(m.competid_id)!=="5");
  ms.splice(0,ms.length,...remaining);
  if(!ms.length)return;
 }
}
 const ids=[...new Set(ms.flatMap((m:any)=>[String(m.equipo_local_id),String(m.equipo_visitante_id)]))];
 const {data:als,error:ae}=await supabase.from("equipo_alias").select("equipo_id,hist_league,hist_team").in("equipo_id",ids);if(ae)throw new Error("Cancha equivalencias: "+ae.message);
 const amap=new Map<string,any>((als??[]).map((a:any)=>[String(a.equipo_id),a]));const codes=[...new Set((als??[]).map((a:any)=>a.hist_league).filter(Boolean))];
  const hist=new Map<string,any[]>(),base=new Map<string,{h:number;a:number;n:number}>();
  const validScore=(x:any)=>x.home_goals!=null&&x.away_goals!=null&&Number.isFinite(Number(x.home_goals))&&Number.isFinite(Number(x.away_goals))&&Number.isInteger(Number(x.home_goals))&&Number.isInteger(Number(x.away_goals))&&Number(x.home_goals)>=0&&Number(x.away_goals)>=0;
  await Promise.all(codes.map(async(c:any)=>{
   const rows:any[]=[];let offset=0;
   while(true){
    const {data,error}=await supabase.from("historical_matches").select("match_date,home_team,away_team,home_goals,away_goals,home_shots_on_target,away_shots_on_target,home_corners,away_corners,home_yellow,away_yellow,home_red,away_red").eq("league_code",c).lt("match_date",now.toISOString().slice(0,10)).order("match_date",{ascending:false}).range(offset,offset+999);
    if(error)throw new Error("Cancha histórico "+c+": "+error.message);
    const page=data??[];rows.push(...page);
    if(page.length<1000)break;
    offset+=1000;
   }
   hist.set(c,rows);
   const complete=rows.filter(validScore);
   if(complete.length>=20){
    base.set(c,{h:mean(complete.map((x:any)=>x.home_goals))!,a:mean(complete.map((x:any)=>x.away_goals))!,n:complete.length});
   }
  }));
  const minKo=ms.length?Math.min(...ms.map((x:any)=>new Date(x.fecha_utc).getTime())):Date.now();
  const maxKo=ms.length?Math.max(...ms.map((x:any)=>new Date(x.fecha_utc).getTime())):Date.now();
  const {data:recentAll}=await supabase.from("partidos")
   .select("fecha_utc,equipo_local_id,equipo_visitante_id,competid_id,competicion:competiciones!partidos_competid_id_fkey(nombre)")
   .gte("fecha_utc",new Date(minKo-4*86400000).toISOString())
   .lt("fecha_utc",new Date(maxKo).toISOString())
   .limit(500);
  const euroMatches=(recentAll??[]).filter((r:any)=>{
   const nm=String(r.competicion?.nombre??"");
   const cid=String(r.competid_id??"");
   return /champions|europa|conference/i.test(nm)||cid==="2"||cid==="3"||cid==="848";
  });
  const mIds=ms.map((x:any)=>Number(x.id)).filter((x:number)=>Number.isFinite(x));
  const {data:oddsRows}=mIds.length?await supabase.from("cuotas_mercado").select("partido_id,casa_apuestas,mercado,seleccion,cuota,hora_captura").in("partido_id",mIds).order("hora_captura",{ascending:false}).limit(1500):{data:[]};
  const oddsByMatch=new Map<number,any[]>();
  for(const o of oddsRows??[]){const pid=Number(o.partido_id);if(!oddsByMatch.has(pid))oddsByMatch.set(pid,[]);oddsByMatch.get(pid)!.push(o);}
  const {data:pStats}=await supabase.from("player_match_stats")
   .select("provider,fixture_id,league_id,season,data_quality,source_status,player_id,player_name,team_name,match_date,minutes_played,is_substitute,goals,shots_total,shots_on_target,yellow_cards,red_cards,fouls_committed,raw_payload")
   .order("match_date",{ascending:false})
   .limit(5000);
  const numIds=ids.map((x:string)=>Number(x)).filter((n:number)=>Number.isFinite(n));
  const [finH,finA]=numIds.length?await Promise.all([
   supabase.from("partidos").select("fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante").eq("estado","FINISHED").not("goles_local","is",null).not("goles_visitante","is",null).in("equipo_local_id",numIds).order("fecha_utc",{ascending:false}).limit(500),
   supabase.from("partidos").select("fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante").eq("estado","FINISHED").not("goles_local","is",null).not("goles_visitante","is",null).in("equipo_visitante_id",numIds).order("fecha_utc",{ascending:false}).limit(500)
  ]):[{data:[]},{data:[]}];
  const finRows=[...(finH.data??[]),...(finA.data??[])].sort((x:any,y:any)=>String(y.fecha_utc).localeCompare(String(x.fecha_utc)));
  const fallbackBase={h:1.35,a:1.15,n:0};
  const buildLeagueRank=(srcRows:any[],cut:string)=>{
   const tbl=new Map<string,{pts:number;gd:number;gf:number}>();
   for(const r of srcRows){
    if(!validScore(r)||r.match_date>=cut||r.match_date<"2026-08-01")continue;
    const ht=String(r.home_team),at=String(r.away_team),hg=Number(r.home_goals),ag=Number(r.away_goals);
    if(!tbl.has(ht))tbl.set(ht,{pts:0,gd:0,gf:0});
    if(!tbl.has(at))tbl.set(at,{pts:0,gd:0,gf:0});
    const hs=tbl.get(ht)!,as=tbl.get(at)!;
    hs.gf+=hg;hs.gd+=hg-ag;as.gf+=ag;as.gd+=ag-hg;
    if(hg>ag)hs.pts+=3;else if(hg<ag)as.pts+=3;else{hs.pts+=1;as.pts+=1;}
   }
   const ranked=[...tbl.entries()].sort((x,y)=>y[1].pts-x[1].pts||y[1].gd-x[1].gd||y[1].gf-x[1].gf);
   return (nm:string)=>{const idx=ranked.findIndex(e=>e[0]===nm);return idx>=0?{pos:idx+1,pts:ranked[idx][1].pts}:null;};
  };
  const out:any[]=[];
  for(const m of ms){
   const ah=amap.get(String(m.equipo_local_id)),aa=amap.get(String(m.equipo_visitante_id));
   const hRows=ah?(hist.get(ah.hist_league)??[]):[],aRows=aa?(hist.get(aa.hist_league)??[]):[];
   const cut=String(m.fecha_utc).slice(0,10);
   const b=(ah?base.get(ah.hist_league):null)??(aa?base.get(aa.hist_league):null)??fallbackBase;
   const teamFrom=(srcRows:any[],name:string|undefined,teamId:string,venue:string)=>{
    const all=name?srcRows.filter((x:any)=>validScore(x)&&x.match_date<cut&&(x.home_team===name||x.away_team===name)).slice(0,12):[];
    if(all.length>=3){
     const at=all.filter((x:any)=>venue==="home"?x.home_team===name:x.away_team===name).slice(0,8);
     const val=(r:any,k:string)=>{
      const h=r.home_team===name;
      if(k==="gf")return h?r.home_goals:r.away_goals;
      if(k==="ga")return h?r.away_goals:r.home_goals;
      if(k==="corner")return h?r.home_corners:r.away_corners;
      if(k==="sot")return h?r.home_shots_on_target:r.away_shots_on_target;
      if(k==="card"){
       const y=h?r.home_yellow:r.away_yellow,z=h?r.home_red:r.away_red;
       return y==null&&z==null?null:Number(y??0)+Number(z??0);
      }
      return null;
     };
     const metric=(k:string)=>{
      const x=mean(all.map(r=>val(r,k))),y=mean(at.map(r=>val(r,k)));
      return y!=null&&at.length>=3&&x!=null?.55*y+.45*x:y??x;
     };
     const last5=all.slice(0,5).map((r:any)=>{
      const isH=r.home_team===name,gf=isH?Number(r.home_goals):Number(r.away_goals),ga=isH?Number(r.away_goals):Number(r.home_goals);
      return gf>ga?"G":gf===ga?"E":"P";
     });
     const pts5=last5.reduce((s:number,c:string)=>s+(c==="G"?3:c==="E"?1:0),0);
     let streak="";
     if(last5.length>=3&&last5[0]==="G"&&last5[1]==="G"&&last5[2]==="G")streak=" 🔥";
     else if(last5.length>=3&&last5[0]==="P"&&last5[1]==="P"&&last5[2]==="P")streak=" ❄️";
     return {n:all.length,gf:metric("gf"),ga:metric("ga"),corner:metric("corner"),sot:metric("sot"),card:metric("card"),pts5,form:last5.join("-"),streak};
    }
    const fAll=(finRows??[]).filter((r:any)=>String(r.fecha_utc).slice(0,10)<cut&&(String(r.equipo_local_id)===teamId||String(r.equipo_visitante_id)===teamId)).slice(0,12);
    const fAt=fAll.filter((r:any)=>venue==="home"?String(r.equipo_local_id)===teamId:String(r.equipo_visitante_id)===teamId).slice(0,8);
    const fGfAll=mean(fAll.map((r:any)=>String(r.equipo_local_id)===teamId?Number(r.goles_local):Number(r.goles_visitante)));
    const fGaAll=mean(fAll.map((r:any)=>String(r.equipo_local_id)===teamId?Number(r.goles_visitante):Number(r.goles_local)));
    const fGfAt=mean(fAt.map((r:any)=>String(r.equipo_local_id)===teamId?Number(r.goles_local):Number(r.goles_visitante)));
    const fGaAt=mean(fAt.map((r:any)=>String(r.equipo_local_id)===teamId?Number(r.goles_visitante):Number(r.goles_local)));
    const gf=fGfAt!=null&&fAt.length>=2&&fGfAll!=null?.55*fGfAt+.45*fGfAll:fGfAt??fGfAll;
    const ga=fGaAt!=null&&fAt.length>=2&&fGaAll!=null?.55*fGaAt+.45*fGaAll:fGaAt??fGaAll;
    const last5=fAll.slice(0,5).map((r:any)=>{
     const isH=String(r.equipo_local_id)===teamId,g1=isH?Number(r.goles_local):Number(r.goles_visitante),g2=isH?Number(r.goles_visitante):Number(r.goles_local);
     return g1>g2?"G":g1===g2?"E":"P";
    });
    const pts5=last5.reduce((s:number,c:string)=>s+(c==="G"?3:c==="E"?1:0),0);
    let streak="";
    if(last5.length>=3&&last5[0]==="G"&&last5[1]==="G"&&last5[2]==="G")streak=" 🔥";
    else if(last5.length>=3&&last5[0]==="P"&&last5[1]==="P"&&last5[2]==="P")streak=" ❄️";
    return {n:fAll.length,gf,ga,corner:null,sot:null,card:null,pts5,form:last5.join("-"),streak};
   };
   const h=teamFrom(hRows,ah?.hist_team,String(m.equipo_local_id),"home"),a=teamFrom(aRows,aa?.hist_team,String(m.equipo_visitante_id),"away");
   if(h.n<2||a.n<2||h.gf==null||h.ga==null||a.gf==null||a.ga==null)continue;
   const calMap:Record<string,{h:number;a:number}>={"135":{h:1.03,a:1.03},"I1":{h:1.03,a:1.03},"140":{h:1.22,a:1.28},"ESP1":{h:1.22,a:1.28},"39":{h:1.14,a:1.18},"E0":{h:1.14,a:1.18},"78":{h:1.02,a:1.22},"D1":{h:1.02,a:1.22}};
   const cal=ah&&aa&&ah.hist_league===aa.hist_league?(calMap[String(ah.hist_league)]??{h:1.12,a:1.15}):{h:1.08,a:1.05};
   const getRankH=buildLeagueRank(hRows,cut);
   const getRankA=ah&&aa&&ah.hist_league===aa.hist_league?getRankH:buildLeagueRank(aRows,cut);
   const hRank=ah?getRankH(ah?.hist_team):null,aRank=aa?getRankA(aa?.hist_team):null;
   const formH=1+((h.pts5-7.5)/7.5)*0.08,formA=1+((a.pts5-7.5)/7.5)*0.08;
   const rDiff=(ah&&aa&&ah.hist_league===aa.hist_league&&hRank&&aRank)?(aRank.pos-hRank.pos):0;
   const rankH=1+Math.max(-0.06,Math.min(0.06,rDiff*0.004));
   const rankA=1-Math.max(-0.06,Math.min(0.06,rDiff*0.004));
   const lh=Math.max(0,(.45*h.gf+.45*a.ga+.1*b.h)*cal.h*formH*rankH);
   const la=Math.max(0,(.45*a.gf+.45*h.ga+.1*b.a)*cal.a*formA*rankA);
   const tips:string[]=[];
   const checkContext=(tmName:string|undefined,label:string,rk:any,st:any,srcRows:any[],getRk:(nm:string)=>any)=>{
    if(tmName&&srcRows.length){
     const rec=srcRows.filter((x:any)=>validScore(x)&&x.match_date<cut&&(x.home_team===tmName||x.away_team===tmName)).slice(0,2);
     for(const r of rec){
      const isH=r.home_team===tmName,opp=String(isH?r.away_team:r.home_team);
      const gf=isH?Number(r.home_goals):Number(r.away_goals),ga=isH?Number(r.away_goals):Number(r.home_goals);
      const oppRk=getRk(opp);
      if(gf>ga&&oppRk&&oppRk.pos<=5&&(!rk||rk.pos>5)){
       tips.push("⚡ "+label+" viene de ganar a un Top 5 ("+opp+" #"+oppRk.pos+", "+gf+"-"+ga+"): subidón de moral.");
       break;
      }
      if(r===rec[0]&&ga-gf>=3){
       tips.push("🩹 "+label+" viene de caer goleado ("+gf+"-"+ga+" vs "+opp+"): posible desgaste anímico.");
      }
     }
    }
    if(st.streak===" 🔥")tips.push("🔥 "+label+" encadena 3+ victorias seguidas ("+st.pts5+"/15 pts).");
    if(st.streak===" ❄️")tips.push("❄️ "+label+" encadena 3+ derrotas seguidas ("+st.pts5+"/15 pts).");
   };
   checkContext(ah?.hist_team,String(m.equipo_local?.nombre??"Local"),hRank,h,hRows,getRankH);
   checkContext(aa?.hist_team,String(m.equipo_visitante?.nombre??"Visitante"),aRank,a,aRows,getRankA);
   if(h.pts5>=12&&a.pts5<=3)tips.push("⚖️ Dinámicas opuestas: local muy fuerte ("+h.pts5+"/15) ante visitante en crisis ("+a.pts5+"/15).");
   else if(a.pts5>=12&&h.pts5<=3)tips.push("⚖️ Dinámicas opuestas: visitante en racha ("+a.pts5+"/15) ante local en crisis ("+h.pts5+"/15).");
   const koMs=new Date(m.fecha_utc).getTime();
   const checkEuro=(teamId:any,label:string)=>{
    const tid=String(teamId??"");
    const hit=euroMatches.find((r:any)=>{
     const dt=koMs-new Date(r.fecha_utc).getTime();
     return dt>0&&dt<=4*86400000&&(String(r.equipo_local_id)===tid||String(r.equipo_visitante_id)===tid);
    });
    if(hit){
     const days=Math.max(1,Math.round((koMs-new Date(hit.fecha_utc).getTime())/86400000));
     const comp=String((hit as any).competicion?.nombre??"competición europea");
     tips.push("✈️ Resaca europea: "+label+" jugó "+comp+" hace "+days+" día"+(days===1?"":"s")+" (posible fatiga/rotación).");
    }
   };
   checkEuro(m.equipo_local_id,String(m.equipo_local?.nombre??"Local"));
   checkEuro(m.equipo_visitante_id,String(m.equipo_visitante?.nombre??"Visitante"));
   const hotPlayers=(teamRawName:string,dispLabel:string)=>{
    const tn=normalizeName(teamRawName);
    if(!tn||!(pStats?.length))return [];
    const byP=new Map<string,{name:string;team:string;rows:any[]}>();
    for(const pr of pStats){
     const pn=normalizeName(String(pr.team_name??""));
     if(!pn||(pn!==tn&&!pn.includes(tn)&&!tn.includes(pn)))continue;
     const nm=String(pr.player_name??"").trim();
     if(!nm)continue;
     if(!byP.has(nm))byP.set(nm,{name:nm,team:dispLabel,rows:[]});
     byP.get(nm)!.rows.push(pr);
    }
    const rankedP=[...byP.values()].map((p)=>{
     const rs=p.rows.slice(0,5);
     const goalsArr=rs.map((r:any)=>Number(r.raw_payload?.statistics?.[0]?.goals?.total??0));
     const goals=goalsArr.reduce((a:number,b:number)=>a+b,0);
     let gStreak=0;for(const g of goalsArr){if(g>0)gStreak++;else break;}
     const shots=rs.reduce((a:number,r:any)=>a+Number(r.shots_total??r.raw_payload?.statistics?.[0]?.shots?.total??0),0);
     const sot=rs.reduce((a:number,r:any)=>a+Number(r.shots_on_target??r.raw_payload?.statistics?.[0]?.shots?.on??0),0);
     const fouls=rs.reduce((a:number,r:any)=>a+Number(r.raw_payload?.statistics?.[0]?.fouls?.committed??0),0);
     const cards=rs.reduce((a:number,r:any)=>a+Number(r.raw_payload?.statistics?.[0]?.cards?.yellow??0)+Number(r.raw_payload?.statistics?.[0]?.cards?.red??0),0);
     const n=Math.max(1,rs.length);
     return {p,goals,gStreak,shots,sot,fouls,cards,n,score:goals*100+(shots/n)*10+(sot/n)*8+(fouls/n)*2};
    }).sort((a,b)=>b.score-a.score);
    const items:string[]=[];
    for(const {p,goals,gStreak,shots,sot,fouls,cards,n} of rankedP){
     const avgSh=(shots/n).toFixed(1),avgSot=(sot/n).toFixed(1),avgFl=(fouls/n).toFixed(1);
     if(goals>=1||shots/n>=1.8||fouls/n>=1.5||cards>=1){
      const tags:string[]=[];
      if(goals>=1)tags.push(goals+"G"+(gStreak>=2?" 🔥"+gStreak:""));
      if(shots>0||sot>0)tags.push(shots+" rem ("+sot+" a pta) · "+avgSh+"/p ("+avgSot+"/p)");
      if(fouls/n>=1.5||cards>=1)tags.push(fouls+" flt ("+avgFl+"/p)"+(cards>0?" · "+cards+"T":""));
      items.push("• <b>"+esc(p.name)+"</b> ("+esc(p.team)+" · "+n+"P): "+tags.join(" · "));
     }
    }
    return items.slice(0,3);
   };
   const hotList=[
    ...hotPlayers(String(ah?.hist_team??m.equipo_local?.nombre??""),String(m.equipo_local?.nombre??"Local")),
    ...hotPlayers(String(aa?.hist_team??m.equipo_visitante?.nombre??""),String(m.equipo_visitante?.nombre??"Visitante")),
   ];
   const isChampions=/champions/i.test(String(m.competicion?.nombre??""));
   const buildPlayerMarkets=(teamRawName:string,dispLabel:string,sourceRows:any[],sourceLabel:string,sourcePriority:number)=>{
    const validRows=sourceRows.filter((r:any)=>
     teamKey(String(r.team_name??""))===teamKey(teamRawName) &&
     String(r.data_quality??"").toLowerCase()==="verified" &&
     String(r.source_status??"").toUpperCase()==="FT" &&
     r.fixture_id!=null && String(r.player_name??"").trim()!=="" &&
     Number(r.minutes_played??0)>0
    );
    const players=new Map<string,any>();
    for(const r of validRows){
     const key=r.player_id!=null?String(r.player_id):normalizeName(String(r.player_name));
     if(!players.has(key))players.set(key,{name:String(r.player_name),team:dispLabel,fixtures:new Map()});
     const p=players.get(key),fid=String(r.fixture_id);
     const existing=p.fixtures.get(fid);
     const provider=String(r.provider??"").toLowerCase();
     if(existing && existing.provider==="api-football" && provider!=="api-football")continue;
     const raw=r.raw_payload?.statistics?.[0]??{};
     p.fixtures.set(fid,{
      provider,minutes:Number(r.minutes_played??0),starts:r.is_substitute===false||r.is_substitute===0,
      goals:Number(r.goals??raw.goals?.total??0),
      shots:Number(r.shots_total??raw.shots?.total??0),
      sot:Number(r.shots_on_target??raw.shots?.on??0),
      cards:Number(r.yellow_cards??raw.cards?.yellow??0)+Number(r.red_cards??raw.cards?.red??0),
      fouls:Number(r.fouls_committed??raw.fouls?.committed??0),
      date:String(r.match_date??"")
     });
    }
    const rows=[...players.values()].map((p:any)=>{
     const games=[...p.fixtures.values()].sort((a:any,b:any)=>String(b.date).localeCompare(String(a.date)));
     const n=games.length,minutes=games.reduce((v:number,g:any)=>v+g.minutes,0),starts=games.filter((g:any)=>g.starts).length;
     const sum=(k:string)=>games.reduce((v:number,g:any)=>v+Number(g[k]??0),0);
     const total={goals:sum("goals"),shots:sum("shots"),sot:sum("sot"),cards:sum("cards"),fouls:sum("fouls")};
     const hits=(k:string,line:number)=>games.filter((g:any)=>Number(g[k]??0)>=line).length;
     return {...p,games,n,minutes,starts,total,goalsHit:hits("goals",1),shotsHit:hits("shots",2),cardsHit:hits("cards",1),foulsHit:hits("fouls",2)};
    }).filter((p:any)=>p.n>=5&&p.minutes>=300);
    const specs=[
     {key:"goals",title:"⚽ GOLEADORES",hit:"goalsHit",avgLabel:"goles/partido"},
     {key:"shots",title:"🎯 TIROS Y TIROS A PUERTA",hit:"shotsHit",avgLabel:"tiros/partido"},
     {key:"cards",title:"🟨 TARJETAS",hit:"cardsHit",avgLabel:"tarjetas/partido"},
     {key:"fouls",title:"🚩 FALTAS",hit:"foulsHit",avgLabel:"faltas/partido"}
    ];
    const sections=specs.map((sp:any)=>{
     const ranked=rows.map((p:any)=>({...p,avg:p.total[sp.key]/p.n,per90:p.minutes?p.total[sp.key]*90/p.minutes:0,hitPct:p[sp.hit]/p.n*100}))
      .filter((p:any)=>Number.isFinite(p.avg)&&p.avg>=0)
      .sort((a:any,b:any)=>b.hitPct-a.hitPct||b.avg-a.avg).slice(0,3);
     const lines=ranked.map((p:any)=>{
      const extra=sp.key==="shots"?" · "+(p.total.sot/p.n).toFixed(2)+" a puerta/p":"";
      const per90=p.minutes?p.total[sp.key]*90/p.minutes:0;
      const last5=p.games.slice(0,5).map((g:any)=>Number(g[sp.key]??0)).join("-");
      const confidence=p.n>=8?"muestra amplia":"muestra limitada";
      return "• <b>"+esc(p.name)+"</b> ("+esc(p.team)+"): "+p.avg.toFixed(2)+" "+sp.avgLabel+" · "+per90.toFixed(2)+"/90"+extra+" · "+p.hitPct.toFixed(0)+"% ("+p[sp.hit]+"/"+p.n+") · "+p.minutes+" min · "+p.starts+" titularidades · últ.5: "+last5+" · "+confidence;
     });
     return {title:sp.title,lines,candidates:ranked.map((p:any)=>({name:p.name,team:p.team,market:sp.title,avg:p.avg,hitPct:p.hitPct,n:p.n,minutes:p.minutes,sourceLabel,sourcePriority,playerKey:teamKey(p.team)+"|"+normalizeName(p.name)}))};
    });
    return {sections,candidates:sections.flatMap((x:any)=>x.candidates)};
   };
   const globalRows=pStats??[];
   const championsRows=globalRows.filter((r:any)=>Number(r.league_id)===2);
   const homeGlobal=buildPlayerMarkets(String(m.equipo_local?.nombre??""),String(m.equipo_local?.nombre??"Local"),globalRows,"GLOBAL · TODAS LAS COMPETICIONES",1);
   const awayGlobal=buildPlayerMarkets(String(m.equipo_visitante?.nombre??""),String(m.equipo_visitante?.nombre??"Visitante"),globalRows,"GLOBAL · TODAS LAS COMPETICIONES",1);
   const homeChampions=isChampions?buildPlayerMarkets(String(m.equipo_local?.nombre??""),String(m.equipo_local?.nombre??"Local"),championsRows,"CHAMPIONS",0):{sections:[],candidates:[]};
   const awayChampions=isChampions?buildPlayerMarkets(String(m.equipo_visitante?.nombre??""),String(m.equipo_visitante?.nombre??"Visitante"),championsRows,"CHAMPIONS",0):{sections:[],candidates:[]};
   const categoryTitles=["⚽ GOLEADORES","🎯 TIROS Y TIROS A PUERTA","🟨 TARJETAS","🚩 FALTAS"];
   const sources=isChampions?[
    {label:"CHAMPIONS",home:homeChampions,away:awayChampions},
    {label:"GLOBAL · TODAS LAS COMPETICIONES",home:homeGlobal,away:awayGlobal}
   ]:[{label:"GLOBAL · TODAS LAS COMPETICIONES",home:homeGlobal,away:awayGlobal}];
   const playerMarkets={
    sections:sources.flatMap((source:any)=>categoryTitles.map((title:string)=>{
     const hsec=source.home.sections.find((x:any)=>x.title===title),asec=source.away.sections.find((x:any)=>x.title===title);
     const hlines=(hsec?.lines??[]).map((line:string)=>"🏠 "+line);
     const alines=(asec?.lines??[]).map((line:string)=>"✈️ "+line);
     const empty=hlines.length+alines.length===0;
     return {title:title+" · "+source.label,lines:empty?["<i>Sin muestra suficiente: mínimo 5 partidos verificados y 300 minutos por jugador.</i>"]:[...hlines,...alines]};
    })),
    candidates:[...homeChampions.candidates,...awayChampions.candidates,...homeGlobal.candidates,...awayGlobal.candidates]
   };
   const ph=pois(lh),pa=pois(la);
   let o15=0,o25=0,bt=0,w=0,d=0,l=0;
   let bestH={p:-1,h:1,a:0},bestD={p:-1,h:1,a:1},bestA={p:-1,h:0,a:1};
   for(let i=0;i<ph.length;i++)for(let j=0;j<pa.length;j++){
    const q=ph[i]*pa[j];
    if(i+j>=2)o15+=q;
    if(i+j>=3)o25+=q;
    if(i&&j)bt+=q;
    if(i>j){w+=q;if(q>bestH.p)bestH={p:q,h:i,a:j};}
    else if(i===j){d+=q;if(q>bestD.p)bestD={p:q,h:i,a:j};}
    else{l+=q;if(q>bestA.p)bestA={p:q,h:i,a:j};}
   }
   const best=(w>=l&&w>=d+0.06)?bestH:(l>w&&l>=d+0.06)?bestA:bestD;
   const pOver=(lam:number,minInt:number)=>{let cdf=0,term=Math.exp(-lam);for(let k=0;k<minInt;k++){if(k>0)term*=lam/k;cdf+=term;}return Math.max(0,Math.min(1,1-cdf))*100;};
   const candidates=[
    {market:"1X2 · Victoria local",prob:w*100},
    {market:"1X2 · Empate",prob:d*100},
    {market:"1X2 · Victoria visitante",prob:l*100},
    {market:"Más de 1,5 goles",prob:o15*100},
    {market:"Más de 2,5 goles",prob:o25*100},
    {market:"Ambos equipos marcan",prob:bt*100}
   ];
   if(h.card!=null&&a.card!=null)candidates.push({market:"Más de 4,5 tarjetas",prob:pOver(h.card+a.card,5)});
   if(h.sot!=null&&a.sot!=null)candidates.push({market:"Más de 7,5 remates a puerta",prob:pOver(h.sot+a.sot,8)});
   if(h.corner!=null&&a.corner!=null)candidates.push({market:"Más de 8,5 córners",prob:pOver(h.corner+a.corner,9)});
   if((w+d)*100>=70)candidates.push({market:"Doble oportunidad · 1X",prob:(w+d)*100});
   if((l+d)*100>=70)candidates.push({market:"Doble oportunidad · X2",prob:(l+d)*100});
   const pick=candidates.reduce((best,x)=>x.prob>best.prob?x:best,candidates[0]);
   const mOdds=oddsByMatch.get(Number(m.id))??[];
   const hNorm=normalizeName(String(m.equipo_local?.nombre??"")),aNorm=normalizeName(String(m.equipo_visitante?.nombre??""));
   const bestOdd=(mk:string)=>{
    let best:any=null;
    for(const o of mOdds){
     const mc=normalizeName(String(o.mercado??"")),sl=normalizeName(String(o.seleccion??"")),q=Number(o.cuota);
     if(!Number.isFinite(q)||q<=1||mc.includes("lay"))continue;
     let hit=false;
     if(mk==="1X2 · Victoria local"&&mc.includes("1x2")&&(sl==="local"||sl==="1"||(hNorm&&(sl.includes(hNorm)||hNorm.includes(sl)))))hit=true;
     else if(mk==="1X2 · Empate"&&mc.includes("1x2")&&(sl==="empate"||sl==="draw"||sl==="x"))hit=true;
     else if(mk==="1X2 · Victoria visitante"&&mc.includes("1x2")&&(sl==="visitante"||sl==="2"||(aNorm&&(sl.includes(aNorm)||aNorm.includes(sl)))))hit=true;
     else if(mk==="Más de 1,5 goles"&&(mc.includes("goles")||mc.includes("total")||mc.includes("goals"))&&(mc.includes("15")||sl.includes("15"))&&(sl.includes("over")||sl.includes("mas")))hit=true;
     else if(mk==="Más de 2,5 goles"&&(mc.includes("goles")||mc.includes("total")||mc.includes("goals"))&&(mc.includes("25")||sl.includes("25"))&&(sl.includes("over")||sl.includes("mas")))hit=true;
     else if(mk==="Más de 8,5 córners"&&(mc.includes("corner")||mc.includes("saque"))&&(mc.includes("85")||sl.includes("85"))&&(sl.includes("over")||sl.includes("mas")))hit=true;
     else if(mk==="Más de 4,5 tarjetas"&&(mc.includes("tarjet")||mc.includes("card")||mc.includes("booking"))&&(mc.includes("45")||sl.includes("45"))&&(sl.includes("over")||sl.includes("mas")))hit=true;
     else if(mk==="Ambos equipos marcan"&&(mc.includes("btts")||mc.includes("ambos"))&&(sl.includes("yes")||sl==="si"))hit=true;
     else if(mk==="Doble oportunidad · 1X"&&(mc.includes("doble")||mc.includes("double"))&&(sl.includes("1x")||sl.includes("homedraw")||(hNorm&&sl.includes(hNorm)&&(sl.includes("draw")||sl.includes("empate")))))hit=true;
     else if(mk==="Doble oportunidad · X2"&&(mc.includes("doble")||mc.includes("double"))&&(sl.includes("x2")||sl.includes("drawaway")||sl.includes("awaydraw")||(aNorm&&sl.includes(aNorm)&&(sl.includes("draw")||sl.includes("empate")))))hit=true;
     if(hit&&(!best||q>best.cuota))best={cuota:q,casa:String(o.casa_apuestas??"")};
    }
    return best;
   };
   const mOddsByBook=new Map<string,any[]>();
   for(const o of mOdds){
    const bk=String(o.casa_apuestas??"default").toLowerCase();
    if(!mOddsByBook.has(bk))mOddsByBook.set(bk,[]);
    mOddsByBook.get(bk)!.push(o);
   }
   const noVigForMarket=(mk:string,selOdds:number)=>{
    if(!Number.isFinite(selOdds)||selOdds<=1)return null;
    let bestFairProb:number|null=null;
    for(const [,bkRows] of mOddsByBook){
     const valid=bkRows.filter((r:any)=>{
      const mc=normalizeName(String(r.mercado??""));
      const q=Number(r.cuota);
      return Number.isFinite(q)&&q>1&&!mc.includes("lay");
     });
     if(mk==="1X2 · Victoria local"||mk==="1X2 · Empate"||mk==="1X2 · Victoria visitante"){
      const hO=valid.filter((r:any)=>normalizeName(String(r.mercado??"")).includes("1x2")&&(normalizeName(String(r.seleccion??""))==="local"||normalizeName(String(r.seleccion??""))==="1"||(hNorm&&(normalizeName(String(r.seleccion??"")).includes(hNorm)||hNorm.includes(normalizeName(String(r.seleccion??""))))))).map((r:any)=>Number(r.cuota));
      const dO=valid.filter((r:any)=>normalizeName(String(r.mercado??"")).includes("1x2")&&(normalizeName(String(r.seleccion??""))==="empate"||normalizeName(String(r.seleccion??""))==="draw"||normalizeName(String(r.seleccion??""))==="x")).map((r:any)=>Number(r.cuota));
      const aO=valid.filter((r:any)=>normalizeName(String(r.mercado??"")).includes("1x2")&&(normalizeName(String(r.seleccion??""))==="visitante"||normalizeName(String(r.seleccion??""))==="2"||(aNorm&&(normalizeName(String(r.seleccion??"")).includes(aNorm)||aNorm.includes(normalizeName(String(r.seleccion??""))))))).map((r:any)=>Number(r.cuota));
      const p1=hO.length?Math.max(...hO):0,px=dO.length?Math.max(...dO):0,p2=aO.length?Math.max(...aO):0;
      if(p1>1&&px>1&&p2>1){
       const invSum=(1/p1)+(1/px)+(1/p2);
       const fair=mk==="1X2 · Victoria local"?(1/p1)/invSum:mk==="1X2 · Empate"?(1/px)/invSum:(1/p2)/invSum;
       if(bestFairProb===null||fair<bestFairProb)bestFairProb=fair;
      }
     }else if(mk==="Más de 1,5 goles"||mk==="Más de 2,5 goles"||mk==="Más de 8,5 córners"||mk==="Más de 4,5 tarjetas"){
      const isGoal=mk.includes("goles"),isCor=mk.includes("córners"),line=mk.includes("1,5")?"15":mk.includes("2,5")?"25":mk.includes("8,5")?"85":"45";
      const matchMk=(mc:string,sl:string)=>(isGoal?(mc.includes("goles")||mc.includes("total")||mc.includes("goals")):isCor?(mc.includes("corner")||mc.includes("saque")):(mc.includes("tarjet")||mc.includes("card")||mc.includes("booking")))&&(mc.includes(line)||sl.includes(line));
      const ov=valid.filter((r:any)=>{const mc=normalizeName(String(r.mercado??"")),sl=normalizeName(String(r.seleccion??""));return matchMk(mc,sl)&&(sl.includes("over")||sl.includes("mas"));}).map((r:any)=>Number(r.cuota));
      const un=valid.filter((r:any)=>{const mc=normalizeName(String(r.mercado??"")),sl=normalizeName(String(r.seleccion??""));return matchMk(mc,sl)&&(sl.includes("under")||sl.includes("menos"));}).map((r:any)=>Number(r.cuota));
      const po=ov.length?Math.max(...ov):0,pu=un.length?Math.max(...un):0;
      if(po>1&&pu>1){
       const fair=(1/po)/((1/po)+(1/pu));
       if(bestFairProb===null||fair<bestFairProb)bestFairProb=fair;
      }
     }else if(mk==="Ambos equipos marcan"){
      const ys=valid.filter((r:any)=>{const mc=normalizeName(String(r.mercado??"")),sl=normalizeName(String(r.seleccion??""));return (mc.includes("btts")||mc.includes("ambos"))&&(sl.includes("yes")||sl==="si");}).map((r:any)=>Number(r.cuota));
      const ns=valid.filter((r:any)=>{const mc=normalizeName(String(r.mercado??"")),sl=normalizeName(String(r.seleccion??""));return (mc.includes("btts")||mc.includes("ambos"))&&(sl.includes("no"));}).map((r:any)=>Number(r.cuota));
      const py=ys.length?Math.max(...ys):0,pn=ns.length?Math.max(...ns):0;
      if(py>1&&pn>1){
       const fair=(1/py)/((1/py)+(1/pn));
       if(bestFairProb===null||fair<bestFairProb)bestFairProb=fair;
      }
     }
    }
    return bestFairProb;
   };
   for(const c of candidates as any[]){
    const bo=bestOdd(c.market);
    if(bo){
     c.odd=bo.cuota;c.book=bo.casa;c.ev=((c.prob/100)*bo.cuota-1)*100;
     const fairP=noVigForMarket(c.market,bo.cuota);
     if(fairP!==null){
      c.fairProbPct=fairP*100;
      c.edgePct=(c.prob/100-fairP)*100;
      const b=bo.cuota-1,pM=c.prob/100;
      const fFull=b>0?Math.max(0,(pM*b-(1-pM))/b):0;
      c.kellyQuarterPct=Math.min(3,Math.max(0,fFull*0.25*100));
     }else{
      c.fairProbPct=null;c.edgePct=null;c.kellyQuarterPct=0;
     }
    }
   }
   const picks65=(candidates as any[])
    .filter(x=>x.edgePct!=null&&x.edgePct>=3.0&&x.odd>=1.45&&x.odd<=4.5)
    .sort((a,b)=>(b.edgePct??-999)-(a.edgePct??-999)||(b.ev??-999)-(a.ev??-999));
   const byMk=(mk:string)=>(candidates as any[]).find(c=>c.market===mk)??null;
   const oddsInfo={w:byMk("1X2 · Victoria local"),d:byMk("1X2 · Empate"),l:byMk("1X2 · Victoria visitante"),o25:byMk("Más de 2,5 goles")};
   const pCard=h.card!=null&&a.card!=null?pOver(h.card+a.card,5):null,pSot=h.sot!=null&&a.sot!=null?pOver(h.sot+a.sot,8):null,pCorner=h.corner!=null&&a.corner!=null?pOver(h.corner+a.corner,9):null;out.push({m,h,a,lh,la,score:(o25*.4+bt*.35+o15*.25)*100,pick,picks65,o15:o15*100,o25:o25*100,bt:bt*100,w:w*100,d:d*100,l:l*100,best,pCard,pSot,pCorner,hRank,aRank,tips,oddsInfo,hotList,playerMarkets});
  }
 let chosen=out.sort((x,y)=>y.score-x.score);if(mode==="search"){const q=normalizeName(term);chosen=chosen.filter(x=>normalizeName(x.m.equipo_local?.nombre??"").includes(q)||normalizeName(x.m.equipo_visitante?.nombre??"").includes(q));}else if(mode==="top3"){const rankTop=(a:any,b:any)=>((b.pick?.edgePct??-999)-(a.pick?.edgePct??-999))||((b.pick?.ev??-999)-(a.pick?.ev??-999))||((b.pick?.prob??0)-(a.pick?.prob??0))||(b.score-a.score);const hp=out.filter((x:any)=>(x.pick?.prob??0)>=65).sort(rankTop);const rs=out.filter((x:any)=>(x.pick?.prob??0)<65).sort(rankTop);chosen=[...hp,...rs].slice(0,3);}else chosen=chosen;
 if(!chosen.length){
  if(mode==="menu" || mode==="search"){
   const q=normalizeName(term);
   const visible=mode==="search"?ms.filter((m:any)=>normalizeName(m.equipo_local?.nombre??"").includes(q)||normalizeName(m.equipo_visitante?.nombre??"").includes(q)):ms;
   const lines=visible.map((m:any)=>"• "+esc(m.competicion?.nombre??"Competición")+" · "+esc(fmtTime(new Date(m.fecha_utc)))+"\n  "+esc(m.equipo_local?.nombre??"Local")+" — "+esc(m.equipo_visitante?.nombre??"Visitante")+"\n  <i>Sin muestra histórica suficiente: sin probabilidades.</i>");
   for(let i=0;i<lines.length;i+=8) await telegram("sendMessage",{chat_id:chatId,parse_mode:"HTML",text:"⚽ <b>CANCHA · PARTIDOS DISPONIBLES</b>\n\n"+lines.slice(i,i+8).join("\n\n")});
  } else await telegram("sendMessage",{chat_id:chatId,text:"No hay encuentros con histórico individual suficiente para este filtro."});
  return;
 }
 const fmt=(v:number|null|undefined)=>v==null?"—":Number(v).toFixed(1);
 let msg=chosen.map((x,i)=>{
  const m=x.m,home=esc(m.equipo_local?.nombre??"Local"),away=esc(m.equipo_visitante?.nombre??"Visitante");
  return [
   (mode==="top3"?"🏅 <b>TOP "+(i+1)+"</b> · ":"")+"🏆 <b>"+esc(m.competicion?.nombre??"Cancha")+"</b> · "+esc(fmtTime(new Date(m.fecha_utc))),
   "⚽ <b>"+home+" — "+away+"</b>",
   "🎯 Marcador más probable: <b>"+x.best.h+" — "+x.best.a+"</b>",
   "🥅 Goles esperados: "+x.lh.toFixed(2)+" — "+x.la.toFixed(2),
   "",
   "📊 <b>PROBABILIDAD 1X2</b>",
   "🏠 Local: <b>"+x.w.toFixed(1)+"%</b>",
   "🤝 Empate: <b>"+x.d.toFixed(1)+"%</b>",
   "✈️ Visitante: <b>"+x.l.toFixed(1)+"%</b>",
   "",
   "⚽ <b>MERCADOS DE GOLES</b>",
   "+1,5 goles: <b>"+x.o15.toFixed(1)+"%</b>",
   "+2,5 goles: <b>"+x.o25.toFixed(1)+"%</b>",
   "Ambos marcan: <b>"+x.bt.toFixed(1)+"%</b>",
   "",
   "📈 <b>MEDIA RECIENTE POR PARTIDO</b>",
   "Remates a puerta (local / visitante): "+fmt(x.h.sot)+" / "+fmt(x.a.sot),
   "Córners (local / visitante): "+fmt(x.h.corner)+" / "+fmt(x.a.corner),
   "Tarjetas (local / visitante): "+fmt(x.h.card)+" / "+fmt(x.a.card),
  "",
  "📊 <b>MERCADOS ESTADÍSTICOS</b>",
  "+4,5 tarjetas: "+(x.pCard==null?"—":x.pCard.toFixed(1)+"%"),
  "+7,5 remates a puerta: "+(x.pSot==null?"—":x.pSot.toFixed(1)+"%"),
  "+8,5 córners: "+(x.pCorner==null?"—":x.pCorner.toFixed(1)+"%"),
   "",
  "📈 <b>RACHA (ÚLT. 5) Y CLASIFICACIÓN</b>",
  "🏠 Local"+(x.hRank?" (#"+x.hRank.pos+" · "+x.hRank.pts+" pts)":"")+": "+(x.h.form||"—")+" ("+x.h.pts5+"/15)"+(x.h.streak||""),
  "✈️ Visitante"+(x.aRank?" (#"+x.aRank.pos+" · "+x.aRank.pts+" pts)":"")+": "+(x.a.form||"—")+" ("+x.a.pts5+"/15)"+(x.a.streak||""),
  ...(x.tips?.length ? ["", "💡 <b>TIPS DE CONTEXTO</b>", ...x.tips.map((tp:string)=>"• "+esc(tp))] : []),
  ...(mode!=="top3" && x.playerMarkets?.sections?.length ? x.playerMarkets.sections.flatMap((section:any)=>["","<b>"+section.title+"</b>",...section.lines]) : []),
  "📚 Muestra: "+x.h.n+" partidos recientes del equipo local · "+x.a.n+" partidos recientes del equipo visitante",
   (x.picks65?.length ? "⭐ <b>Pronósticos con valor (EV+):</b>\n" + x.picks65.map((p:any)=>"  • "+esc(p.market)+" · <b>"+p.prob.toFixed(1)+"%</b>"+(p.odd?" · @"+p.odd.toFixed(2)+" (EV "+(p.ev>=0?"+":"")+p.ev.toFixed(1)+"%"+(p.ev>0?" 💰":"")+")":"")).join("\n") : "⭐ <b>Pronóstico más probable:</b> "+esc(x.pick.market)+" · <b>"+x.pick.prob.toFixed(1)+"%</b>"+(x.pick.odd?" · @"+x.pick.odd.toFixed(2)+" (EV "+(x.pick.ev>=0?"+":"")+x.pick.ev.toFixed(1)+"%"+(x.pick.ev>0?" 💰":"")+")":"")+"")
  ].join("\n");
 }).join("\n\n━━━━━━━━━━━━━━\n\n");
 if(mode==="top3"){
  const seen=new Set<string>();
  const bestPlayers=chosen.flatMap((x:any)=>x.playerMarkets?.candidates??[])
   .filter((p:any)=>p.n>=5&&p.minutes>=300&&p.hitPct>=65)
   .sort((a:any,b:any)=>(a.sourcePriority??1)-(b.sourcePriority??1)||b.hitPct-a.hitPct||b.n-a.n||b.avg-a.avg)
   .filter((p:any)=>{if(seen.has(p.playerKey))return false;seen.add(p.playerKey);return true;})
   .slice(0,3);
  msg+="\n\n🎯 <b>MEJORES TIPS INDIVIDUALES</b>\n"+(bestPlayers.length
   ?bestPlayers.map((p:any)=>"• <b>"+esc(p.name)+"</b> ("+esc(p.team)+") · "+esc(p.market)+" · "+p.avg.toFixed(2)+"/partido · "+p.hitPct.toFixed(0)+"% ("+p.n+" partidos) · "+esc(p.sourceLabel)).join("\n")
   :"No hay pronósticos individuales con muestra verificada suficiente (mínimo 5 partidos, 300 minutos y 65% de acierto).");
 }
 const heading=mode==="top3"?`🏆 <b>TOP 3 CANCHA · ${firstDay}</b>`:mode==="search"?`🔎 <b>CANCHA · BÚSQUEDA (${CANCHA_LOOKAHEAD_DAYS} DÍAS)</b>`:`⚽ <b>CANCHA · PRÓXIMA JORNADA (${firstDay})</b>`;
 const footer="\n\n<i>Datos históricos y estimaciones orientativas; no son garantías ni recomendaciones de apuesta.</i>";
 if(mode==="menu" || mode==="search"){
  const analysed=new Set(chosen.map((x:any)=>String(x.m.id)));
  const q=normalizeName(term);
  const scope=mode==="search"?ms.filter((m:any)=>normalizeName(m.equipo_local?.nombre??"").includes(q)||normalizeName(m.equipo_visitante?.nombre??"").includes(q)):ms;
  const missing=scope.filter((m:any)=>!analysed.has(String(m.id)));
  if(missing.length){
   const missingText=missing.map((m:any)=>"• "+esc(fmtTime(new Date(m.fecha_utc)))+" · "+esc(m.equipo_local?.nombre??"Local")+" — "+esc(m.equipo_visitante?.nombre??"Visitante")+" <i>(sin muestra suficiente)</i>");
   msg += "\n\n📋 <b>OTROS PARTIDOS DEL CALENDARIO</b>\n"+missingText.join("\n");
  }
 }
 const blocks:string[]=[];
 const separator="\n\n━━━━━━━━━━━━━━\n\n";
 const entries=msg.split(separator);
 let current="";
 const maxTelegramBody=3300;
 for(const entry of entries){
  const next=current?current+separator+entry:entry;
  if(current&&next.length>maxTelegramBody){blocks.push(current);current=entry;}
  else current=next;
 }
 if(current)blocks.push(current);
 for(let i=0;i<blocks.length;i++){
  await telegram("sendMessage",{
   chat_id:chatId,
   text:heading+(blocks.length>1?" · "+(i+1)+"/"+blocks.length:"")+"\n\n"+blocks[i]+footer,
   parse_mode:"HTML"
  });
 }
}


async function ensureBankrollMovement(movement: {
  account_id: string;
  bet_id: string;
  movement_type: string;
  amount_cents: number;
  description: string;
  idempotency_key: string;
}) {
  const matchesExpected = (row: any) =>
    String(row.account_id) === String(movement.account_id) &&
    String(row.bet_id) === String(movement.bet_id) &&
    row.movement_type === movement.movement_type &&
    Number(row.amount_cents) === Number(movement.amount_cents);

  const { data: existing, error: lookupError } = await supabase
    .from("bankroll_movements")
    .select("account_id, bet_id, movement_type, amount_cents")
    .eq("idempotency_key", movement.idempotency_key)
    .maybeSingle();

  if (lookupError) throw lookupError;

  if (existing) {
    if (!matchesExpected(existing)) {
      throw new Error("La clave idempotente ya existe con datos diferentes.");
    }
    return;
  }

  const { error: insertError } = await supabase
    .from("bankroll_movements")
    .insert(movement);

  if (!insertError) return;

  // Puede haber ganado otra ejecución concurrente.
  const { data: raced, error: racedError } = await supabase
    .from("bankroll_movements")
    .select("account_id, bet_id, movement_type, amount_cents")
    .eq("idempotency_key", movement.idempotency_key)
    .maybeSingle();

  if (racedError) throw racedError;

  if (raced && matchesExpected(raced)) return;

  throw insertError;
}
type PredictionSettlementSummary = {
  checked: number;
  settled: number;
  won: number;
  lost: number;
  unmatched: number;
  ambiguous: number;
  unsupported: number;
};

async function settleModelPredictions(): Promise<PredictionSettlementSummary> {
  const summary: PredictionSettlementSummary = {
    checked: 0, settled: 0, won: 0, lost: 0, unmatched: 0, ambiguous: 0, unsupported: 0,
  };
  const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data: pending, error: pendingError } = await supabase
    .from("quant_prediction_log")
    .select("id,sport_key,home_team,away_team,commence_time,market_key,selection,line")
    .eq("result_status", "pending")
    .lt("commence_time", cutoff)
    .order("commence_time", { ascending: true })
    .limit(1000);
  if (pendingError) throw new Error("No se pudieron leer pronósticos pendientes: " + pendingError.message);
  if (!pending?.length) return summary;

  summary.checked = pending.length;
  const competitionBySport: Record<string, string> = {
    soccer_spain_la_liga: "140",
    soccer_epl: "39",
    soccer_italy_serie_a: "135",
    soccer_germany_bundesliga: "78",
    soccer_uefa_champs_league: "2",
    soccer_uefa_europa_conference_league: "848",
  };
  const eligible = pending.filter((p: any) => Boolean(competitionBySport[String(p.sport_key ?? "")]));
  summary.unsupported = pending.length - eligible.length;
  if (!eligible.length) return summary;

  const kickoffTimes = eligible
    .map((p: any) => new Date(p.commence_time).getTime())
    .filter((n: number) => Number.isFinite(n));
  if (!kickoffTimes.length) return summary;
  const marginMs = 24 * 60 * 60 * 1000;
  const from = new Date(Math.min(...kickoffTimes) - marginMs).toISOString();
  const to = new Date(Math.max(...kickoffTimes) + marginMs).toISOString();
  const competitionIds = [...new Set(eligible.map((p: any) => competitionBySport[String(p.sport_key)]))];

  const { data: fixtures, error: fixturesError } = await supabase
    .from("partidos")
    .select("id,competid_id,fecha_utc,equipo_local_id,equipo_visitante_id,goles_local,goles_visitante,estado,fuente")
    .in("competid_id", competitionIds)
    .eq("estado", "FINISHED")
    .not("goles_local", "is", null)
    .not("goles_visitante", "is", null)
    .gte("fecha_utc", from)
    .lte("fecha_utc", to)
    .limit(2000);
  if (fixturesError) throw new Error("No se pudieron leer resultados finalizados: " + fixturesError.message);
  if (!fixtures?.length) {
    summary.unmatched = eligible.length;
    return summary;
  }

  const teamIds = [...new Set(fixtures.flatMap((f: any) => [f.equipo_local_id, f.equipo_visitante_id]))];
  const { data: teams, error: teamsError } = await supabase
    .from("equipos")
    .select("id,nombre")
    .in("id", teamIds);
  if (teamsError) throw new Error("No se pudieron leer los nombres de los equipos: " + teamsError.message);
  const teamNameById = new Map<string, string>((teams ?? []).map((t: any) => [String(t.id), String(t.nombre ?? "")]));

  const fixtureIndex = new Map<string, any[]>();
  for (const f of fixtures) {
    const home = teamNameById.get(String(f.equipo_local_id)) ?? "";
    const away = teamNameById.get(String(f.equipo_visitante_id)) ?? "";
    if (!home || !away || !f.fecha_utc) continue;
    const key = [String(f.competid_id), teamKey(home), teamKey(away)].join("|");
    const list = fixtureIndex.get(key) ?? [];
    list.push({ ...f, home_name: home, away_name: away });
    fixtureIndex.set(key, list);
  }

  for (const p of eligible) {
    const competitionId = competitionBySport[String(p.sport_key)];
    const key = [competitionId, teamKey(String(p.home_team ?? "")), teamKey(String(p.away_team ?? ""))].join("|");
    const fixtureMatch = findUniqueFixtureMatch(fixtureIndex.get(key) ?? [], p.commence_time);
    if (fixtureMatch.status === "missing") {
      summary.unmatched++;
      continue;
    }
    if (fixtureMatch.status === "ambiguous") {
      summary.ambiguous++;
      continue;
    }

    const fixture = fixtureMatch.fixture;
    const homeScore = Number(fixture.goles_local);
    const awayScore = Number(fixture.goles_visitante);
    if (!Number.isInteger(homeScore) || !Number.isInteger(awayScore)) {
      summary.unmatched++;
      continue;
    }

    const actual = evaluatePredictionOutcome(
      String(p.market_key ?? ""),
      String(p.selection ?? ""),
      p.line == null ? null : Number(p.line),
      homeScore,
      awayScore,
    );
    if (actual === null) {
      summary.unsupported++;
      continue;
    }

    const outcome = actual === 1;
    const { error: updateError } = await supabase
      .from("quant_prediction_log")
      .update({
        result_status: outcome ? "won" : "lost",
        settled_at: new Date().toISOString(),
        home_score: homeScore,
        away_score: awayScore,
        actual_value: actual,
        outcome,
        settlement_source: String(fixture.fuente ?? "football-data.org"),
        settlement_payload: {
          provider: String(fixture.fuente ?? "football-data.org"),
          match_id: fixture.id,
          competition_id: fixture.competid_id,
          kickoff_utc: fixture.fecha_utc,
          home_team_verified: fixture.home_name,
          away_team_verified: fixture.away_name,
          status: fixture.estado,
        },
      })
      .eq("id", p.id)
      .eq("result_status", "pending");
    if (updateError) throw new Error("Error liquidando pronóstico " + p.id + ": " + updateError.message);
    summary.settled++;
    if (outcome) summary.won++;
    else summary.lost++;
  }
  return summary;
}



function normalizePlayerTipName(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(cf|fc|sc|ac|as|ud|cd|real|club|football|balompie|de|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function formatPlayerMinute(minute: unknown, extra: unknown): string {
  const m=Number(minute), e=Number(extra);
  return Number.isFinite(m) ? String(m)+(Number.isFinite(e)&&e>0?"+"+e:"")+"'": "";
}
async function sendPlayerTips(chatId) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const get = (t) => parts.find(p=>p.type===t)?.value ?? "";
  const today = `${get("year")}-${get("month")}-${get("day")}`;
  const from = new Date(Date.now()-36*3600000).toISOString();
  const to = new Date(Date.now()+36*3600000).toISOString();

  const {data:rawMatches,error:matchError} = await supabase.from("partidos")
    .select("id,fecha_utc,estado,goles_local,goles_visitante,competid_id,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .gte("fecha_utc",from).lte("fecha_utc",to).order("fecha_utc").limit(150);
  if(matchError) throw new Error("TIPS partidos: "+matchError.message);
  const matches = (rawMatches??[]).filter(m =>
    new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"})
      .format(new Date(m.fecha_utc)) === today
  );
  if (!matches.length) {
    await telegram("sendMessage",{chat_id:chatId,text:"🎯 <b>TIPS DE JUGADORES · "+today+"</b>\n\nNo hay partidos registrados para hoy.",parse_mode:"HTML"});
    return;
  }

  const allStats = [];
  let offset = 0;
  while (true) {
    const {data,error} = await supabase.from("player_match_stats")
      .select("provider,fixture_id,league_id,season,match_date,home_team,away_team,team_name,player_id,player_name,minutes_played,goals,shots_total,shots_on_target,yellow_cards,red_cards,fouls_committed,captured_at")
      .order("match_date",{ascending:false}).range(offset,offset+999);
    if (error) throw new Error("TIPS estadísticas: "+error.message);
    const page = data??[];
    allStats.push(...page);
    if (page.length < 1000) break;
    offset += 1000;
    if (offset >= 20000) break;
  }

  const clean = (v) => String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/\b(cf|fc|sc|ac|as|ud|cd|club|football|balompie|the|sk|sv|afc|pae|ssc|rb)\b/g," ")
    .replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");
  const aliases = {
    "manchester united":"man utd","manchester utd":"man utd","man united":"man utd",
    "sporting clube portugal":"sporting cp","sporting lisbon":"sporting cp",
    "bayern munchen":"bayern munich","internazionale milano":"inter","inter milano":"inter",
    "paris saint germain":"psg","athletic club":"athletic","real betis":"betis",
    "real sociedad":"sociedad","racing club lens":"lens","atletico madrid":"atletico madrid"
  };
  const teamKey = (v) => {
    const k=clean(v);
    return aliases[k]??k;
  };
  const sameTeam = (a,b) => {
    const x=teamKey(a), y=teamKey(b);
    return !!x && !!y && x===y;
  };
  const asNum = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
  const dedup = new Map();
  const ordered = [...allStats].sort((a,b) => {
    const ap = String(a.provider??"").toLowerCase()==="api-football" ? 1 : 0;
    const bp = String(b.provider??"").toLowerCase()==="api-football" ? 1 : 0;
    if (ap!==bp) return bp-ap;
    return new Date(b.captured_at??b.match_date??0).getTime()-new Date(a.captured_at??a.match_date??0).getTime();
  });
  for (const r of ordered) {
    const who = r.player_id!=null ? String(r.player_id) : clean(r.player_name);
    const key = `${r.fixture_id}|${who}`;
    if (!dedup.has(key)) dedup.set(key,r);
  }
  const stats = [...dedup.values()];

  const aggregate = (rows) => {
    const byPlayer = new Map();
    for (const r of rows) {
      const name=String(r.player_name??"").trim();
      const minutes=asNum(r.minutes_played);
      if (!name || minutes<=0) continue;
      const key = r.player_id!=null ? String(r.player_id) : clean(name);
      const p=byPlayer.get(key)??{name,fixtures:new Map(),minutes:0,goals:0,shots:0,on:0,yellow:0,red:0,fouls:0};
      const fid=String(r.fixture_id);
      if (!p.fixtures.has(fid)) {
        p.fixtures.set(fid,{date:r.match_date,goals:asNum(r.goals)});
        p.minutes+=minutes;
        p.goals+=asNum(r.goals);
        p.shots+=asNum(r.shots_total);
        p.on+=asNum(r.shots_on_target);
        p.yellow+=asNum(r.yellow_cards);
        p.red+=asNum(r.red_cards);
        p.fouls+=asNum(r.fouls_committed);
      }
      byPlayer.set(key,p);
    }
    return [...byPlayer.values()].map(p=>{
      const games=[...p.fixtures.values()].sort((a,b)=>new Date(a.date??0)-new Date(b.date??0));
      let streak=0;
      for(let i=games.length-1;i>=0;i--){if(asNum(games[i].goals)>0)streak++;else break;}
      const n=p.fixtures.size;
      return {...p,n,goals90:p.minutes?p.goals*90/p.minutes:0,shots90:p.minutes?p.shots*90/p.minutes:0,
        on90:p.minutes?p.on*90/p.minutes:0,yellow90:p.minutes?p.yellow*90/p.minutes:0,
        red90:p.minutes?p.red*90/p.minutes:0,fouls90:p.minutes?p.fouls*90/p.minutes:0,
        goalsPerGame:n?p.goals/n:0,shotsPerGame:n?p.shots/n:0,onPerGame:n?p.on/n:0,
        cards:p.yellow+p.red,cardPerGame:n?(p.yellow+p.red)/n:0,foulsPerGame:n?p.fouls/n:0,
        accuracy:p.shots?p.on/p.shots*100:0,streak};
    });
  };
  const confidence = (n) => n>=8 ? "muestra amplia" : n>=4 ? "confianza media" : "confianza baja";
  const dec = (v) => Number(v??0).toFixed(2);
  const pick = (arr,fn) => [...arr].filter(p=>fn(p)).sort((a,b)=>fn(b)-fn(a))[0]??null;
  const compName = (m) => Array.isArray(m.competicion) ? m.competicion[0]?.nombre??"Competición" : m.competicion?.nombre??"Competición";

  const eventIds=matches.map(m=>Number(m.id));
  const {data:evs,error:eventError}=await supabase.from("partido_eventos")
    .select("partido_id,proveedor,minuto,minuto_extra,jugador,tipo,detalle,raw_payload")
    .in("partido_id",eventIds).order("minuto").order("minuto_extra");
  if(eventError) throw new Error("TIPS eventos: "+eventError.message);
  const verified=(evs??[]).filter(e=>e.raw_payload?.verified===true||String(e.proveedor??"").toUpperCase()==="UEFA");
  const eventsByMatch=new Map();
  for(const e of verified){const k=String(e.partido_id);eventsByMatch.set(k,[...(eventsByMatch.get(k)??[]),e]);}

  const sections=["🎯 <b>TIPS DE JUGADORES · "+today+"</b>",
    "Histórico individual separado por competición y acumulado global. Solo estadísticas guardadas; no son alineaciones confirmadas."];
  for(const m of matches){
    const home=String(Array.isArray(m.equipo_local)?m.equipo_local[0]?.nombre??"Local":m.equipo_local?.nombre??"Local");
    const away=String(Array.isArray(m.equipo_visitante)?m.equipo_visitante[0]?.nombre??"Visitante":m.equipo_visitante?.nombre??"Visitante");
    const comp=compName(m);
    const compId=Number(m.competid_id);
    const time=new Date(m.fecha_utc).toLocaleTimeString("es-ES",{timeZone:TZ,hour:"2-digit",minute:"2-digit"});
    const lines=[`\n<b>${esc(home)} – ${esc(away)}</b> · ${esc(comp)} · ${time}`];

    for(const [icon,team] of [["🏠",home],["✈️",away]]){
      const teamRows=stats.filter(r=>sameTeam(r.team_name,team));
      const global=aggregate(teamRows);
      const compRows=teamRows.filter(r=>Number(r.league_id)===compId);
      const specific=aggregate(compRows);
      const useSpecific=specific.length>0;
      const primary=useSpecific?specific:global;
      const sourceLabel=useSpecific?"competición":"global disponible";
      if(!global.length){
        lines.push(`${icon} <b>${esc(team)}</b>: no hay estadísticas individuales guardadas para este equipo; no invento candidatos.`);
        continue;
      }
      const totalMatches=Math.max(0,...global.map(p=>p.n));
      const specificMatches=Math.max(0,...specific.map(p=>p.n));
      lines.push(`${icon} <b>${esc(team)}</b> · muestra global: ${totalMatches} partidos · ${specificMatches} en ${esc(comp)}.`);
      const scorer=pick(primary,p=>p.goals);
      const card=pick(primary,p=>p.cards);
      const foul=pick(primary,p=>p.fouls);
      const shooter=pick(primary,p=>p.on>0||p.shots>0);
      if(scorer){
        const gp=global.find(p=>p.name===scorer.name)??scorer;
        lines.push(`⚽ Goles (${sourceLabel}): <b>${esc(scorer.name)}</b> · ${scorer.goals} goles/${scorer.n} PJ · ${dec(scorer.goals90)} por 90' · racha actual ${scorer.streak}. Global: ${gp.goals} goles/${gp.n} PJ.`);
      } else lines.push("⚽ Goleadores: sin goles registrados en la muestra; no hay candidato fiable.");
      if(card){
        const gp=global.find(p=>p.name===card.name)??card;
        lines.push(`🟨 Tarjetas (${sourceLabel}): <b>${esc(card.name)}</b> · ${card.yellow} amarillas, ${card.red} rojas · ${dec(card.cards/card.n)} por partido · ${dec(card.yellow90+card.red90)} por 90'. Global: ${gp.cards} tarjetas.`);
      } else lines.push("🟨 Tarjetas: sin tarjetas registradas en la muestra.");
      if(foul){
        const gp=global.find(p=>p.name===foul.name)??foul;
        lines.push(`🛑 Faltas (${sourceLabel}): <b>${esc(foul.name)}</b> · ${dec(foul.foulsPerGame)} por partido · ${dec(foul.fouls90)} por 90'. Global: ${gp.fouls} faltas/${gp.n} PJ.`);
      } else lines.push("🛑 Faltas: sin faltas registradas en la muestra.");
      if(shooter){
        const gp=global.find(p=>p.name===shooter.name)??shooter;
        lines.push(`🎯 Remates (${sourceLabel}): <b>${esc(shooter.name)}</b> · ${dec(shooter.shotsPerGame)} tiros/PJ, ${dec(shooter.onPerGame)} a puerta/PJ · ${dec(shooter.accuracy)}% a puerta · ${dec(shooter.on90)} a puerta/90'. Global: ${gp.shots} tiros, ${gp.on} a puerta.`);
      } else lines.push("🎯 Remates: sin tiros registrados en la muestra.");
      const sample=useSpecific?specificMatches:totalMatches;
      lines.push(`<i>${confidence(sample)} · ${useSpecific?"señal específica de "+esc(comp):"solo histórico global; no hay muestra de "+esc(comp)}. Datos de varias competiciones no se presentan como si fueran de una sola.</i>`);
    }
    const matchEvents=eventsByMatch.get(String(m.id))??[];
    if(matchEvents.length){
      lines.push("🔴 <b>Eventos confirmados</b>");
      for(const e of matchEvents){
        const type=String(e.tipo??"").toLowerCase()==="goal"?"⚽ Gol":"🟨 "+esc(e.detalle??"Tarjeta");
        lines.push(`• ${type} ${esc(e.jugador??"Jugador no identificado")} · ${formatPlayerMinute(e.minuto,e.minuto_extra)}`);
      }
    } else lines.push("🔴 Sin goles o tarjetas verificados guardados todavía.");
    sections.push(lines.join("\n"));
  }

  const note="\n\n<i>Las medias se calculan solo con partidos y minutos disponibles. Muestras cortas implican confianza baja; el histórico global complementa, pero no sustituye, al de la competición. Los datos ausentes no se estiman.</i>";
  let msg="";
  for(const section of sections){
    if((msg+"\n\n"+section+note).length>3900&&msg){
      await telegram("sendMessage",{chat_id:chatId,text:msg,parse_mode:"HTML"});
      msg=section;
    } else msg+=(msg?"\n\n":"")+section;
  }
  if(msg) await telegram("sendMessage",{chat_id:chatId,text:msg+note,parse_mode:"HTML"});
}
async function handleUpdate(update: any) {
  const cb = update.callback_query;
  if (cb?.data && String(cb.data).startsWith("next_day:")) {
    const cbChatId = cb.message?.chat?.id;
    const afterDate = String(cb.data).slice("next_day:".length);
    await telegram("answerCallbackQuery", { callback_query_id: cb.id });
    if (cbChatId) await sendUpcomingFixtures(cbChatId, afterDate);
    return;
  }
  const msg = update.message;
  const chatId = msg?.chat?.id;
  const text = msg?.text?.trim();
  if (!chatId || !text) return;

  // ================================================================
  const isTrackerOwner =
    TELEGRAM_CHAT_ID.length > 0 &&
    msg?.chat?.type === "private" &&
    String(chatId) === TELEGRAM_CHAT_ID &&
    String(msg?.from?.id ?? "") === TELEGRAM_CHAT_ID;

  const trackerCommands = new Set([
    "📊 HISTORIAL",
    "➕ Registrar apuesta",
    "📋 Mis apuestas",
    "💰 Bankroll",
    "📈 Resumen",
    "💸 Liquidar",
    "✏️ Editar cuota",
    "🗑️ Borrar apuesta",
  ]);

  if (!isTrackerOwner && (
    trackerCommands.has(text) ||
    (/^(Editar cuota|Borrar apuesta|CONFIRMAR BORRADO) [0-9a-f-]{36}$/i.test(text))
  )) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "⛔ El historial de apuestas es de uso privado."
    });
    return;
  }

  if (isTrackerOwner) {
    try {
  // BETTING TRACKER — Registro, historial, bankroll y liquidaciones
  // ================================================================

  if (text === "↩️ Menú" || text.startsWith("/start")) {
    await deleteBettingSession(String(chatId));
  }

  if (text === "📊 HISTORIAL") {
    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📊 <b>HISTORIAL DE APUESTAS</b>\nSelecciona una operación:",
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [
          ["➕ Registrar apuesta"],
          ["📋 Mis apuestas", "💰 Bankroll"],
          ["📈 Resumen", "💸 Liquidar"],
          ["✏️ Editar cuota"],
          ["🗑️ Borrar apuesta"],
          ["↩️ Menú"],
        ],
        resize_keyboard: true,
      },
    });
    return;
  }

  if (text === "➕ Registrar apuesta") {
    await startBetFixturePicker(chatId);
    return;
  }

  if (text === "📋 Mis apuestas") {
    await deleteBettingSession(String(chatId));
    const { data: bets, error } = await supabase
      .from("bets")
      .select("event_name, competition, market, selection, odds, stake_cents, status, payout_cents, created_at, source_type")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) throw error;

    if (!bets?.length) {
      await telegram("sendMessage", { chat_id: chatId, text: "Todavía no hay apuestas registradas." });
      return;
    }

    const lines = bets.map((bet: any) => {
      const status = ({
        pending: "⏳ Pendiente",
        won: "🟢 Ganada",
        lost: "🔴 Perdida",
        void: "⚪ Anulada",
        cash_out: "💸 Cash out",
      } as Record<string, string>)[bet.status] ?? bet.status;

      return [
        ...(bet.source_type === "surebet" ? ["🗃️ <b>HISTÓRICO SUREBET</b> · Solo consulta"] : []),
        `<b>${esc(bet.event_name)}</b>`,
        `${esc(bet.competition ?? "Sin competición")} · ${esc(bet.market)} · ${esc(bet.selection)}`,
        `Cuota ${Number(bet.odds).toFixed(2)} · Stake ${(bet.stake_cents / 100).toFixed(2)} €`,
        `${status}${bet.payout_cents !== null ? ` · Cobro ${(bet.payout_cents / 100).toFixed(2)} €` : ""}`,
      ].join("\n");
    });

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📋 <b>ÚLTIMAS 10 APUESTAS</b>\n\n" + lines.join("\n\n"),
      parse_mode: "HTML",
    });
    return;
  }

  if (text === "✏️ Editar cuota") {
    await deleteBettingSession(String(chatId));

    const { data: pendingBets, error } = await supabase
      .from("bets")
      .select("id, event_name, market, selection, odds")
      .eq("status", "pending")
      .neq("source_type", "surebet")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) throw error;

    if (!pendingBets?.length) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No tienes apuestas pendientes para editar.",
      });
      return;
    }

    const keyboard = pendingBets.map((bet: any) => [{
      text: `Editar cuota ${bet.id}`,
    }]);
    keyboard.push([{ text: "↩️ Menú" }]);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "✏️ <b>Selecciona la apuesta cuya cuota quieres cambiar:</b>",
      parse_mode: "HTML",
      reply_markup: { keyboard, resize_keyboard: true },
    });
    return;
  }

  const editOddsSelection = text.match(/^Editar cuota ([0-9a-f-]{36})$/i);
  if (editOddsSelection) {
    const { data: bet, error } = await supabase
      .from("bets")
      .select("id, event_name, market, selection, odds, status, source_type")
      .eq("id", editOddsSelection[1])
      .maybeSingle();

    if (error) throw error;

    if (!bet || bet.status !== "pending" || bet.source_type === "surebet") {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La apuesta no existe, está protegida como histórico o ya no está pendiente.",
      });
      return;
    }

    await saveBettingSession(String(chatId), {
      step: "edit_odds",
      data: { betId: bet.id },
    });

    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        `Partido: ${esc(bet.event_name)}\n` +
        `Mercado: ${esc(bet.market)} · ${esc(bet.selection)}\n` +
        `Cuota actual: ${Number(bet.odds).toFixed(2)}\n\n` +
        "📈 Introduce la nueva cuota decimal:",
      reply_markup: { force_reply: true },
    });
    return;
  }

  // BORRADO SEGURO DE APUESTAS PENDIENTES
  if (text === "🗑️ Borrar apuesta") {
    await deleteBettingSession(String(chatId));

    const { data: pendingBets, error } = await supabase
      .from("bets")
      .select("id, event_name, market, selection, odds, stake_cents, source_type")
      .eq("status", "pending")
      // Excluir registros históricos de Surebet para proteger su liquidación antigua.
      .neq("source_type", "surebet")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) throw error;

    if (!pendingBets?.length) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No tienes apuestas pendientes que se puedan borrar.",
      });
      return;
    }

    const keyboard = pendingBets.map((bet: any) => [{
      text: `Borrar apuesta ${bet.id}`,
    }]);
    keyboard.push([{ text: "↩️ Menú" }]);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🗑️ <b>Selecciona la apuesta pendiente que quieres borrar:</b>",
      parse_mode: "HTML",
      reply_markup: { keyboard, resize_keyboard: true },
    });
    return;
  }

  const deleteBetSelection = text.match(/^Borrar apuesta ([0-9a-f-]{36})$/i);
  if (deleteBetSelection) {
    const { data: bet, error } = await supabase
      .from("bets")
      .select("id, event_name, market, selection, odds, stake_cents, status, source_type")
      .eq("id", deleteBetSelection[1])
      .maybeSingle();

    if (error) throw error;

    // Los registros antiguos de Surebet siguen protegidos frente a borrado desde el tracker.
    if (!bet || bet.status !== "pending" || bet.source_type === "surebet") {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La apuesta no existe, ya no está pendiente o está protegida.",
      });
      return;
    }

    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        "⚠️ <b>CONFIRMAR BORRADO</b>\n\n" +
        `Partido: ${esc(bet.event_name)}\n` +
        `Mercado: ${esc(bet.market)} · ${esc(bet.selection)}\n` +
        `Importe que se devolverá: ${(Number(bet.stake_cents) / 100).toFixed(2)} €\n\n` +
        "Esta acción no se puede deshacer.",
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [
          [{ text: `CONFIRMAR BORRADO ${bet.id}` }],
          [{ text: "Cancelar borrado" }],
        ],
        resize_keyboard: true,
      },
    });
    return;
  }

  if (text === "Cancelar borrado") {
    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Borrado cancelado. La apuesta sigue intacta.",
      reply_markup: {
        keyboard: [["↩️ Menú"], ["↩️ Menú"]],
        resize_keyboard: true,
      },
    });
    return;
  }

  const confirmDeleteBet = text.match(/^CONFIRMAR BORRADO ([0-9a-f-]{36})$/i);
  if (confirmDeleteBet) {
    const { data, error } = await supabase.rpc("delete_pending_bet", {
      p_bet_id: confirmDeleteBet[1],
    });

    if (error) throw error;

    if (!data?.success) {
      throw new Error("El borrado no ha sido confirmado por la base de datos.");
    }

    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        "✅ <b>Apuesta borrada correctamente.</b>\n" +
        `Se han devuelto ${(Number(data.reversed_stake_cents) / 100).toFixed(2)} € al bankroll.`,
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [["↩️ Menú"], ["↩️ Menú"]],
        resize_keyboard: true,
      },
    });
    return;
  }
  if (text === "💰 Bankroll") {
    await deleteBettingSession(String(chatId));

    const { data: accounts, error: accountError } = await supabase
      .from("betting_accounts")
      .select("id, bookmaker")
      .order("bookmaker");

    if (accountError) throw accountError;

    const movements: any[] = [];

    for (let offset = 0; ; offset += 1000) {
      const { data: page, error: movementError } = await supabase
        .from("bankroll_movements")
        .select("account_id, amount_cents")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + 999);

      if (movementError) throw movementError;

      const rows = page ?? [];
      movements.push(...rows);

      if (rows.length < 1000) break;
    }

    let total = 0;
    const lines = (accounts ?? []).map((account: any) => {
      const balance = (movements ?? [])
        .filter((movement: any) => movement.account_id === account.id)
        .reduce((sum: number, movement: any) => sum + Number(movement.amount_cents), 0);

      total += balance;
      return `• <b>${esc(account.bookmaker)}</b>: ${(balance / 100).toFixed(2)} €`;
    });

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "💰 <b>BANKROLL POR CASA</b>\n\n" +
        (lines.length ? lines.join("\n") : "No hay cuentas configuradas.") +
        `\n\n<b>Total:</b> ${(total / 100).toFixed(2)} €`,
      parse_mode: "HTML",
    });
    return;
  }

  if (text === "📈 Resumen") {
    await deleteBettingSession(String(chatId));

    const all: any[] = [];

    for (let offset = 0; ; offset += 1000) {
      const { data: page, error } = await supabase
        .from("bets")
        .select("id, created_at, status, stake_cents, payout_cents")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + 999);

      if (error) throw error;

      const rows = page ?? [];
      all.push(...rows);

      if (rows.length < 1000) break;
    }

    const pending = all.filter((bet: any) => bet.status === "pending");
    const settled = all.filter((bet: any) =>
      ["won", "lost", "cash_out"].includes(bet.status)
    );
    const won = all.filter((bet: any) => bet.status === "won");
    const lost = all.filter((bet: any) => bet.status === "lost");

    const realized = settled.reduce(
      (sum: number, bet: any) =>
        sum + Number(bet.payout_cents ?? 0) - Number(bet.stake_cents),
      0,
    );

    const settledStake = settled.reduce(
      (sum: number, bet: any) => sum + Number(bet.stake_cents),
      0,
    );
    const roi = settledStake > 0 ? (realized / settledStake) * 100 : 0;

    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        "📈 <b>RESUMEN DE RENTABILIDAD</b>\n\n" +
        `Apuestas registradas: <b>${all.length}</b>\n` +
        `Pendientes: <b>${pending.length}</b>\n` +
        `Ganadas: <b>${won.length}</b>\n` +
        `Perdidas: <b>${lost.length}</b>\n\n` +
        `Beneficio neto realizado: <b>${(realized / 100).toFixed(2)} €</b>\n` +
        `ROI realizado: <b>${roi.toFixed(2)} %</b>`,
      parse_mode: "HTML",
    });
    return;
  }

  if (text === "💸 Liquidar") {
    await deleteBettingSession(String(chatId));

    const { data: pendingBets, error } = await supabase
      .from("bets")
      .select("id, event_name, market, selection, odds, stake_cents")
      .eq("status", "pending")
      .neq("source_type", "surebet")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) throw error;

    if (!pendingBets?.length) {
      await telegram("sendMessage", { chat_id: chatId, text: "No tienes apuestas pendientes de liquidar." });
      return;
    }

    const keyboard = pendingBets.map((bet: any) => [
      { text: `Liquidar ${bet.id}` },
    ]);

    keyboard.push([{ text: "↩️ Menú" }]);

    await telegram("sendMessage", {
      chat_id: chatId,
      text: "💸 <b>Selecciona la apuesta que quieres liquidar:</b>",
      parse_mode: "HTML",
      reply_markup: { keyboard, resize_keyboard: true },
    });
    return;
  }

  const selectedBet = text.match(/^Liquidar ([0-9a-f-]{36})$/i);
  if (selectedBet) {
    const { data: bet, error } = await supabase
      .from("bets")
      .select("id, event_name, stake_cents, status, source_type")
      .eq("id", selectedBet[1])
      .maybeSingle();

    if (error) throw error;
    if (!bet || bet.status !== "pending" || bet.source_type === "surebet") {
      await telegram("sendMessage", { chat_id: chatId, text: "La apuesta no existe, está protegida como histórico o ya está liquidada." });
      return;
    }

    await saveBettingSession(String(chatId), {
      step: "settle_result",
      data: { betId: bet.id },
    });

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `Resultado de <b>${esc(bet.event_name)}</b>:`,
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [
          ["🟢 Ganada", "🔴 Perdida"],
          ["⚪ Anulada", "💸 Cash out"],
          ["↩️ Menú"],
        ],
        resize_keyboard: true,
      },
    });
    return;
  }

  const bettingSession = await getBettingSession(String(chatId));
  const sessionData = (bettingSession?.data ?? {}) as Record<string, any>;

  if (bettingSession?.step === "edit_odds") {
    const odds = Number(text.replace(",", "."));

    if (!Number.isFinite(odds) || odds <= 1 || odds > 10000) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Cuota no válida. Introduce un número superior a 1, por ejemplo 1.85.",
      });
      return;
    }

    const betId = String(sessionData.betId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(betId)) {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La sesión de edición no es válida. Vuelve a seleccionar la apuesta.",
      });
      return;
    }

    const { data: updatedBet, error: updateError } = await supabase
      .from("bets")
      .update({ odds })
      .eq("id", betId)
      .eq("status", "pending")
      .neq("source_type", "surebet")
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedBet) {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No se ha actualizado: la apuesta ya no existe o ha dejado de estar pendiente.",
      });
      return;
    }

    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ Cuota actualizada correctamente: <b>${odds.toFixed(2)}</b>. El stake y el bankroll no se han modificado.`,
      parse_mode: "HTML",
    });
    return;
  }

  if (/^📅 \d{4}-\d{2}-\d{2}$/.test(text)) {
    const selectedDate = text.slice(3);
    const currentSession = await getBettingSession(String(chatId));
    const dates = (currentSession?.data?.availableDates ?? []) as string[];

    if (!dates.includes(selectedDate)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Esa fecha ya no está disponible. Vuelve a iniciar el registro.",
      });
      return;
    }

    await showBetFixturesForDate(chatId, selectedDate, dates);
    return;
  }

  if (text === "✍️ Partido manual") {
    await saveBettingSession(String(chatId), {
      step: "match",
      data: {},
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "⚽ Escribe el partido (ejemplo: Real Madrid - Sevilla):",
      reply_markup: { force_reply: true },
    });
    return;
  }

  const fixtureButton = text.match(/^⚽ .* #(\d+)$/);
  if (fixtureButton) {
    if (bettingSession?.step !== "fixture_match") {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "⚠️ Esta selección ha caducado. Pulsa Registrar apuesta para empezar de nuevo.",
      });
      return;
    }
    const fixtureId = fixtureButton[1];
    const { data: fixture, error: fixtureError } = await supabase
      .from("partidos")
      .select("id,fecha_utc,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
      .eq("id", fixtureId)
      .single();

    const selectedDate = String(sessionData?.date ?? "");
    const availableDates = Array.isArray(sessionData?.availableDates)
      ? sessionData.availableDates.map(String)
      : [];
    const fixtureDate = fixture?.fecha_utc
      ? madridDate(new Date(fixture.fecha_utc))
      : "";

    if (
      fixtureError ||
      !fixture ||
      !availableDates.includes(selectedDate) ||
      fixtureDate !== selectedDate
    ) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No se ha podido recuperar ese partido. Vuelve a elegirlo.",
      });
      return;
    }

    const home = (fixture.equipo_local as any)?.[0]?.nombre ?? (fixture.equipo_local as any)?.nombre ?? "Local";
    const away = (fixture.equipo_visitante as any)?.[0]?.nombre ?? (fixture.equipo_visitante as any)?.nombre ?? "Visitante";
    const competition = (fixture.competicion as any)?.[0]?.nombre ?? (fixture.competicion as any)?.nombre ?? "Competición sin nombre";

    await saveBettingSession(String(chatId), {
      step: "market",
      data: {
        match: `${home} - ${away}`,
        competition,
        fixture_id: fixture.id,
      },
    });

    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ ${home} - ${away}\n🏆 ${competition}\n\n📊 Escribe el mercado (ejemplo: Ganador, Más de 2.5 goles, Córners):`,
      reply_markup: { force_reply: true },
    });
    return;
  }
  if (bettingSession?.step === "match") {
    if (text.length < 3) {
      await telegram("sendMessage", { chat_id: chatId, text: "Escribe un nombre de partido válido." });
      return;
    }
    await saveBettingSession(String(chatId), { step: "competition", data: { match: text } });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🏆 Escribe la competición:",
      reply_markup: { force_reply: true },
    });
    return;
  }

  if (bettingSession?.step === "competition") {
    await saveBettingSession(String(chatId), {
      step: "market",
      data: { ...sessionData, competition: text },
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📊 Escribe el mercado (ejemplo: Ganador, Más de 2.5 goles, Córners):",
      reply_markup: { force_reply: true },
    });
    return;
  }

  if (bettingSession?.step === "market") {
    await saveBettingSession(String(chatId), {
      step: "selection",
      data: { ...sessionData, market: text },
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🎯 Escribe la selección (ejemplo: Real Madrid, Más de 2.5):",
      reply_markup: { force_reply: true },
    });
    return;
  }

  if (bettingSession?.step === "selection") {
    await saveBettingSession(String(chatId), {
      step: "odds",
      data: { ...sessionData, selection: text },
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📈 Introduce la cuota decimal (ejemplo: 1.85):",
      reply_markup: { force_reply: true },
    });
    return;
  }

  if (bettingSession?.step === "odds") {
    const odds = Number(text.replace(",", "."));
    if (!Number.isFinite(odds) || odds <= 1 || odds > 10000) {
      await telegram("sendMessage", { chat_id: chatId, text: "Cuota no válida. Introduce un número superior a 1, por ejemplo 1.85." });
      return;
    }
    await saveBettingSession(String(chatId), {
      step: "bookmaker",
      data: { ...sessionData, odds },
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🏦 Selecciona la casa de apuestas:",
      reply_markup: {
        keyboard: [
          ["Bet365", "Betfair"],
          ["DAZN Bet"],
          ["↩️ Menú"],
        ],
        resize_keyboard: true,
      },
    });
    return;
  }

  if (bettingSession?.step === "bookmaker") {
    const allowedBookmakers = ["Bet365", "Betfair", "DAZN Bet"];
    if (!allowedBookmakers.includes(text)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Selecciona una de las casas disponibles: Bet365, Betfair o DAZN Bet.",
      });
      return;
    }

    await saveBettingSession(String(chatId), {
      step: "stake",
      data: { ...sessionData, bookmaker: text },
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "💶 Introduce el importe apostado en euros (ejemplo: 10 o 2,50):",
      reply_markup: { force_reply: true },
    });
    return;
  }

  if (bettingSession?.step === "stake") {
    const stake = Number(text.replace(",", "."));
    const stakeCents = Math.round(stake * 100);

    if (!Number.isFinite(stake) || stake <= 0 || !Number.isSafeInteger(stakeCents) || stakeCents <= 0) {
      await telegram("sendMessage", { chat_id: chatId, text: "Importe no válido. Introduce una cantidad positiva, por ejemplo 10 o 2,50." });
      return;
    }

    if (!Number.isSafeInteger(update?.update_id)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No se ha podido identificar de forma segura este mensaje. Vuelve a enviar el importe.",
      });
      return;
    }

    const { data: account, error: accountError } = await supabase
      .from("betting_accounts")
      .select("id")
      .eq("bookmaker", sessionData.bookmaker)
      .single();

    if (accountError || !account) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No se encuentra la cuenta de esa casa. Comprueba que esté configurada en el bankroll.",
      });
      return;
    }

    const idempotencyKey = `manual:${chatId}:${update.update_id}`;

    const betPayload = {
      account_id: account.id,
      source_type: "manual",
      event_name: sessionData.match,
      competition: sessionData.competition,
      market: sessionData.market,
      selection: sessionData.selection,
      odds: sessionData.odds,
      stake_cents: stakeCents,
      status: "pending",
      payout_cents: null,
      idempotency_key: idempotencyKey,
    };

    const { data: insertedBet, error: betError } = await supabase
      .from("bets")
      .upsert(betPayload, {
        onConflict: "idempotency_key",
        ignoreDuplicates: true,
      })
      .select("id")
      .maybeSingle();

    if (betError) {
      console.error("betting_tracker_insert_bet_failed", betError);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "No se pudo guardar la apuesta. No se ha confirmado el movimiento de bankroll.",
      });
      return;
    }

    let betId = insertedBet?.id;

    if (!betId) {
      const { data: existingBet, error: existingBetError } = await supabase
        .from("bets")
        .select("id, account_id, event_name, competition, market, selection, odds, stake_cents, source_type")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();

      if (existingBetError || !existingBet) {
        console.error("betting_tracker_idempotency_lookup_failed", existingBetError);
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "No se ha podido verificar si la apuesta ya estaba registrada. Comprueba el historial antes de repetirla.",
        });
        return;
      }

      const sameBet =
        String(existingBet.account_id) === String(account.id) &&
        existingBet.source_type === "manual" &&
        existingBet.event_name === sessionData.match &&
        existingBet.competition === sessionData.competition &&
        existingBet.market === sessionData.market &&
        existingBet.selection === sessionData.selection &&
        Number(existingBet.odds) === Number(sessionData.odds) &&
        Number(existingBet.stake_cents) === stakeCents;

      if (!sameBet) {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "⚠️ La clave de este mensaje ya está asociada a otra apuesta. Requiere revisión.",
        });
        return;
      }

      betId = existingBet.id;
    }

    try {
      await ensureBankrollMovement({
        account_id: account.id,
        bet_id: betId,
        movement_type: "stake",
        amount_cents: -stakeCents,
        description: `Apuesta: ${sessionData.match}`,
        idempotency_key: `stake:${betId}`,
      });
    } catch (movementError) {
      console.error("betting_tracker_stake_movement_failed", movementError);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `⚠️ La apuesta ${betId} existe, pero no se ha podido verificar su movimiento de bankroll. No la repitas; requiere revisión.`,
      });
      return;
    }

    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        "✅ <b>APUESTA REGISTRADA</b>\n\n" +
        `Partido: ${esc(sessionData.match)}\n` +
        `Competición: ${esc(sessionData.competition)}\n` +
        `Mercado: ${esc(sessionData.market)}\n` +
        `Selección: ${esc(sessionData.selection)}\n` +
        `Cuota: ${Number(sessionData.odds).toFixed(2)}\n` +
        `Casa: ${esc(sessionData.bookmaker)}\n` +
        `Stake: ${(stakeCents / 100).toFixed(2)} €\n` +
        "Estado: ⏳ Pendiente",
      parse_mode: "HTML",
    });
    return;
  }
  if (bettingSession?.step === "settle_result") {
    const resultMap: Record<string, string> = {
      "🟢 Ganada": "won",
      "🔴 Perdida": "lost",
      "⚪ Anulada": "void",
      "💸 Cash out": "cash_out",
    };
    const result = resultMap[text];

    if (!result) {
      await telegram("sendMessage", { chat_id: chatId, text: "Selecciona Ganada, Perdida, Anulada o Cash out." });
      return;
    }

    const { data: bet, error } = await supabase
      .from("bets")
      .select("id, account_id, stake_cents, status, source_type")
      .eq("id", sessionData.betId)
      .maybeSingle();

    if (error) throw error;
    if (!bet || bet.status !== "pending" || bet.source_type === "surebet") {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", { chat_id: chatId, text: "La apuesta no existe, está protegida como histórico o ya no está pendiente." });
      return;
    }

    if (result === "won" || result === "cash_out") {
      await saveBettingSession(String(chatId), {
        step: "settle_payout",
        data: { betId: bet.id, result },
      });
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "💶 Introduce el importe total realmente cobrado en euros (no el beneficio):",
        reply_markup: { force_reply: true },
      });
      return;
    }

    const payoutCents = result === "void" ? Number(bet.stake_cents) : 0;

    const { data: updatedBet, error: updateError } = await supabase
      .from("bets")
      .update({
        status: result,
        payout_cents: payoutCents,
        settled_at: new Date().toISOString(),
      })
      .eq("id", bet.id)
      .eq("status", "pending")
      .neq("source_type", "surebet")
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedBet) {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La apuesta ha cambiado de estado en otra operación. No se ha añadido ningún movimiento.",
      });
      return;
    }

    if (payoutCents > 0) {
      try {
        await ensureBankrollMovement({
          account_id: bet.account_id,
          bet_id: bet.id,
          movement_type: "payout",
          amount_cents: payoutCents,
          description: `Liquidación: ${result}`,
          idempotency_key: `payout:${bet.id}`,
        });
      } catch (payoutError) {
        console.error("betting_tracker_payout_movement_failed", payoutError);

        const { data: existingMovement, error: verifyError } = await supabase
          .from("bankroll_movements")
          .select("id")
          .eq("idempotency_key", `payout:${bet.id}`)
          .maybeSingle();

        if (!verifyError && !existingMovement) {
          const { data: rollback, error: rollbackError } = await supabase
            .from("bets")
            .update({
              status: "pending",
              payout_cents: null,
              settled_at: null,
            })
            .eq("id", bet.id)
            .eq("status", result)
            .eq("payout_cents", payoutCents)
            .select("id")
            .maybeSingle();

          if (rollbackError || !rollback) {
            console.error("betting_tracker_settlement_rollback_failed", rollbackError);
            await telegram("sendMessage", {
              chat_id: chatId,
              text: `⚠️ No se pudo registrar el cobro ni verificar la reversión de la apuesta ${bet.id}. Requiere revisión manual.`,
            });
            return;
          }

          await telegram("sendMessage", {
            chat_id: chatId,
            text: "No se pudo registrar el movimiento de cobro. La apuesta se ha devuelto a pendiente.",
          });
          return;
        }

        await telegram("sendMessage", {
          chat_id: chatId,
          text: `⚠️ No se ha podido verificar el movimiento de cobro de la apuesta ${bet.id}. No se ha revertido automáticamente para evitar descuadrar el bankroll.`,
        });
        return;
      }
    }

    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `✅ Apuesta liquidada: ${result === "lost" ? "Perdida" : "Anulada"}.`,
    });
    return;
  }
  if (bettingSession?.step === "settle_payout") {
    if (sessionData.result !== "won" && sessionData.result !== "cash_out") {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La sesión de liquidación no es válida. Vuelve a iniciar la liquidación.",
      });
      return;
    }

    const payout = Number(text.replace(",", "."));
    const payoutCents = Math.round(payout * 100);

    if (!Number.isFinite(payout) || payout < 0 || !Number.isSafeInteger(payoutCents)) {
      await telegram("sendMessage", { chat_id: chatId, text: "Cobro no válido. Introduce el importe total cobrado en euros." });
      return;
    }

    const { data: bet, error } = await supabase
      .from("bets")
      .select("id, account_id, status, stake_cents, source_type")
      .eq("id", sessionData.betId)
      .maybeSingle();

    if (error) throw error;
    if (!bet || bet.status !== "pending" || bet.source_type === "surebet") {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", { chat_id: chatId, text: "La apuesta no existe, está protegida como histórico o ya no está pendiente." });
      return;
    }

    const { data: updatedBet, error: updateError } = await supabase
      .from("bets")
      .update({
        status: sessionData.result,
        payout_cents: payoutCents,
        settled_at: new Date().toISOString(),
      })
      .eq("id", bet.id)
      .eq("status", "pending")
      .neq("source_type", "surebet")
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedBet) {
      await deleteBettingSession(String(chatId));
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "La apuesta ha cambiado de estado en otra operación. No se ha añadido ningún movimiento.",
      });
      return;
    }

    if (payoutCents > 0) {
      try {
        await ensureBankrollMovement({
          account_id: bet.account_id,
          bet_id: bet.id,
          movement_type: "payout",
          amount_cents: payoutCents,
          description: `Liquidación: ${sessionData.result}`,
          idempotency_key: `payout:${bet.id}`,
        });
      } catch (payoutError) {
        console.error("betting_tracker_payout_movement_failed", payoutError);

        const { data: existingMovement, error: verifyError } = await supabase
          .from("bankroll_movements")
          .select("id")
          .eq("idempotency_key", `payout:${bet.id}`)
          .maybeSingle();

        if (!verifyError && !existingMovement) {
          const { data: rollback, error: rollbackError } = await supabase
            .from("bets")
            .update({
              status: "pending",
              payout_cents: null,
              settled_at: null,
            })
            .eq("id", bet.id)
            .eq("status", sessionData.result)
            .eq("payout_cents", payoutCents)
            .select("id")
            .maybeSingle();

          if (rollbackError || !rollback) {
            console.error("betting_tracker_settlement_rollback_failed", rollbackError);
            await telegram("sendMessage", {
              chat_id: chatId,
              text: `⚠️ No se pudo registrar el cobro ni verificar la reversión de la apuesta ${bet.id}. Requiere revisión manual.`,
            });
            return;
          }

          await telegram("sendMessage", {
            chat_id: chatId,
            text: "No se pudo registrar el movimiento de cobro. La apuesta se ha devuelto a pendiente.",
          });
          return;
        }

        await telegram("sendMessage", {
          chat_id: chatId,
          text: `⚠️ No se ha podido verificar el movimiento de cobro de la apuesta ${bet.id}. No se ha revertido automáticamente para evitar descuadrar el bankroll.`,
        });
        return;
      }
    }

    const net = payoutCents - Number(bet.stake_cents);
    await deleteBettingSession(String(chatId));
    await telegram("sendMessage", {
      chat_id: chatId,
      text:
        "✅ <b>APUESTA LIQUIDADA</b>\n\n" +
        `Cobro real: ${(payoutCents / 100).toFixed(2)} €\n` +
        `Estado: ${sessionData.result === "won" ? "Ganada" : "Cash out"}\n` +
        `Beneficio neto: ${(net / 100).toFixed(2)} €`,
      parse_mode: "HTML",
    });
    return;
  }
    } catch (trackerError) {
      console.error(
        "betting_tracker_update_failed",
        trackerError instanceof Error
          ? trackerError.stack ?? trackerError.message
          : String(trackerError)
      );

      try {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "⚠️ No he podido completar o confirmar la operación. Antes de repetirla, revisa el Historial y el Bankroll.",
        });
      } catch (notificationError) {
        console.error(
          "betting_tracker_error_notification_failed",
          notificationError instanceof Error
            ? notificationError.message
            : String(notificationError)
        );
      }
    }
  }

  if (text === "↩️ Menú") {
    await telegram("sendMessage", { chat_id: chatId, text: "Menú principal:", reply_markup: KEYBOARD });
    return;
  }
  if (text.startsWith("/start")) {
    await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: "⚽ <b>Bot Quant · CANCHA</b>\nUn único modelo, calendario y registro de apuestas.", reply_markup: KEYBOARD });
    return;
  }
  if (text === "/cancha" || text === "⚽ CANCHA" || text === "⚽ Cancha") { await cancha(chatId, "menu"); return; }
  if (text === "/cuotas" || text.toLowerCase() === "sincronizar cuotas") {
    const nowIso = new Date().toISOString();
    const maxIso = new Date(Date.now() + 5 * 86400000).toISOString();
    const { data: upMatches } = await supabase
      .from("partidos")
      .select("id,fecha_utc,competid_id,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
      .gte("fecha_utc", nowIso)
      .lte("fecha_utc", maxIso)
      .order("fecha_utc", { ascending: true })
      .limit(20);
    const mapCompId = (nm: string, cid: any) => {
      const s = normalizeName(nm);
      if (s.includes("champions")) return "2";
      if (s.includes("europa league")) return "3";
      if (s.includes("conference")) return "848";
      if (s.includes("laliga") || s.includes("primera") || s.includes("spain")) return "140";
      if (s.includes("premier") || s.includes("england")) return "39";
      if (s.includes("bundesliga") || s.includes("germany")) return "78";
      if (s.includes("serie a") || s.includes("italy")) return "135";
      if (s.includes("ligue 1") || s.includes("france")) return "61";
      return String(cid ?? "2");
    };
    const payloadMatches = (upMatches ?? []).map((m: any) => ({
      id: Number(m.id),
      home: String(m.equipo_local?.nombre ?? ""),
      away: String(m.equipo_visitante?.nombre ?? ""),
      kickoff: String(m.fecha_utc ?? ""),
      competitionId: mapCompId(String(m.competicion?.nombre ?? ""), m.competid_id)
    })).filter((m: any) => m.id && m.home && m.away && m.kickoff);
    const fnUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/sync-the-odds-api`;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const r = await fetch(fnUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${anon}`,
        "apikey": anon
      },
      body: JSON.stringify({ force: true, matches: payloadMatches })
    });
    const resJson = await r.json().catch(() => null);
    const d = resJson?.diagnostics ?? {};
    const msg = resJson
      ? `🔄 Sync The Odds API (${r.status})\n• Partidos enviados: ${payloadMatches.length}\n• Emparejados: ${d.matchedMatches ?? 0}\n• Cuotas guardadas: ${d.verifiedQuotes ?? 0} (${resJson.stored ? "OK en BD" : "sin guardar"})\n• Casas: ${(d.bookmakers ?? []).join(", ") || "—"}\n• Queda cuota API: ${d.quota?.remaining ?? "?"}`
      : `🔄 Sync The Odds API (${r.status}): error leyendo respuesta`;
    await telegram("sendMessage", { chat_id: chatId, text: msg });
    return;
  }
  if (text === "🎯 TIPS DE JUGADORES" || text === "/tips" || text === "🎯 Tips de jugadores") { await sendPlayerTips(chatId); return; }
  if (text === "/top3" || text === "🏆 TOP 3 CANCHA" || text === "🏆 Top 3 Cancha") { await cancha(chatId, "top3"); return; }
  if (text === '/comparativa' || text === '\ud83c\udfaf Comparativa y aciertos' || text === 'Comparativa y aciertos') { await sendComparativaAciertos(chatId); return; }
  if (text === "📅 PRÓXIMOS PARTIDOS") { await sendUpcomingFixtures(chatId); return; }
  if (text === "/resultados" || text === "📋 Resultados") { await sendResultadosLigas(chatId); return; }
  if (text === "/clasificacion" || text === "📊 Clasificación") { await sendClasificacionLigas(chatId); return; }
  if (text === "🔎 BUSCAR PARTIDO" || text === "🔎 Buscar partido") {
    await telegram("sendMessage", { chat_id: chatId, text: "Escribe /buscar seguido del nombre de un equipo. Ejemplo: /buscar Real Madrid" });
    return;
  }
  if (text.startsWith("/buscar")) {
    const term = text.replace(/^\/buscar\s*/i, "").trim();
    if (!term) { await telegram("sendMessage", { chat_id: chatId, text: "Indica el equipo. Ejemplo: /buscar Real Madrid" }); return; }
    await cancha(chatId, "search", term);
    return;
  }
}

async function sendComparativaAciertos(chatId: number | string) {
  const { data, error } = await supabase.from('cancha_prediction_snapshots').select('*').eq('status', 'SETTLED').order('kickoff_at', { ascending: false }).limit(25);
  if (error) throw new Error('Comparativa y aciertos: ' + error.message);
  const rows = Array.isArray(data) ? data : [];
  const leagueMap: Record<string, string> = { '140': '140 · LaLiga', '39': '39 · Premier League', '135': '135 · Serie A', '78': '78 · Bundesliga', '2': '2 · Champions League', '848': '848 · Conference League', '5': '5 · Nations League', 'ESP1': 'ESP1 · LaLiga', 'E0': 'E0 · Premier League', 'I1': 'I1 · Serie A', 'D1': 'D1 · Bundesliga' };
  const normLeague = (raw: any) => { const s = String(raw ?? '').trim(); if (!s) return ''; return leagueMap[s] ?? s; };
  const shortTeam = (raw: any) => String(raw ?? 'Equipo').replace(/\b(CF|FC|UD|CD|SD|AC|AS|SS|SC|SV|1\.|04|1909|1913)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  const { data: als } = await supabase.from('equipo_alias').select('hist_league,hist_team').limit(1000);
  const teamLeague = new Map<string, string>();
  for (const a of (als ?? [])) { const k = String((a as any).hist_team ?? '').trim().toLowerCase(); const lg = normLeague((a as any).hist_league); if (k && lg && !teamLeague.has(k)) teamLeague.set(k, lg); }
  const guessLeague = (r: any) => { const direct = normLeague(r?.league_name ?? r?.competition_name ?? r?.competition ?? r?.league ?? r?.prediction_payload?.league_name ?? r?.prediction_payload?.competition ?? r?.prediction_payload?.league ?? r?.actual_payload?.league_name ?? r?.actual_payload?.competition ?? r?.league_code ?? r?.prediction_payload?.league_code ?? r?.competition_id ?? r?.competid_id); if (direct) return direct; const h = String(r?.home_team ?? '').trim().toLowerCase(); const aw = String(r?.away_team ?? '').trim().toLowerCase(); return teamLeague.get(h) ?? teamLeague.get(aw) ?? 'Sin liga'; };
  const parseScore = (val: any) => { const m = String(val ?? '').match(/(\d+)\s*[-–:]\s*(\d+)/); return m ? [Number(m[1]), Number(m[2])] : null; };
  const toProb = (val: any) => { const n = Number(val); return Number.isFinite(n) && n >= 0 ? n : null; };
  const fmtBias = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2);
  type Band = { total: number; hits: number };
  const makeBand = (): Band => ({ total: 0, hits: 0 });
  const applyBand = (b: Band, hit: boolean) => { b.total += 1; if (hit) b.hits += 1; };
  const fmtPctLabel = (hits: number, total: number) => {
    if (total <= 0) return '—';
    const pct = Math.round((hits / total) * 100);
    return pct === 100 ? '\ud83d\udcaf ' + hits + '/' + total + ' (100%)' : hits + '/' + total + ' (' + pct + '%)';
  };
  const fmtBand = (b: Band) => fmtPctLabel(b.hits, b.total);
  const byLeague = new Map<string, { total: number; hits: number; exacts: number; predGoals: number; realGoals: number; scoredCount: number; o25_m: Band; o25_h: Band; btts_m: Band; btts_h: Band; items: string[] }>();
  let totalAll = 0; let hitsAll = 0; let exactsAll = 0; let predGoalsAll = 0; let realGoalsAll = 0; let scoredAll = 0;
  const gO25M = makeBand(); const gO25H = makeBand(); const gBttsM = makeBand(); const gBttsH = makeBand();
  for (const r of rows) {
    const a = r.actual_payload ?? {}; const p = r.prediction_payload ?? {}; const m = p.metrics ?? {};
    const pred = parseScore(p.scoreline ?? p.pred_score ?? (p.home_goals != null && p.away_goals != null ? p.home_goals + '-' + p.away_goals : ''));
    const real = (a.home_goals != null && a.away_goals != null) ? [Number(a.home_goals), Number(a.away_goals)] : parseScore(a.scoreline ?? a.result ?? '');
    const lg = guessLeague(r);
    if (!byLeague.has(lg)) byLeague.set(lg, { total: 0, hits: 0, exacts: 0, predGoals: 0, realGoals: 0, scoredCount: 0, o25_m: makeBand(), o25_h: makeBand(), btts_m: makeBand(), btts_h: makeBand(), items: [] });
    const bucket = byLeague.get(lg)!;
    let hit: boolean | null = null; let exactHit = false;
    if (pred && real && Number.isFinite(pred[0]) && Number.isFinite(pred[1]) && Number.isFinite(real[0]) && Number.isFinite(real[1])) {
      const pSign = Math.sign(pred[0] - pred[1]); const rSign = Math.sign(real[0] - real[1]);
      exactHit = pred[0] === real[0] && pred[1] === real[1];
      hit = exactHit || (pSign === rSign);
      bucket.total += 1; totalAll += 1;
      const predTotalGoals = pred[0] + pred[1];
      const realTotalGoals = Number.isFinite(Number(a.total_goals)) ? Number(a.total_goals) : (real[0] + real[1]);
      const bttsReal = real[0] > 0 && real[1] > 0;
      bucket.predGoals += predTotalGoals; bucket.realGoals += realTotalGoals; bucket.scoredCount += 1;
      predGoalsAll += predTotalGoals; realGoalsAll += realTotalGoals; scoredAll += 1;
      if (hit) { bucket.hits += 1; hitsAll += 1; }
      if (exactHit) { bucket.exacts += 1; exactsAll += 1; }
      const pO25 = toProb(m.over_2_5_pct ?? p.over_2_5_pct);
      if (pO25 !== null && pO25 >= 50) {
        const o25Hit = realTotalGoals >= 3;
        if (pO25 >= 65) { applyBand(bucket.o25_h, o25Hit); applyBand(gO25H, o25Hit); } else { applyBand(bucket.o25_m, o25Hit); applyBand(gO25M, o25Hit); }
      }
      const pBtts = toProb(m.btts_pct ?? p.btts_pct);
      if (pBtts !== null && pBtts >= 50) {
        if (pBtts >= 65) { applyBand(bucket.btts_h, bttsReal); applyBand(gBttsH, bttsReal); } else { applyBand(bucket.btts_m, bttsReal); applyBand(gBttsM, bttsReal); }
      }
    }
    const pTxt = pred ? pred[0] + '-' + pred[1] : esc(String(p.scoreline ?? '\u2014'));
    const rTxt = real ? real[0] + '-' + real[1] : '?';
    const mark = exactHit ? '\ud83c\udfaf' : hit === true ? '\u2705' : hit === false ? '\u274c' : '\u2139\ufe0f';
    bucket.items.push(mark + ' ' + esc(shortTeam(r.home_team)) + ' vs ' + esc(shortTeam(r.away_team)) + ' · <code>' + pTxt + '</code> → <b>' + rTxt + '</b>');
  }
  const pctGlobal = totalAll > 0 ? Math.round((hitsAll / totalAll) * 100) : 0;
  const goalsLine = scoredAll > 0 ? ' · Goles pred <b>' + predGoalsAll + '</b> vs real <b>' + realGoalsAll + '</b>' : '';
  const biasGlobal = scoredAll > 0 ? ' · Sesgo <b>' + fmtBias((realGoalsAll - predGoalsAll) / scoredAll) + 'g</b>' : '';
  const lines = [
    '\ud83c\udfaf <b>FIABILIDAD POR LIGA</b> (' + rows.length + ' resueltos · Exactos: <b>' + exactsAll + '</b>)',
    '1X2: <b>' + fmtPctLabel(hitsAll, totalAll) + '</b>' + goalsLine + biasGlobal,
    '+2.5: 50-64% <b>' + fmtBand(gO25M) + '</b> · \u226565% <b>' + fmtBand(gO25H) + '</b>',
    'BTTS: 50-64% <b>' + fmtBand(gBttsM) + '</b> · \u226565% <b>' + fmtBand(gBttsH) + '</b>'
  ];
  const sortedLeagues = [...byLeague.entries()].sort(([, a], [, b]) => {
    const pctA = a.total > 0 ? a.hits / a.total : -1;
    const pctB = b.total > 0 ? b.hits / b.total : -1;
    if (pctB !== pctA) return pctB - pctA;
    if (b.total !== a.total) return b.total - a.total;
    return b.hits - a.hits;
  });
  let bestLeague = ''; let bestScore = -1;
  let alertLeague = ''; let alertRiskScore = -Infinity;
  for (const [lg, b] of sortedLeagues) {
    const pctLg = b.total > 0 ? Math.round((b.hits / b.total) * 100) : 0;
    const biasVal = b.scoredCount > 0 ? (b.realGoals - b.predGoals) / b.scoredCount : null;
    const biasLg = biasVal !== null ? ' · ' + fmtBias(biasVal) + 'g' : '';
    lines.push('', '🏆 <b>' + esc(lg) + '</b> · <b>' + fmtPctLabel(b.hits, b.total) + '</b>' + biasLg);
    for (const line of b.items.slice(0, 6)) lines.push(line);
    if (b.total >= 2) { const rankScore = pctLg + Math.min(b.total, 10); if (rankScore > bestScore) { bestScore = rankScore; bestLeague = (pctLg === 100 ? '\ud83d\udcaf ' : '') + esc(lg) + ' (' + pctLg + '%)'; } }
    if (b.total >= 2 && biasVal !== null && biasVal > 0.5) { const riskScore = (100 - pctLg) + biasVal * 15; if (riskScore > alertRiskScore) { alertRiskScore = riskScore; alertLeague = esc(lg) + ' (' + pctLg + '% · ' + fmtBias(biasVal) + 'g)'; } }
  }
  if (alertLeague || bestLeague) {
    lines.push('', '💡 <b>RECOMENDACIÓN RÁPIDA</b>');
    if (alertLeague) lines.push('⚠️ Alerta: <b>' + alertLeague + '</b>');
    if (bestLeague) lines.push('✅ Mejor calibración: <b>' + bestLeague + '</b>');
  }
  await telegram('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: lines.join('\n'), reply_markup: KEYBOARD });
}


async function sendResultadosLigas(chatId: number | string): Promise<void> {
  const { data, error } = await supabase.from("partidos")
    .select("fecha_utc,competid_id,goles_local,goles_visitante,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .eq("estado", "FINISHED")
    .not("goles_local", "is", null)
    .not("goles_visitante", "is", null)
    .order("fecha_utc", { ascending: false })
    .limit(60);
  if (error) throw new Error("Resultados: " + error.message);
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) { await telegram("sendMessage", { chat_id: chatId, text: "No hay resultados finalizados registrados todavía.", reply_markup: KEYBOARD }); return; }
  const byLeague = new Map<string, string[]>();
  for (const r of rows) {
    const lg = String((r as any).competicion?.nombre ?? ("Liga " + r.competid_id));
    if (!byLeague.has(lg)) byLeague.set(lg, []);
    const arr = byLeague.get(lg)!;
    if (arr.length < 10) {
      const h = esc(String((r as any).equipo_local?.nombre ?? "Local"));
      const a = esc(String((r as any).equipo_visitante?.nombre ?? "Visitante"));
      arr.push("• " + h + " <b>" + r.goles_local + "-" + r.goles_visitante + "</b> " + a);
    }
  }
  const blocks: string[] = ["📋 <b>ÚLTIMOS RESULTADOS POR LIGA</b>"];
  for (const [lg, items] of byLeague.entries()) {
    blocks.push("\n🏆 <b>" + esc(lg) + "</b>\n" + items.join("\n"));
  }
  let buf = "";
  for (const b of blocks) {
    if ((buf + "\n" + b).length > 3800) {
      await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: buf.trim(), reply_markup: KEYBOARD });
      buf = b;
    } else {
      buf = buf ? (buf + "\n" + b) : b;
    }
  }
  if (buf.trim()) await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: buf.trim(), reply_markup: KEYBOARD });
}

async function sendClasificacionLigas(chatId: number | string): Promise<void> {
  const rows: any[] = [];
  for (let offset = 0; offset < 3000; offset += 1000) {
    const { data, error } = await supabase.from("partidos")
      .select("competid_id,goles_local,goles_visitante,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
      .eq("estado", "FINISHED")
      .gte("fecha_utc", "2026-07-01T00:00:00Z")
      .not("goles_local", "is", null)
      .not("goles_visitante", "is", null)
      .range(offset, offset + 999);
    if (error) throw new Error("Clasificación: " + error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  if (!rows.length) { await telegram("sendMessage", { chat_id: chatId, text: "No hay partidos finalizados esta temporada para calcular la clasificación.", reply_markup: KEYBOARD }); return; }
  type Row = { team: string; pj: number; gf: number; gc: number; pts: number };
  const leagues = new Map<string, Map<string, Row>>();
  for (const r of rows) {
    const lg = String(r.competicion?.nombre ?? ("Liga " + r.competid_id));
    if (!leagues.has(lg)) leagues.set(lg, new Map());
    const table = leagues.get(lg)!;
    const hName = String(r.equipo_local?.nombre ?? "Local");
    const aName = String(r.equipo_visitante?.nombre ?? "Visitante");
    if (!table.has(hName)) table.set(hName, { team: hName, pj: 0, gf: 0, gc: 0, pts: 0 });
    if (!table.has(aName)) table.set(aName, { team: aName, pj: 0, gf: 0, gc: 0, pts: 0 });
    const h = table.get(hName)!; const a = table.get(aName)!;
    const gl = Number(r.goles_local); const gv = Number(r.goles_visitante);
    h.pj++; a.pj++; h.gf += gl; h.gc += gv; a.gf += gv; a.gc += gl;
    if (gl > gv) { h.pts += 3; } else if (gl < gv) { a.pts += 3; } else { h.pts += 1; a.pts += 1; }
  }
  let buf = "📊 <b>CLASIFICACIÓN POR LIGA</b>";
  for (const [lg, table] of leagues.entries()) {
    const sorted = [...table.values()].sort((x, y) => (y.pts - x.pts) || ((y.gf - y.gc) - (x.gf - x.gc)) || (y.gf - x.gf));
    const lines = sorted.map((t, i) => {
      const dg = t.gf - t.gc;
      const dgTxt = (dg >= 0 ? "+" : "") + dg;
      return String(i + 1).padStart(2, " ") + ". " + esc(t.team.slice(0, 18)) + " · " + t.pj + "PJ · " + dgTxt + " · <b>" + t.pts + " pts</b>";
    });
    const block = "\n\n🏆 <b>" + esc(lg) + "</b>\n" + lines.join("\n");
    if ((buf + block).length > 3800) {
      await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: buf.trim(), reply_markup: KEYBOARD });
      buf = block.trim();
    } else {
      buf += block;
    }
  }
  if (buf.trim()) await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: buf.trim(), reply_markup: KEYBOARD });
}

async function sendUpcomingFixtures(chatId: number | string, afterDate?: string): Promise<void> {
  const now = new Date();
  const baseDate = afterDate ?? madridDate(now);
  const searchStart = madridMidnightUtc(addMadridCalendarDays(baseDate, 1));
  const { data: firstData, error: firstErr } = await supabase.from("partidos")
    .select("fecha_utc")
    .gte("fecha_utc", searchStart.toISOString())
    .order("fecha_utc", { ascending: true })
    .limit(1);
  if (firstErr) throw new Error("Calendario: " + firstErr.message);
  const firstRow = Array.isArray(firstData) ? firstData[0] : null;
  if (!firstRow?.fecha_utc) {
    const emptyMsg = afterDate
      ? "No hay más jornadas cargadas después del " + afterDate + "."
      : "No hay próximos partidos cargados en la base de datos.";
    await telegram("sendMessage", { chat_id: chatId, text: emptyMsg, reply_markup: KEYBOARD });
    return;
  }
  const nextDay = madridDate(new Date(firstRow.fecha_utc));
  const dayStart = madridMidnightUtc(nextDay);
  const dayEnd = madridMidnightUtc(addMadridCalendarDays(nextDay, 1));
  const { data: rows, error } = await supabase.from("partidos")
    .select("fecha_utc,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .gte("fecha_utc", dayStart.toISOString())
    .lt("fecha_utc", dayEnd.toISOString())
    .order("fecha_utc", { ascending: true })
    .limit(500);
  if (error) throw new Error("Calendario: " + error.message);
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    await telegram("sendMessage", { chat_id: chatId, text: "No hay próximos partidos cargados en la base de datos.", reply_markup: KEYBOARD });
    return;
  }
  const byLeague = new Map<string, string[]>();
  for (const r of list) {
    const lg = String((r as any).competicion?.nombre ?? "Otros");
    if (!byLeague.has(lg)) byLeague.set(lg, []);
    const h = esc(String((r as any).equipo_local?.nombre ?? "Local"));
    const a = esc(String((r as any).equipo_visitante?.nombre ?? "Visitante"));
    const tm = esc(fmtTime(new Date(r.fecha_utc)));
    byLeague.get(lg)!.push("🕒 " + tm + " · <b>" + h + "</b> vs <b>" + a + "</b>");
  }
  const chunks: string[] = [];
  let buf = "📅 <b>PRÓXIMA JORNADA · " + esc(nextDay) + "</b>";
  for (const [lg, items] of byLeague.entries()) {
    const block = "\n\n🏆 <b>" + esc(lg) + "</b>\n" + items.join("\n");
    if ((buf + block).length > 3800) {
      chunks.push(buf.trim());
      buf = block.trim();
    } else {
      buf += block;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  const inlineBtn = { inline_keyboard: [[{ text: "➡️ Siguiente jornada", callback_data: "next_day:" + nextDay }]] };
  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: chunks[i],
      reply_markup: isLast ? inlineBtn : KEYBOARD,
    });
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("OK", { status: 200 });
  const cronSecretHeader = req.headers.get("x-cron-secret");
  if (CRON_SECRET && cronSecretHeader === CRON_SECRET) {
    try {
      const settlement = await settleModelPredictions();
      return new Response(JSON.stringify({ ok: true, source: "cron", settlement }), { headers: { "Content-Type": "application/json" } });
    } catch (error) {
      console.error("legacy_prediction_settlement_failed", error instanceof Error ? error.message : String(error));
      return new Response(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }), { status: 500 });
    }
  }
  const secretHeader = req.headers.get("x-telegram-bot-api-secret-token");
  if (TELEGRAM_WEBHOOK_SECRET && secretHeader !== TELEGRAM_WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
  let update: any;
  try { update = await req.json(); } catch { return new Response("Bad Request", { status: 400 }); }
  try { await handleUpdate(update); }
  catch (err) { console.error("telegram_update_failed", err instanceof Error ? err.stack ?? err.message : String(err)); }
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
});


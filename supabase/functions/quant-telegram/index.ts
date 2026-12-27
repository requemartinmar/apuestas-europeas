// Bot Quant CANCHA — refactor candidato (sin cuotas ni motores de arbitraje)
// Candidate integration: predictions use only 2026/27 same-competition history.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CANCHA_LOOKAHEAD_DAYS, UPCOMING_LOOKAHEAD_DAYS, buildNoUpcomingCanchaMessage, getCanchaWindow, getUpcomingWindow } from "./cancha-window.ts";
import { formatUpcomingFixturesMessages } from "./upcoming-fixtures.ts";
import { formatCanchaMessages } from "./cancha-format.ts";
import { evaluatePredictionOutcome, findUniqueFixtureMatch } from "./settlement.ts";
import { predictCancha2026, type HistoricalMatch } from "./cancha-model-2026-27.ts";
import { buildSportScoreMatchInsight, readSportScoreLiveMatchesFromDatabase, sortSportScoreIncidents } from "./sportscore-live.ts";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TELEGRAM_WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
const SUPABASE_ANON_KEY = "sb_publishable_b1DCBTU0VrJz0pAY4Gx3lg_2mpCB-ev";
const supabasePublic = SUPABASE_ANON_KEY ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : supabase;
const TZ = "Europe/Madrid";
const MIN_GAMES_KNOWN = 5;
const KEYBOARD = {
  keyboard: [
    ["⚽ CANCHA", "🏆 TOP 3 CANCHA"],
    ["⭐ MI REAL MADRID"],
    ["📅 RESUMEN DIARIO CANCHA", "🎯 APUESTAS TOP CANCHA"],
    ["📅 PRÓXIMOS PARTIDOS", "🔎 BUSCAR PARTIDO"],
    ["🏟️ RESULTADOS HOY", "🔴 PARTIDOS EN JUEGO"],
    ["📊 CLASIFICACIÓN"],
    ["📊 PROPS L5", "🚩 CÓRNERS L5"],
      ["⚡ VALUE BETS", "🔥 JUGADORES"],
      ["📊 HISTORIAL"],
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
    .in("estado", ["SCHEDULED", "POSTPONED"])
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
  const tomorrow = addMadridCalendarDays(today, 1);
  const endDate = addMadridCalendarDays(tomorrow, 1);
  const start = madridMidnightUtc(tomorrow);
  const end = madridMidnightUtc(endDate);

  const { data, error } = await supabase
    .from("partidos")
    .select("fecha_utc")
    .gte("fecha_utc", start.toISOString())
    .lt("fecha_utc", end.toISOString())
    .in("estado", ["SCHEDULED", "POSTPONED"])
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
      text: "No hay partidos disponibles para mañana. Escribe el partido manualmente:",
      reply_markup: { force_reply: true },
    });
    return;
  }

  const firstDate = dates.includes(tomorrow) ? tomorrow : dates[0];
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
function poissonOver(lambda:number,line:number):number{if(!Number.isFinite(lambda)||lambda<=0)return 0;const limit=Math.floor(line);let term=Math.exp(-lambda),cum=term;for(let k=1;k<=limit;k++){term*=lambda/k;cum+=term;}return Math.max(0,Math.min(1,1-cum));}

async function fetchCanchaOdds(matches:any[]):Promise<Map<string,any>> {
  const valid=(matches??[]).filter((m:any)=>m?.id!=null&&m.fecha_utc&&new Date(m.fecha_utc).getTime()>Date.now());
  const result=new Map<string,any>();
  if(!valid.length)return result;
  const requestMatches=valid.slice(0,20).map((m:any)=>({
    id:Number(m.id),
    home:String(m.equipo_local?.nombre??""),
    away:String(m.equipo_visitante?.nombre??""),
    kickoff:m.fecha_utc,
    competitionId:m.competid_id??""
  }));
  const call=async(name:string)=>{
    const anonKey=Deno.env.get("SUPABASE_ANON_KEY")??"";
    const syncSecret=Deno.env.get("SYNC_FUNCTION_SECRET")??"";
    const publicOddsKey=Deno.env.get("PUBLIC_ODDS_SYNC_KEY")??"";
    const headers:Record<string,string>={
      "Content-Type":"application/json",
      "apikey":anonKey||SUPABASE_SERVICE_ROLE_KEY,
      "Authorization":"Bearer "+SUPABASE_SERVICE_ROLE_KEY
    };
    if(name==="sync-bookmaker-odds"){
      if(syncSecret)headers["x-sync-secret"]=syncSecret;
      else if(publicOddsKey)headers["Authorization"]="Bearer "+publicOddsKey;
    }
    const response=await fetch(SUPABASE_URL.replace(/\/$/,"")+"/functions/v1/"+name,{
      method:"POST",headers,body:JSON.stringify({force:false,matches:requestMatches}),
      signal:AbortSignal.timeout(25000)
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(name+" HTTP "+response.status+": "+String(data?.message??data?.status??"Error de proveedor"));
    return data??{};
  };
  const [primary,secondary]=await Promise.allSettled([
    call("sync-bookmaker-odds"),call("sync-the-odds-api")
  ]);
  const p=primary.status==="fulfilled"?primary.value:null;
  const s=secondary.status==="fulfilled"?secondary.value:null;
  for(const request of requestMatches){
    const a=(p?.matches??[]).find((x:any)=>String(x.id)===String(request.id));
    const b=(s?.matches??[]).find((x:any)=>String(x.id)===String(request.id));
    const base=a?.matched?a:b?.matched?b:a??b;
    if(!base?.matched)continue;
    const merged={...base,bookmakers:{...(a?.bookmakers??{})}};
    if(b?.matched){
      for(const house of ["Betfair","Bet365"]){
        const current=merged.bookmakers[house]??{};
        const incoming=b.bookmakers?.[house]??{};
        for(const section of ["ml","totals25","btts"]){
          current[section]={...(current[section]??{})};
          for(const [key,value] of Object.entries(incoming[section]??{})){
            if(current[section][key]==null&&value!=null)current[section][key]=value;
          }
        }
        current.markets=[...(current.markets??[])];
        for(const market of incoming.markets??[]){
          const same=current.markets.find((x:any)=>String(x.marketId)===String(market.marketId)&&String(x.marketName)===String(market.marketName)&&String(x.handicap??"")===String(market.handicap??""));
          if(!same)current.markets.push(market);
          else{
            same.outcomes=same.outcomes??[];
            for(const outcome of market.outcomes??[]){
              if(!same.outcomes.some((x:any)=>String(x.outcomeName)===String(outcome.outcomeName)&&String(x.playerName??"")===String(outcome.playerName??"")))same.outcomes.push(outcome);
            }
          }
        }
        current.updatedAt=current.updatedAt??incoming.updatedAt;
        current.capturedAt=current.capturedAt??incoming.capturedAt;
        merged.bookmakers[house]=current;
      }
    }
    result.set(String(request.id),merged);
  }
  return result;
}
function canchaOddsLines(match:any,pickMarket:string):string[] {
  if(!match?.matched)return ["◉ <b>CUOTAS REALES · BETFAIR EXCHANGE / BET365</b>","Sin cuotas verificadas asociadas a este partido."];
  const lines=["◉ <b>CUOTAS REALES · BETFAIR EXCHANGE / BET365</b>"];
  const books=["Betfair","Bet365"];
  const norm=(s:string)=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const findPrice=(book:any,market:string):number|null=>{
    const m=norm(market);
    let direct:any=null;
    if(m.includes("mas de 1,5")||m.includes("mas de 1.5"))direct=book?.markets?.find((x:any)=>/over.?under|total|goles|goals/i.test(String(x.marketName))&&Math.abs(Number(x.handicap)-1.5)<.001)?.outcomes?.find((x:any)=>/^(over|mas)(?:\\s|$)/i.test(String(x.outcomeName)));
    else if(m.includes("mas de 2,5")||m.includes("mas de 2.5"))direct=book?.totals25?.over??book?.markets?.find((x:any)=>/over.?under|total|goles|goals/i.test(String(x.marketName))&&Math.abs(Number(x.handicap)-2.5)<.001)?.outcomes?.find((x:any)=>/^(over|mas)$/i.test(String(x.outcomeName)));
    else if(m.includes("ambos marcan"))direct=book?.btts?.yes;
    else if(m.includes("victoria local"))direct=book?.ml?.home;
    else if(m.includes("empate"))direct=book?.ml?.draw;
    else if(m.includes("victoria visitante"))direct=book?.ml?.away;
    const n=Number(typeof direct==="object"&&direct!==null?direct.price:direct);return Number.isFinite(n)&&n>1?n:null;
  };
  const offers=books.map(name=>({name,price:findPrice(match.bookmakers?.[name],pickMarket),stamp:match.bookmakers?.[name]?.updatedAt??match.bookmakers?.[name]?.capturedAt??match.capturedAt})).filter(x=>x.price!=null);
  for(const name of books){
    const book=match.bookmakers?.[name]??{};
    const p=findPrice(book,pickMarket);
    lines.push("• "+name+": "+(p!=null?"<b>"+p.toFixed(2)+"</b>":"—"));
  }
  if(offers.length){
    const best=offers.slice().sort((a,b)=>(b.price??0)-(a.price??0))[0];
    lines.push("⭐ Mejor precio para "+esc(pickMarket)+": <b>"+best.name+" "+best.price!.toFixed(2)+"</b>");
    lines.push("Por 1 €: retorno "+best.price!.toFixed(2)+" € · beneficio "+(best.price!-1).toFixed(2)+" €");
  }else lines.push("Cuota no disponible para el pronóstico principal.");
  const combo=books.flatMap(name=>(match.bookmakers?.[name]?.markets??[]).flatMap((market:any)=>
    /bet builder|same game (multi|parlay)|combinada|combinado/i.test(String(market.marketName??""))
      ?(market.outcomes??[]).filter((o:any)=>o.active!==false&&Number(o.price)>1).map((o:any)=>({name,market:String(market.marketName),outcome:String(o.outcomeName??""),price:Number(o.price)}))
      :[]
  ));
  if(combo.length){
    const c=combo.sort((a,b)=>b.price-a.price)[0];
    lines.push("🧩 <b>SUPERCOMBINADA VERIFICADA</b>: "+esc(c.name)+" · "+esc(c.market)+" · "+esc(c.outcome)+" · cuota <b>"+c.price.toFixed(2)+"</b>");
    lines.push("Por 1 €: retorno "+c.price.toFixed(2)+" € · beneficio "+(c.price-1).toFixed(2)+" €");
  }else{
    lines.push("🧩 <b>SUPERCOMBINADA CANCHA</b>: no disponible. La casa no ha devuelto un precio exacto de Bet Builder; no se multiplican cuotas individuales.");
  }
  return lines;
}
async function cancha(chatId:number|string,mode:"menu"|"top3"|"search"|"detail"|"daily"|"bettingtop",term=""){
  const standingsMap = await fetchStandingsMap();
  const pStats30d = await fetchRecentPlayerStats30d();
 const now=new Date(),window=getCanchaWindow(now);
 const queryStart=window.start;
 const queryEnd=window.end;
 const PAGE_SIZE=1000;
 const ms:any[]=[];let offset=0;let me:any=null;
 while(true){
  let fixtureQuery=supabase.from("partidos").select("id,fecha_utc,equipo_local_id,equipo_visitante_id,competid_id,jornada_nombre,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)");
  if(mode==="detail"){
   const matchId=Number(term);
   if(!Number.isSafeInteger(matchId)||matchId<=0)throw new Error("Identificador de partido no válido.");
   fixtureQuery=fixtureQuery.eq("id",matchId);
  }else{
   fixtureQuery=fixtureQuery.gte("fecha_utc",queryStart).lt("fecha_utc",queryEnd).in("estado",["SCHEDULED","POSTPONED"]);
  }
  const {data:page,error}=await fixtureQuery.order("fecha_utc",{ascending:true}).range(offset,offset+PAGE_SIZE-1);
  if(error){me=error;break;}
  const rows=page??[];ms.push(...rows);
  if(rows.length<PAGE_SIZE)break;
  offset+=PAGE_SIZE;
 }
 if(me)throw new Error("Cancha partidos: "+me.message);
if(!ms.length){await telegram("sendMessage",{chat_id:chatId,text:mode==="daily"?"📅 <b>RESUMEN DIARIO CANCHA · MAÑANA</b>\nMañana no hay partidos pendientes registrados en el calendario de Cancha.":"No hay partidos pendientes registrados en Cancha para mañana.\nPuede deberse a un parón o a que el calendario todavía no se ha actualizado.\nNo se generarán predicciones sin encuentros verificados." ,parse_mode:"HTML"});return;}

 const ids=[...new Set(ms.flatMap((m:any)=>[String(m.equipo_local_id),String(m.equipo_visitante_id)]))];
 const {data:als,error:ae}=await supabase.from("equipo_alias").select("equipo_id,hist_league,hist_team").in("equipo_id",ids);if(ae)throw new Error("Cancha equivalencias: "+ae.message);
 const HIST_LEAGUE_BY_COMP:Record<string,string>={"140":"SP1","39":"E0","78":"D1","135":"I1","61":"F1","2":"CL","5":"UNL","848":"UECL"};
 const amap=new Map<string,any>((als??[]).map((a:any)=>[String(a.equipo_id)+":"+String(a.hist_league),a]));
 const getAlias=(teamId:unknown,competitionId:unknown)=>{const code=HIST_LEAGUE_BY_COMP[String(competitionId??"")];return code?amap.get(String(teamId)+":"+code):undefined;};
 const codes=[...new Set(ms.map((m:any)=>HIST_LEAGUE_BY_COMP[String(m.competid_id??"")]).filter(Boolean))];
  const hist=new Map<string,HistoricalMatch[]>();
  const validScore=(x:any)=>x.home_goals!=null&&x.away_goals!=null&&Number.isFinite(Number(x.home_goals))&&Number.isFinite(Number(x.away_goals))&&Number.isInteger(Number(x.home_goals))&&Number.isInteger(Number(x.away_goals))&&Number(x.home_goals)>=0&&Number(x.away_goals)>=0;
  if(codes.length){
   const latestFixtureDate=ms.reduce((latest:string,m:any)=>String(m.fecha_utc).slice(0,10)>latest?String(m.fecha_utc).slice(0,10):latest,"");
   const {data:historyRows,error:historyError}=await supabase.from("historical_matches")
    .select("league_code,season,match_date,home_team,away_team,home_goals,away_goals,home_shots,away_shots,home_shots_on_target,away_shots_on_target,home_corners,away_corners,home_yellow,away_yellow,home_red,away_red")
    .eq("season","2026/27")
    .in("league_code",codes)
    .lt("match_date",latestFixtureDate)
    .order("match_date",{ascending:false})
    .limit(1500);
   if(historyError)throw new Error("Cancha histórico 2026/27: "+historyError.message);
   for(const row of (historyRows??[]) as HistoricalMatch[]){
    if(!hist.has(row.league_code))hist.set(row.league_code,[]);
    hist.get(row.league_code)!.push(row);
   }
  }
  const out:any[]=[];
  for(const m of ms){
   const ah=getAlias(m.equipo_local_id,m.competid_id),aa=getAlias(m.equipo_visitante_id,m.competid_id);
   if(!ah||!aa||ah.hist_league!==aa.hist_league)continue;
   const rows=hist.get(ah.hist_league)??[],cut=String(m.fecha_utc).slice(0,10);
   const model=predictCancha2026(rows,ah.hist_league,ah.hist_team,aa.hist_team,cut);
   if(model.homeGoalsExpected==null||model.awayGoalsExpected==null||model.over15.probability==null)continue;
   const team=(name:string,venue:string)=>{
    const all=rows.filter((x:any)=>validScore(x)&&x.match_date<cut&&(x.home_team===name||x.away_team===name)).slice(0,12);
    const at=all.filter((x:any)=>venue==="home"?x.home_team===name:x.away_team===name).slice(0,8);
    const val=(r:any,k:string)=>{
     const h=r.home_team===name;
     if(k==="gf")return h?r.home_goals:r.away_goals;
     if(k==="ga")return h?r.away_goals:r.home_goals;
     if(k==="shots")return h?r.home_shots:r.away_shots;
     if(k==="corner")return h?r.home_corners:r.away_corners;
     if(k==="sot")return h?r.home_shots_on_target:r.away_shots_on_target;
     if(k==="card"){
      const y=h?r.home_yellow:r.away_yellow,z=h?r.home_red:r.away_red;
      return y==null||z==null?null:Number(y)+Number(z);
     }
     return null;
    };
    const metric=(k:string)=>{
     const allValues=all.map(r=>val(r,k)).filter((v:any)=>v!=null&&Number.isFinite(Number(v)));
     const venueValues=at.map(r=>val(r,k)).filter((v:any)=>v!=null&&Number.isFinite(Number(v)));
     const x=mean(allValues),y=mean(venueValues);
     return y!=null&&venueValues.length>=3&&x!=null?.7*y+.3*x:y??x;
    };
    const metricN=(k:string)=>all.filter(r=>val(r,k)!=null&&Number.isFinite(Number(val(r,k)))).length;
    return {n:all.length,gf:metric("gf"),ga:metric("ga"),shots:metric("shots"),corner:metric("corner"),sot:metric("sot"),card:metric("card"),shotsN:metricN("shots"),cornerN:metricN("corner"),sotN:metricN("sot"),cardN:metricN("card")};
   };
   const h=team(ah.hist_team,"home"),a=team(aa.hist_team,"away");
   if(h.n<5||a.n<5||h.gf==null||h.ga==null||a.gf==null||a.ga==null)continue;
   const lh=model.homeGoalsExpected,la=model.awayGoalsExpected;
   const ph=pois(lh),pa=pois(la);
   let best={p:-1,h:0,a:0};
   for(let i=0;i<ph.length;i++)for(let j=0;j<pa.length;j++){
    const q=ph[i]*pa[j];
    if(q>best.p)best={p:q,h:i,a:j};
   }
   const o15=model.over15.probability*100;
   const o25=(model.over25.probability??0)*100;
   const bt=(model.btts.probability??0)*100;
   const w=(model.homeWin.probability??0)*100;
   const d=(model.draw.probability??0)*100;
   const l=(model.awayWin.probability??0)*100;
   const candidates=[
    {market:"1X2 · Victoria local",prob:w},
    {market:"1X2 · Empate",prob:d},
    {market:"1X2 · Victoria visitante",prob:l},
    {market:"Más de 1,5 goles",prob:o15},
    {market:"Más de 2,5 goles",prob:o25},
    {market:"Ambos equipos marcan",prob:bt}
   ];
   const pick=candidates.reduce((best,x)=>x.prob>best.prob?x:best,candidates[0]);
   const extraMarkets:any[]=[];
   const addCountMarket=(label:string,market:any,line:number)=>{
    if(market.probability==null)return;
    extraMarkets.push({name:label,prob:market.probability*100,expected:market.expected,line,homeN:market.homeSample,awayN:market.awaySample});
   };
   const shotsTotal=h.shots!=null&&a.shots!=null?h.shots+a.shots:null;
   const sotTotal=h.sot!=null&&a.sot!=null?h.sot+a.sot:null;
   const cornersTotal=h.corner!=null&&a.corner!=null?h.corner+a.corner:null;
   const cardsTotal=h.card!=null&&a.card!=null?h.card+a.card:null;
   addCountMarket("Más de 20,5 remates totales",model.over205Shots,20.5);
   addCountMarket("Más de 7,5 remates a puerta",model.over75Sot,7.5);
   addCountMarket("Más de 8,5 córners",model.over85Corners,8.5);
   addCountMarket("Más de 3,5 tarjetas",model.over35Cards,3.5);
   out.push({m,h,a,lh,la,score:(o25*.4+bt*.35+o15*.25),pick,o15,o25,bt,w,d,l,best,extraMarkets,shotsTotal,sotTotal,cornersTotal,cardsTotal});
  }
 const fmt=(v:number|null|undefined)=>v==null?"—":Number(v).toFixed(1);

 let chosen=out.sort((x,y)=>y.score-x.score);

 if(mode==="top3"){
  chosen=out.sort((x,y)=>y.pick.prob-x.pick.prob).slice(0,3);
 }

 // Resumen diario: filtrar por los equipos seleccionados.
 const favoriteTeams = new Set(["real madrid","barcelona","atletico madrid","real betis","arsenal","manchester city","manchester united","liverpool","chelsea","aston villa","bayern munich","juventus","inter","milan","como","paris saint germain"].map(teamKey));
 const isFavoriteFixture = (m:any) => {
  const competition = normalizeName(m.competicion?.nombre ?? "");
  const isLaLigaOrPremier = competition === "laliga" || competition === "premierleague";
  return isLaLigaOrPremier || favoriteTeams.has(teamKey(m.equipo_local?.nombre??"")) || favoriteTeams.has(teamKey(m.equipo_visitante?.nombre??""));
 };
 if(mode==="daily"){
  const scope=ms.filter(isFavoriteFixture);
  if(!scope.length){const label=new Intl.DateTimeFormat("es-ES",{timeZone:TZ,weekday:"long",day:"2-digit",month:"long"}).format(new Date(window.start));await telegram("sendMessage",{chat_id:chatId,text:"📅 <b>RESUMEN DIARIO CANCHA · "+esc(label.toLocaleUpperCase("es-ES"))+"</b>\nMañana no hay partidos de los equipos top de LaLiga y Premier League ni de tus equipos seleccionados de las demás ligas.\n\nNo se incluyen encuentros de otros días.",parse_mode:"HTML"});return;}
  const predictions=new Map(out.map((x:any)=>[String(x.m.id),x]));
  const entries=scope.map((m:any)=>{
   const x:any=predictions.get(String(m.id));
   const home=esc(m.equipo_local?.nombre??"Local"),away=esc(m.equipo_visitante?.nombre??"Visitante");
   const countLines=x?["📈 Medias estimadas (local / visitante):","🎯 Remates: "+fmt(x.h.shots)+" / "+fmt(x.a.shots)+" · A puerta: "+fmt(x.h.sot)+" / "+fmt(x.a.sot),"🚩 Córners: "+fmt(x.h.corner)+" / "+fmt(x.a.corner),"🟨 Tarjetas: "+fmt(x.h.card)+" / "+fmt(x.a.card),"📐 Totales estimados: remates "+fmt(x.shotsTotal)+" · a puerta "+fmt(x.sotTotal)+" · córners "+fmt(x.cornersTotal)+" · tarjetas "+fmt(x.cardsTotal)]:[];
   const content=x ? "⚽ <b>"+home+" — "+away+"</b>\n🎯 "+x.pick.market+": <b>"+x.pick.prob.toFixed(1)+"%</b> · Marcador: <b>"+x.best.h+" — "+x.best.a+"</b>\n🥅 Goles esperados: "+x.lh.toFixed(2)+" — "+x.la.toFixed(2)+"\n"+countLines.join("\n") : "⚽ <b>"+home+" — "+away+"</b>\n<i>Histórico insuficiente: sin pronóstico.</i>";
   return {competition:m.competicion?.nombre??"Competición",kickoff:m.fecha_utc,content};
  });
  for(const message of formatCanchaMessages(entries)) await telegram("sendMessage",{chat_id:chatId,text:message.replace("CANCHA · PRÓXIMOS PARTIDOS","RESUMEN DIARIO CANCHA · MAÑANA"),parse_mode:"HTML"});
  return;
 }
 if(mode==="bettingtop"){
  const picks:any[]=[];
  for(const x of out){
   if(!isFavoriteFixture(x.m))continue;
   const markets=[{name:"Victoria local",prob:x.w},{name:"Empate",prob:x.d},{name:"Victoria visitante",prob:x.l},{name:"Más de 1,5 goles",prob:x.o15},{name:"Más de 2,5 goles",prob:x.o25},{name:"Ambos marcan",prob:x.bt},...x.extraMarkets].filter((v:any)=>Number.isFinite(v.prob)&&v.prob>=60).sort((a:any,b:any)=>b.prob-a.prob);
   if(markets.length)picks.push({x,market:markets[0]});
  }
  picks.sort((a,b)=>b.market.prob-a.market.prob);
  const unique=picks.filter((item,index,all)=>all.findIndex(v=>v.x.m.id===item.x.m.id)===index).slice(0,5);
  if(!unique.length){await telegram("sendMessage",{chat_id:chatId,text:"🎯 No hay selecciones CANCHA que alcancen el umbral orientativo del 60% entre tus equipos para mañana. No se fuerzan apuestas."});return;}
  const body=unique.map((item,i)=>{const x=item.x,m=x.m;return ["<b>"+(i+1)+". "+esc(m.equipo_local?.nombre??"Local")+" — "+esc(m.equipo_visitante?.nombre??"Visitante")+"</b>","🏆 "+esc(m.competicion?.nombre??"Competición")+" · "+esc(fmtTime(new Date(m.fecha_utc))),"🎯 <b>"+esc(item.market.name)+" · "+item.market.prob.toFixed(1)+"%</b>","📊 Muestra: "+x.h.n+" / "+x.a.n+" partidos · Marcador estimado "+x.best.h+"-"+x.best.a, ...(item.market.expected!=null?["📐 Media estimada: "+item.market.expected.toFixed(1)+" · muestra válida: "+item.market.homeN+"/"+item.market.awayN]:[])].join("\n");}).join("\n\n━━━━━━━━━━━━━━\n\n");
  await telegram("sendMessage",{chat_id:chatId,parse_mode:"HTML",text:"🎯 <b>APUESTAS TOP CANCHA · MAÑANA</b>\nProbabilidades del modelo, sin cuotas ni cálculo de valor esperado.\n\n"+body+"\n\n<i>Estimaciones estadísticas, no garantías ni recomendaciones personalizadas. Comprueba las cuotas y apuesta responsablemente.</i>"});
  return;
 }
 // CANCHA general y búsqueda: incluir todos los partidos,
 // tengan o no histórico suficiente.
 if(mode==="menu" || mode==="search" || mode==="detail"){
  const q=normalizeName(term);

  const scope=mode==="detail"
   ? ms.filter((m:any)=>String(m.id)===String(term))
   : mode==="search"
    ? ms.filter((m:any)=>
       normalizeName(m.equipo_local?.nombre??"").includes(q) ||
       normalizeName(m.equipo_visitante?.nombre??"").includes(q)
      )
    : ms;

  if(!scope.length){
   await telegram("sendMessage",{
    chat_id:chatId,
    text:mode==="detail"?"No se encuentra el partido solicitado en el calendario."
     :mode==="search"?"No se encontraron partidos para ese equipo."
     :"No hay partidos disponibles."
   });
   return;
  }

  const predictions=new Map(
   out.map((x:any)=>[String(x.m.id),x])
  );
  const oddsByMatch=mode==="detail"?await fetchCanchaOdds(scope):new Map<string,any>();

  const entries=scope.map((m:any)=>{
   const prediction:any=predictions.get(String(m.id));
   const home=esc(m.equipo_local?.nombre??"Local");
   const away=esc(m.equipo_visitante?.nombre??"Visitante");

   if(!prediction){
    return {
     competition:m.competicion?.nombre??"Competición",
     kickoff:m.fecha_utc,
     content:
      "⚽ <b>"+home+" — "+away+"</b>\n"+
      "<i>Sin muestra histórica suficiente: sin probabilidades.</i>"
    };
   }

   const x=prediction;

   const fullContent=[
    "⚽ <b>"+home+" — "+away+"</b>",
    "🎯 Marcador más probable: <b>"+x.best.h+" — "+x.best.a+"</b>",
    "🥅 Goles esperados: "+x.lh.toFixed(2)+" — "+x.la.toFixed(2),
     ...standingLine(standingsMap, m),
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
    "Remates totales (local / visitante): "+fmt(x.h.shots)+" / "+fmt(x.a.shots),
   "Remates a puerta (local / visitante): "+fmt(x.h.sot)+" / "+fmt(x.a.sot),
    "Córners (local / visitante): "+fmt(x.h.corner)+" / "+fmt(x.a.corner),
    "Tarjetas (local / visitante): "+fmt(x.h.card)+" / "+fmt(x.a.card),
    "📚 Muestra: "+x.h.n+" partidos recientes del equipo local · "+x.a.n+" partidos recientes del equipo visitante",
    "⭐ <b>Pronóstico más probable:</b> "+esc(x.pick.market)+" · <b>"+x.pick.prob.toFixed(1)+"%</b>",
    "",
    "🧠 <b>LECTURA DEL MODELO</b>",
    ...(x.h.gf>x.a.gf?["El equipo local presenta mayor promedio goleador reciente."]:x.a.gf>x.h.gf?["El equipo visitante presenta mayor promedio goleador reciente."]:["Promedios goleadores recientes similares."]),
    ...(x.h.ga>x.a.ga?["El local ha concedido más goles por partido en la muestra."]:x.a.ga>x.h.ga?["El visitante ha concedido más goles por partido en la muestra."]:[]),
    ...(x.o15>=75?["El modelo estima una probabilidad alta de superar 1,5 goles."]:[]),
    ...(() => { const playerRowsBeforeMatch=pStats30d.filter((row:any)=>new Date(row.match_date).getTime()<new Date(m.fecha_utc).getTime()); const t = buildTipsFromPlayerRows(playerRowsBeforeMatch, [String(getAlias(m?.equipo_local_id,m?.competid_id)?.hist_team ?? ""), String(m?.equipo_local?.nombre ?? "")], [String(getAlias(m?.equipo_visitante_id,m?.competid_id)?.hist_team ?? ""), String(m?.equipo_visitante?.nombre ?? "")], String(m?.equipo_local?.nombre ?? "Local"), String(m?.equipo_visitante?.nombre ?? "Visitante")); return t.length ? ["", "💡 <b>TIPS JUGADORES DEL PARTIDO</b>", ...t] : []; })(),
    "",
    ...canchaOddsLines(oddsByMatch.get(String(m.id)),x.pick.market)
   ].join("\n");
   const compactContent=[
    "⚽ <b>"+home+" — "+away+"</b>",
    "🎯 Marcador probable: <b>"+x.best.h+" — "+x.best.a+"</b> · Goles esperados: "+x.lh.toFixed(2)+" — "+x.la.toFixed(2),
    "⭐ "+esc(x.pick.market)+": <b>"+x.pick.prob.toFixed(1)+"%</b>",
    "📊 1X2: "+x.w.toFixed(1)+"% / "+x.d.toFixed(1)+"% / "+x.l.toFixed(1)+"%",
    "📚 Histórico: "+x.h.n+" / "+x.a.n+" partidos",
    "Pulsa «📊 Ficha completa» para ver mercados, medias y tips de jugadores."
   ].join("\n");

   return {
    competition:m.competicion?.nombre??"Competición",
    kickoff:m.fecha_utc,
    content:mode==="detail"?fullContent:compactContent
   };
  });

  const messages=formatCanchaMessages(entries);

  for(const message of messages){
   await telegram("sendMessage",{
    chat_id:chatId,
    text:message,
    parse_mode:"HTML"
   });
  }
  if(mode!=="detail"){
   const buttons=scope.slice(0,40).map((m:any)=>{
    const home=String(m.equipo_local?.nombre??"Local");
    const away=String(m.equipo_visitante?.nombre??"Visitante");
    return [{text:("📊 "+home+" — "+away+" · Ficha completa").slice(0,64),callback_data:"cfx:"+m.id}];
   });
   if(buttons.length)await telegram("sendMessage",{
    chat_id:chatId,
    text:"📊 <b>ABRIR FICHA COMPLETA DEL PARTIDO</b>",
    parse_mode:"HTML",
    reply_markup:{inline_keyboard:buttons}
   });
  }

  return;
 }

 if(!chosen.length){
  await telegram("sendMessage",{
   chat_id:chatId,
   text:"No hay encuentros con histórico individual suficiente para TOP 3."
  });
  return;
 }
 let msg=chosen.map((x,i)=>{
  const m=x.m,home=esc(m.equipo_local?.nombre??"Local"),away=esc(m.equipo_visitante?.nombre??"Visitante");
  return [
   (mode==="top3"?"🏅 <b>TOP "+(i+1)+"</b> · ":"")+"🏆 <b>"+esc(m.competicion?.nombre??"Cancha")+"</b> · "+esc(fmtTime(new Date(m.fecha_utc))),
   "⚽ <b>"+home+" — "+away+"</b>",
   "🎯 Marcador más probable: <b>"+x.best.h+" — "+x.best.a+"</b>",
   "🥅 Goles esperados: "+x.lh.toFixed(2)+" — "+x.la.toFixed(2),
     ...standingLine(standingsMap, m),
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
   "📚 Muestra: "+x.h.n+" partidos recientes del equipo local · "+x.a.n+" partidos recientes del equipo visitante",
   "⭐ <b>Pronóstico más probable:</b> "+esc(x.pick.market)+" · <b>"+x.pick.prob.toFixed(1)+"%</b>",
...(() => { const t = buildTipsFromPlayerRows(pStats30d, [String(getAlias(m?.equipo_local_id,m?.competid_id)?.hist_team ?? ""), String(m?.equipo_local?.nombre ?? "")], [String(getAlias(m?.equipo_visitante_id,m?.competid_id)?.hist_team ?? ""), String(m?.equipo_visitante?.nombre ?? "")], String(m?.equipo_local?.nombre ?? "Local"), String(m?.equipo_visitante?.nombre ?? "Visitante")); return t.length ? ["", "💡 <b>TIPS JUGADORES DEL PARTIDO</b>", ...t] : []; })()
  ].join("\n");
 }).join("\n\n━━━━━━━━━━━━━━\n\n");
 const heading=`🏆 <b>TOP 3 CANCHA · ${CANCHA_LOOKAHEAD_DAYS} DÍAS</b>`;
 const footer="\n\n<i>Datos históricos y estimaciones orientativas; no son garantías ni recomendaciones de apuesta.</i>";
 const blocks:string[]=[];

 const separator="\n\n━━━━━━━━━━━━━━\n\n";
 const entries=msg.split(separator);
 for(let i=0;i<entries.length;i+=3){
  blocks.push(entries.slice(i,i+3).join(separator));
 }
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


async function buildHotPlayersSection(teamFilters: string[], maxPerTeam = 3, maxTotal = 12): Promise<string[]> {
  const since30d = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: pStats, error } = await supabase
    .from("player_match_stats")
    .select("*")
    .gte("match_date", since30d)
    .order("match_date", { ascending: false })
    .limit(2000);

  if (error || !pStats?.length) return [];

  const normFilters = teamFilters.map((t) => normalizeName(t)).filter(Boolean);
  const byPlayer = new Map<string, { name: string; team: string; rows: any[] }>();

  for (const pr of pStats) {
    const rawTeam = String(pr.team_name ?? pr.equipo_nombre ?? "");
    const pn = normalizeName(rawTeam);
    if (!pn) continue;

    const matchedLabel = rawTeam.trim() || "Equipo";
    if (normFilters.length > 0) {
      const hit = normFilters.some((tf) => pn === tf || pn.includes(tf) || tf.includes(pn));
      if (!hit) continue;
    }

    const nm = String(pr.player_name ?? pr.jugador_nombre ?? "").trim();
    if (!nm) continue;
    const key = `${pn}::${nm.toLowerCase()}`;
    if (!byPlayer.has(key)) {
      byPlayer.set(key, { name: nm, team: matchedLabel, rows: [] });
    }
    byPlayer.get(key)!.rows.push(pr);
  }

  const perTeamCount = new Map<string, number>();
  const ranked = [...byPlayer.values()]
    .map((p) => {
      const rs = p.rows.slice(0, 5);
      const goalsArr = rs.map((r: any) =>
        Number(r.goals ?? r.goles ?? r.raw_payload?.statistics?.[0]?.goals?.total ?? 0)
      );
      const goals = goalsArr.reduce((a: number, b: number) => a + b, 0);
      let gStreak = 0;
      for (const g of goalsArr) {
        if (g > 0) gStreak++;
        else break;
      }
      const shots = rs.reduce(
        (a: number, r: any) => a + Number(r.shots_total ?? r.remates_total ?? r.raw_payload?.statistics?.[0]?.shots?.total ?? 0),
        0
      );
      const sot = rs.reduce(
        (a: number, r: any) => a + Number(r.shots_on_target ?? r.remates_puerta ?? r.raw_payload?.statistics?.[0]?.shots?.on ?? 0),
        0
      );
      const fouls = rs.reduce(
        (a: number, r: any) => a + Number(r.fouls_committed ?? r.faltas ?? r.raw_payload?.statistics?.[0]?.fouls?.committed ?? 0),
        0
      );
      const cards = rs.reduce(
        (a: number, r: any) =>
          a +
          Number(r.yellow_cards ?? r.raw_payload?.statistics?.[0]?.cards?.yellow ?? 0) +
          Number(r.red_cards ?? r.raw_payload?.statistics?.[0]?.cards?.red ?? 0),
        0
      );
      const n = Math.max(1, rs.length);
      const avgSh = (shots / n).toFixed(1);
      const avgSot = (sot / n).toFixed(1);
      const avgFl = (fouls / n).toFixed(1);
      const qualify = goals >= 1 || shots / n >= 1.8 || fouls / n >= 1.5 || cards >= 1;
      const score = goals * 100 + (shots / n) * 10 + (sot / n) * 8 + (fouls / n) * 2;
      return { p, goals, gStreak, shots, sot, fouls, cards, n, avgSh, avgSot, avgFl, qualify, score };
    })
    .filter((item) => item.qualify)
    .sort((a, b) => b.score - a.score);

  const lines: string[] = [];
  for (const item of ranked) {
    if (lines.length >= maxTotal) break;
    const tKey = normalizeName(item.p.team);
    const curTeam = perTeamCount.get(tKey) ?? 0;
    if (curTeam >= maxPerTeam) continue;

    const tags: string[] = [];
    if (item.goals >= 1) tags.push(`${item.goals}G${item.gStreak >= 2 ? ` 🔥${item.gStreak}` : ""}`);
    if (item.shots > 0 || item.sot > 0) tags.push(`${item.shots} rem (${item.sot} a pta) · ${item.avgSh}/p (${item.avgSot}/p)`);
    if (item.fouls / item.n >= 1.5 || item.cards >= 1) {
      tags.push(`${item.fouls} flt (${item.avgFl}/p)${item.cards > 0 ? ` · ${item.cards}T` : ""}`);
    }
    if (!tags.length) continue;

    lines.push(`• <b>${esc(item.p.name)}</b> (${esc(item.p.team)} · ${item.n}P): ${tags.join(" · ")}`);
    perTeamCount.set(tKey, curTeam + 1);
  }

  return lines;
}

async function sendSportmonksPropsCommand(
  chatId: number | string,
  filterTerm = "",
  orderCol: "avg_sot_l5" | "avg_shots_l5" | "avg_fouls_committed_l5" | "avg_yellow_cards_l5" = "avg_sot_l5",
  editMessageId?: number,
): Promise<void> {
  let q = supabasePublic
    .from("v_player_averages")
    .select("*")
    .gte("games_l5", 1)
    .order(orderCol, { ascending: false, nullsFirst: false })
    .limit(12);

  const cleanFilter = filterTerm.replace(/^(?:📊\s*PROPS(?:\s*L5)?|🚩\s*C[ÓO]RNERS(?:\s*L5)?)\s*/i, "").trim(); if (cleanFilter) {
    q = q.ilike("player_name", `%${cleanFilter}%`);
  }

  const { data, error } = await q;
  const inlineKeyboard = [
    [
      { text: "🎯 SOT", callback_data: "sm_p:avg_sot_l5" },
      { text: "👟 Tiros", callback_data: "sm_p:avg_shots_l5" },
      { text: "🟨 Faltas", callback_data: "sm_p:avg_fouls_committed_l5" },
      { text: "🃏 Tarj.", callback_data: "sm_p:avg_yellow_cards_l5" },
    ],
    [
      { text: "🚩 Ver Córners L5", callback_data: "sm_t:avg_corners_l5" },
    ],
  ];

  if (error) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `⚠️ Error leyendo <code>v_player_averages</code>: ${esc(error.message)}`,
      reply_markup: KEYBOARD,
    });
    return;
  }

  if (!data || !data.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "📊 Sin datos de jugadores en Sportmonks para ese filtro.",
      reply_markup: KEYBOARD,
    });
    return;
  }

  const metricLabel: Record<string, string> = {
    avg_sot_l5: "SOT",
    avg_shots_l5: "TIROS",
    avg_fouls_committed_l5: "FALTAS",
    avg_yellow_cards_l5: "AMARILLAS",
  };

  const lines = [
    filterTerm.trim()
      ? `📊 <b>SPORTMONKS PROPS (L5) · ${esc(filterTerm.trim())}</b>`
      : `📊 <b>TOP PROPS SPORTMONKS (L5 · ${metricLabel[orderCol] ?? "SOT"} · MÍN. 45')</b>`,
    "<i>SOT · Tiros · Faltas · Tarjetas (+0.5 aciertos L5)</i>\n",
  ];

  for (const p of data) {
    const g5 = Number(p.games_l5) || 1;
    lines.push(
      `• <b>${esc(p.player_name)}</b> (${p.avg_minutes_l5}' · ${p.games_l5}P): ` +
      `🎯 <b>${p.avg_sot_l5}</b> SOT (${p.hit_1plus_sot_l5}/${g5}) · ` +
      `👟 ${p.avg_shots_l5} T · ` +
      `🟨 <b>${p.avg_fouls_committed_l5}</b> flt (${p.hit_1plus_foul_l5}/${g5}) · ` +
      `🃏 ${p.total_cards_l5 ?? 0} (${p.hit_1plus_card_l5 ?? 0}/${g5})`,
    );
  }

  const text = lines.join("\n");
  if (editMessageId) {
    const edited = await telegram("editMessageText", {
      chat_id: chatId,
      message_id: editMessageId,
      parse_mode: "HTML",
      text,
      reply_markup: { inline_keyboard: inlineKeyboard },
    });
    if (edited?.ok) return;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text,
    reply_markup: { inline_keyboard: inlineKeyboard },
  });
}

async function sendSportmonksTeamsCommand(
  chatId: number | string,
  filterTerm = "",
  orderCol: "avg_corners_l5" | "avg_shots_l5" | "avg_fouls_l5" = "avg_corners_l5",
  editMessageId?: number,
): Promise<void> {
  let q = supabasePublic
    .from("v_team_averages")
    .select("*")
    .order(orderCol, { ascending: false, nullsFirst: false })
    .limit(12);

  const cleanFilter = filterTerm.replace(/^(?:📊\s*PROPS(?:\s*L5)?|🚩\s*C[ÓO]RNERS(?:\s*L5)?)\s*/i, "").trim(); if (cleanFilter) {
    q = q.ilike("team_name", `%${cleanFilter}%`);
  }

  const { data, error } = await q;
  const inlineKeyboard = [
    [
      { text: "🚩 Córners", callback_data: "sm_t:avg_corners_l5" },
      { text: "👟 Tiros", callback_data: "sm_t:avg_shots_l5" },
      { text: "🟨 Faltas", callback_data: "sm_t:avg_fouls_l5" },
    ],
    [
      { text: "📊 Ver Props L5", callback_data: "sm_p:avg_sot_l5" },
    ],
  ];

  if (error) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `⚠️ Error leyendo <code>v_team_averages</code>: ${esc(error.message)}`,
      reply_markup: KEYBOARD,
    });
    return;
  }

  if (!data || !data.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "🚩 Sin datos de equipos en Sportmonks para ese filtro.",
      reply_markup: KEYBOARD,
    });
    return;
  }

  const metricLabel: Record<string, string> = {
    avg_corners_l5: "CÓRNERS",
    avg_shots_l5: "TIROS",
    avg_fouls_l5: "FALTAS",
  };

  const lines = [
    filterTerm.trim()
      ? `🚩 <b>CÓRNERS Y TIROS SPORTMONKS (L5) · ${esc(filterTerm.trim())}</b>`
      : `🚩 <b>TOP EQUIPOS SPORTMONKS (L5 · ${metricLabel[orderCol] ?? "CÓRNERS"})</b>`,
    "<i>Córners · Tiros (A puerta) · Faltas · Posesión</i>\n",
  ];

  for (const t of data) {
    const pos = t.avg_possession_l5 != null ? `${t.avg_possession_l5}%` : "-";
    lines.push(
      `• <b>${esc(t.team_name)}</b> (${t.games_l5}P): ` +
      `🚩 <b>${t.avg_corners_l5}</b> córners (L10: ${t.avg_corners_l10}) · ` +
      `👟 ${t.avg_shots_l5} T (${t.avg_sot_l5} SOT) · ` +
      `🟨 ${t.avg_fouls_l5} flt · ${pos}`,
    );
  }

  const text = lines.join("\n");
  if (editMessageId) {
    const edited = await telegram("editMessageText", {
      chat_id: chatId,
      message_id: editMessageId,
      parse_mode: "HTML",
      text,
      reply_markup: { inline_keyboard: inlineKeyboard },
    });
    if (edited?.ok) return;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text,
    reply_markup: { inline_keyboard: inlineKeyboard },
  });
}
async function sendHotPlayersCommand(chatId: number | string, filterTerm = ""): Promise<void> {
  const filters = filterTerm ? [filterTerm] : [];
  const lines = await buildHotPlayersSection(filters, filterTerm ? 6 : 2, filterTerm ? 15 : 16);
  if (!lines.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: filterTerm
        ? `No hay jugadores en racha (últ. 30d) para "${esc(filterTerm)}".`
        : "No hay jugadores en racha (últ. 30d) registrados ahora mismo.",
      parse_mode: "HTML",
      reply_markup: KEYBOARD,
    });
    return;
  }
  const title = filterTerm
    ? `🔥 <b>JUGADORES EN RACHA (ÚLT. 30D) · ${esc(filterTerm)}</b>`
    : "🔥 <b>JUGADORES EN RACHA (ÚLT. 30D)</b>";
  await telegram("sendMessage", {
    chat_id: chatId,
    text: `${title}\n\n${lines.join("\n")}`,
    parse_mode: "HTML",
    reply_markup: KEYBOARD,
  });
}

async function fetchRecentPlayerStats30d(): Promise<any[]> {
  const since30d = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data, error } = await supabase
    .from("player_match_stats")
    .select("*")
    .gte("match_date", since30d)
    .order("match_date", { ascending: false })
    .limit(2000);
  if (error || !data?.length) return [];
  return data;
}

function buildTipsFromPlayerRows(
  pStats: any[],
  homeCandidates: string[],
  awayCandidates: string[],
  homeLabel: string,
  awayLabel: string
): string[] {
  if (!pStats?.length) return [];

  const cleanToken = (s: string) =>
    normalizeName(s)
      .replace(/\b(fc|cf|sc|sv|tsg|fsv|afc|cfc|ud|cd|rcd|rc|sd|ca|ac|as|ss|us|vfb|vfl|rb|bayer|1899|04|05|1)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const buildTarget = (cands: string[], label: string) => {
    const norms = [...new Set(cands.flatMap((c) => [normalizeName(c), cleanToken(c)]).filter((x) => x.length >= 3))];
    return { norms, label };
  };

  const targets = [
    buildTarget(homeCandidates, homeLabel),
    buildTarget(awayCandidates, awayLabel),
  ].filter((t) => t.norms.length > 0);

  if (!targets.length) return [];

  const byPlayer = new Map<string, { name: string; team: string; rows: any[] }>();
  for (const pr of pStats) {
    const rawT = String(pr.team_name ?? pr.equipo_nombre ?? "").trim();
    const pn1 = normalizeName(rawT);
    const pn2 = cleanToken(rawT);
    if (!pn1 && !pn2) continue;

    const matched = targets.find((t) =>
      t.norms.some((tn) =>
        (pn1 && (pn1 === tn || pn1.includes(tn) || tn.includes(pn1))) ||
        (pn2 && (pn2 === tn || pn2.includes(tn) || tn.includes(pn2)))
      )
    );
    if (!matched) continue;

    const nm = String(pr.player_name ?? pr.jugador_nombre ?? "").trim();
    if (!nm) continue;
    const key = `${matched.label}::${nm.toLowerCase()}`;
    if (!byPlayer.has(key)) byPlayer.set(key, { name: nm, team: matched.label, rows: [] });
    byPlayer.get(key)!.rows.push(pr);
  }

  const perTeam = new Map<string, number>();
  const ranked = [...byPlayer.values()]
    .map((p) => {
      const rs = p.rows.slice(0, 5);
      const n = Math.max(1, rs.length);
      const goalsArr = rs.map((r: any) => Number(r.goals ?? r.goles ?? r.raw_payload?.statistics?.[0]?.goals?.total ?? 0));
      const goals = goalsArr.reduce((a: number, b: number) => a + b, 0);
      let gStreak = 0;
      for (const g of goalsArr) { if (g > 0) gStreak++; else break; }

      const shots = rs.reduce((a: number, r: any) => a + Number(r.shots_total ?? r.remates_total ?? r.raw_payload?.statistics?.[0]?.shots?.total ?? 0), 0);
      const sot = rs.reduce((a: number, r: any) => a + Number(r.shots_on_target ?? r.remates_puerta ?? r.raw_payload?.statistics?.[0]?.shots?.on ?? 0), 0);
      const fouls = rs.reduce((a: number, r: any) => a + Number(r.fouls_committed ?? r.faltas ?? r.raw_payload?.statistics?.[0]?.fouls?.committed ?? 0), 0);
      const cards = rs.reduce((a: number, r: any) =>
        a + Number(r.yellow_cards ?? r.raw_payload?.statistics?.[0]?.cards?.yellow ?? 0) + Number(r.red_cards ?? r.raw_payload?.statistics?.[0]?.cards?.red ?? 0), 0);

      const avgSh = shots / n;
      const avgSot = sot / n;
      const avgFl = fouls / n;
      const qualify = goals >= 1 || avgSot >= 0.8 || avgSh >= 1.8 || avgFl >= 1.5 || cards >= 1;
      const score = goals * 100 + avgSot * 15 + avgSh * 10 + avgFl * 3 + cards * 8;
      return { p, goals, gStreak, shots, sot, fouls, cards, n, avgSh, avgSot, avgFl, qualify, score };
    })
    .filter((x) => x.qualify)
    .sort((a, b) => b.score - a.score);

  const out: string[] = [];
  for (const item of ranked) {
    if (out.length >= 4) break;
    const cnt = perTeam.get(item.p.team) ?? 0;
    if (cnt >= 2) continue;

    let tipText = "";
    if (item.goals >= 1) {
      tipText = `⚽ <b>${esc(item.p.name)}</b> (${esc(item.p.team)} · ${item.n}P): Gol en racha (${item.goals}G${item.gStreak >= 2 ? ` 🔥${item.gStreak}` : ""} · ${item.avgSh.toFixed(1)} rem/p)`;
    } else if (item.avgSot >= 0.8) {
      tipText = `🎯 <b>${esc(item.p.name)}</b> (${esc(item.p.team)} · ${item.n}P): +0,5 remates a puerta (${item.sot} a pta · ${item.avgSot.toFixed(1)}/p)`;
    } else if (item.avgSh >= 1.8) {
      tipText = `👟 <b>${esc(item.p.name)}</b> (${esc(item.p.team)} · ${item.n}P): +1,5 remates totales (${item.shots} rem · ${item.avgSh.toFixed(1)}/p)`;
    } else {
      tipText = `🟨 <b>${esc(item.p.name)}</b> (${esc(item.p.team)} · ${item.n}P): Faltas / Tarjeta (${item.fouls} flt · ${item.avgFl.toFixed(1)}/p${item.cards > 0 ? ` · ${item.cards}T` : ""})`;
    }
    out.push(tipText);
    perTeam.set(item.p.team, cnt + 1);
  }
  return out;
}

async function handleUpdate(update: any) {
  if (update.callback_query) {
    const cb = update.callback_query;
    const cbChatId = cb.message?.chat?.id;
    const cbMsgId = cb.message?.message_id;
    const cbData = String(cb.data ?? "");
    await telegram("answerCallbackQuery", { callback_query_id: cb.id }).catch(() => {});
    if (cbChatId && cbData.startsWith("sm_p:")) {
      const col = cbData.slice(5) as any;
      await sendSportmonksPropsCommand(cbChatId, "", col, cbMsgId);
      return;
    }
    if (cbChatId && cbData.startsWith("sm_t:")) {
      const col = cbData.slice(5) as any;
      await sendSportmonksTeamsCommand(cbChatId, "", col, cbMsgId);
      return;
    }
    if (cbChatId && cbData.startsWith("cfx:")) {
      const matchId=Number(cbData.slice(4));
      if(Number.isSafeInteger(matchId)&&matchId>0)await cancha(cbChatId,"detail",String(matchId));
      return;
    }
    if (cbChatId && cbData.startsWith("evt:")) {
      const matchId = Number(cbData.slice(4));
      if (Number.isSafeInteger(matchId) && matchId > 0) {
        await sendMatchEvents(cbChatId, matchId);
      }
      return;
    }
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
        keyboard: [["🏟️ RESULTADOS HOY", "📊 CLASIFICACIÓN"],
      ["⚡ VALUE BETS", "🔥 JUGADORES"],
      ["📊 HISTORIAL"], ["↩️ Menú"]],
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
        keyboard: [["🏟️ RESULTADOS HOY", "📊 CLASIFICACIÓN"],
      ["⚡ VALUE BETS", "🔥 JUGADORES"],
      ["📊 HISTORIAL"], ["↩️ Menú"]],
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
  if (text === "⭐ MI REAL MADRID") { await cancha(chatId, "search", "Real Madrid"); return; }
  if (text === "/top3" || text === "🏆 TOP 3 CANCHA" || text === "🏆 Top 3 Cancha") { await cancha(chatId, "top3"); return; }
  if (text === "📅 RESUMEN DIARIO CANCHA") { await cancha(chatId, "daily"); return; }
  if (text === "🎯 APUESTAS TOP CANCHA") { await cancha(chatId, "bettingtop"); return; }
  if (text === "/value" || text === "⚡ VALUE BETS" || text === "⚡ Value Bets") {
    const fnUrl = `${SUPABASE_URL.replace(/\/$/, "")}/functions/v1/notify-telegram-value-bets`;
    const res = await fetch(fnUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        ...(CRON_SECRET ? { "x-cron-secret": CRON_SECRET } : {}),
      },
      body: JSON.stringify({ chat_id: chatId, min_edge_pct: 5.0, hours_ahead: 168, dry_run: false }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `⚠️ No se pudo consultar Value Bets: ${esc(data?.error ?? res.status)}`,
        reply_markup: KEYBOARD,
      });
    } else if (!data?.sent) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `⚡ <b>VALUE BETS · CANCHA 2.0</b>\nAhora mismo no hay señales que superen el umbral de <b>+5,0% Edge</b> respecto a Pinnacle.`,
        parse_mode: "HTML",
        reply_markup: KEYBOARD,
      });
    }
    return;
  }
  if (text === "📅 PRÓXIMOS PARTIDOS") { await sendUpcomingFixtures(chatId); return; }
  if (text === "🔴 PARTIDOS EN JUEGO" || text === "/directo" || text === "/live") { await sendLiveMatches(chatId); return; }
  if (text === "🏟️ RESULTADOS HOY" || text === "/resultados" || text === "/jornada") { await sendTodayResults(chatId); return; }
  if (text === "📊 CLASIFICACIÓN" || text === "/clasificacion" || text === "/tabla") { await sendStandings(chatId); return; }
  if (text.startsWith("📊 ") && text !== "📊 HISTORIAL" && text !== "📊 CLASIFICACIÓN" && text !== "📊 PROPS L5" && text !== "📊 Props L5") { await sendStandings(chatId, text.replace(/^📊\s*/, "").trim()); return; }
  if (text === "🏟️ Todas las ligas") { await sendTodayResults(chatId, "ALL"); return; }
  if (text.startsWith("🏟️ ")) { await sendTodayResults(chatId, text.replace(/^🏟️\s*/, "").trim()); return; }
  if (text === "✅ Ya jugados" || text === "/jugados") { await sendPlayedResults(chatId); return; }
  if (text === "✅ Todas las ligas") { await sendPlayedResults(chatId, "ALL"); return; }
  if (text.startsWith("✅ ")) { await sendPlayedResults(chatId, text.replace(/^✅\s*/, "").trim()); return; }
  if (text.startsWith("/eventos")) {
    const matchIdText = text.replace(/^\/eventos(?:@\w+)?\s*/i, "").trim();
    const matchId = Number(matchIdText);
    if (!/^\d+$/.test(matchIdText) || !Number.isSafeInteger(matchId) || matchId <= 0) {
      await telegram("sendMessage", { chat_id: chatId, text: "Uso: /eventos ID_DEL_PARTIDO\nEjemplo: /eventos 8000000000560598" });
      return;
    }
    await sendMatchEvents(chatId, matchId);
    return;
  }
  if (text === "🔎 BUSCAR PARTIDO" || text === "🔎 Buscar partido") {
    await telegram("sendMessage", { chat_id: chatId, text: "Escribe /buscar seguido del nombre de un equipo. Ejemplo: /buscar Real Madrid" });
    return;
  }
  if (text.startsWith("/buscar")) {
    const term = text.replace(/^\/buscar\s*/i, "").trim();
    if (!term) { await telegram("sendMessage", { chat_id: chatId, text: "Indica el equipo. Ejemplo: /buscar Real Madrid" }); return; }    await cancha(chatId, "search", term);
    return;
  }
  if (text === "📊 PROPS L5" || text === "📊 Props L5" || text.startsWith("/props")) {
    const qName = text.replace(/^(?:\/props|📊\s*PROPS(?:\s*L5)?)\s*/i, "").trim();
    await sendSportmonksPropsCommand(chatId, qName);
    return;
  }
  if (text === "🚩 CÓRNERS L5" || text === "🚩 Córners L5" || text.startsWith("/corners")) {
    const qTeam = text.replace(/^(?:\/corners|🚩\s*C[ÓO]RNERS(?:\s*L5)?)\s*/i, "").trim();
    await sendSportmonksTeamsCommand(chatId, qTeam);
    return;
  }  if (text === "🔥 JUGADORES" || text === "🔥 Jugadores" || text.startsWith("/jugadores")) {
    const qTeam = text.replace(/^(?:\/jugadores|🔥\s*JUGADORES)\s*/i, "").trim();
    await sendHotPlayersCommand(chatId, qTeam);
    return;
  }
}

async function sendMatchEvents(chatId: number | string, matchId: number): Promise<void> {
  const { data: match, error: matchError } = await supabase
    .from("partidos")
    .select("id,fecha_utc,estado,goles_local,goles_visitante,eventos_estado,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .eq("id", matchId)
    .maybeSingle();

  if (matchError) throw new Error("Eventos del partido: " + matchError.message);
  if (!match) {
    await telegram("sendMessage", { chat_id: chatId, text: "No encuentro ese partido en el calendario." });
    return;
  }

  const competition = (match.competicion as any)?.[0]?.nombre ?? (match.competicion as any)?.nombre ?? "";
  const compKey = String(competition).toLowerCase();
  let officialProviders: string[] = [];
  if (compKey.includes("champions")) officialProviders = ["UEFA"];
  else if (compKey.includes("premier")) officialProviders = ["Premier League"];
  else if (compKey.includes("bundesliga")) officialProviders = ["Bundesliga"];
  else if (compKey.includes("laliga") || compKey.includes("la liga")) officialProviders = ["LaLiga"];
  else if (compKey.includes("serie a")) officialProviders = ["Lega Serie A"];

  const homeName = (match.equipo_local as any)?.[0]?.nombre ?? (match.equipo_local as any)?.nombre ?? "Local";
  const awayName = (match.equipo_visitante as any)?.[0]?.nombre ?? (match.equipo_visitante as any)?.nombre ?? "Visitante";
  const title = `⚽ <b>${esc(homeName)} ${match.goles_local ?? "–"}-${match.goles_visitante ?? "–"} ${esc(awayName)}</b>`;
  const dateLabel = match.fecha_utc ? fmtTime(new Date(match.fecha_utc)) : "";
  const finished = ["FINISHED", "FT", "AET", "PEN"].includes(String(match.estado ?? "").toUpperCase());

  if (!finished || match.goles_local == null || match.goles_visitante == null) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `${title}\n🏆 ${esc(competition)}\n🕒 ${esc(dateLabel)}\n\nLos eventos solo se muestran para partidos finalizados con marcador confirmado.`,
      reply_markup: KEYBOARD,
    });
    return;
  }

  if (String(match.eventos_estado ?? "").toUpperCase() !== "AVAILABLE") {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `${title}\\n🏆 ${esc(competition)}\\n\\n⏳ Los eventos de este partido siguen pendientes de verificación con el acta oficial. No mostraré datos provisionales.`,
      reply_markup: KEYBOARD,
    });
    return;
  }

  if (!officialProviders.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `${title}\n🏆 ${esc(competition)}\n\nEsta competición no está habilitada para mostrar eventos oficiales en CANCHA.`,
      reply_markup: KEYBOARD,
    });
    return;
  }

  const { data: rows, error: eventsError } = await supabase
    .from("partido_eventos")
    .select("id,proveedor,event_key,minuto,minuto_extra,equipo,lado_equipo,jugador,asistente,tipo,detalle,raw_payload")
    .eq("partido_id", matchId)
    .in("proveedor", officialProviders)
    .order("minuto", { ascending: true })
    .order("minuto_extra", { ascending: true });

  if (eventsError) throw new Error("Lectura de partido_eventos: " + eventsError.message);

  const allRows = rows ?? [];
  const isGoal = (e: any) => {
    const t = String(e.tipo ?? "").toLowerCase();
    const d = String(e.detalle ?? "").toLowerCase();
    return t.includes("goal") || t === "own_goal" || d.includes("goal") || d.includes("autogol") || d.includes("penalti");
  };
  const isCard = (e: any) => {
    const t = String(e.tipo ?? "").toLowerCase();
    const d = String(e.detalle ?? "").toLowerCase();
    return t.includes("card") || t.includes("yellow") || t.includes("red") || d.includes("card") || d.includes("amarilla") || d.includes("roja");
  };
  const isComplete = (e: any) =>
    String(e.event_key ?? "").trim().length > 0 &&
    String(e.jugador ?? "").trim().length > 0 &&
    e.minuto != null && Number.isInteger(Number(e.minuto)) &&
    Number(e.minuto) >= 0 &&
    ["local", "visitante"].includes(String(e.lado_equipo ?? "").toLowerCase()) &&
    e.raw_payload != null &&
    String(e.proveedor ?? "").trim().length > 0;

  const goalRows = allRows.filter(isGoal);
  const cardRows = allRows.filter(isCard);
  const validGoals = goalRows.filter(isComplete);
  const validCards = cardRows.filter(isComplete);
  const expectedGoals = Number(match.goles_local) + Number(match.goles_visitante);
  const goalsConsistent = validGoals.length === expectedGoals && goalRows.length === validGoals.length;
  const lines: string[] = [
    title,
    `🏆 ${esc(competition)} · ${esc(dateLabel)}`,
    "",
  ];

  if (goalsConsistent && validGoals.length) {
    lines.push("⚽ <b>GOLES</b>");
    for (const e of validGoals) {
      const detail = String(e.detalle ?? "").toLowerCase();
      const type = detail.includes("penalt") ? "Penalti" :
        (detail.includes("own goal") || detail.includes("autogol") || String(e.tipo).toLowerCase() === "own_goal") ? "Autogol" : "Gol";
      const minute = `${e.minuto}${e.minuto_extra != null && Number(e.minuto_extra) > 0 ? "+" + e.minuto_extra : ""}'`;
      const team = String(e.lado_equipo).toLowerCase() === "local" ? homeName : awayName;
      lines.push(`• ${esc(minute)} · ${esc(e.jugador)} — ${esc(team)} (${type})`);
    }
  } else if (expectedGoals > 0 || goalRows.length > 0) {
    lines.push("⚠️ <b>Goles no mostrados:</b> los eventos disponibles no coinciden íntegramente con el marcador.");
  }

  if (validCards.length) {
    if (lines[lines.length - 1] !== "") lines.push("");
    lines.push("🟨 <b>TARJETAS</b>");
    for (const e of validCards) {
      const detail = String(e.detalle ?? "").toLowerCase();
      const type = detail.includes("second yellow") || detail.includes("segunda amarilla") || String(e.tipo).toLowerCase() === "second_yellow"
        ? "Segunda amarilla"
        : (detail.includes("red") || detail.includes("roja") || String(e.tipo).toLowerCase() === "red_card") ? "Roja" : "Amarilla";
      const minute = `${e.minuto}${e.minuto_extra != null && Number(e.minuto_extra) > 0 ? "+" + e.minuto_extra : ""}'`;
      const team = String(e.lado_equipo).toLowerCase() === "local" ? homeName : awayName;
      lines.push(`• ${esc(minute)} · ${esc(e.jugador)} — ${esc(team)} (${type})`);
    }
  }

  const omitted = (goalRows.length - validGoals.length) + (cardRows.length - validCards.length);
  if (omitted > 0) lines.push("", `⚠️ ${omitted} evento(s) omitido(s) por faltar jugador, minuto, equipo o clave.`);
  if (!validGoals.length && !validCards.length) {
    lines.push("No hay eventos oficiales completos disponibles para este partido.");
  }
  lines.push("", "<i>Fuente: proveedores oficiales de la competición. Las asistencias no se muestran hasta completar su validación individual.</i>");

  let message = lines.join("\n");
  if (message.length > 3900) message = message.slice(0, 3850) + "\n…";
  await telegram("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: message,
    reply_markup: KEYBOARD,
  });
}


async function sendLiveMatches(chatId: number | string): Promise<void> {
  const localToday = madridDate(new Date());

  let result: { matches: any[]; finished_matches: any[]; updated_at: string | null; data_status: string };
  try {
    result = await readSportScoreLiveMatchesFromDatabase(supabase, localToday);
  } catch (error) {
    console.error("sportscore_live_query_failed", String(error));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🔴 <b>PARTIDOS EN JUEGO</b>\n\n⚠️ No se ha podido leer la última información guardada en Supabase. No podemos confirmar el estado de los encuentros. Inténtalo de nuevo más tarde.",
      parse_mode: "HTML", reply_markup: KEYBOARD,
    });
    return;
  }

  const matches = result.matches ?? [];
  const finishedMatches = result.finished_matches ?? [];
  if (!matches.length) {
    const noLiveText = result.data_status === "fresh"
      ? "No hay encuentros guardados como en juego en la última sincronización."
      : "No hay encuentros guardados como en juego, pero la última sincronización no permite confirmar que no haya partidos en directo.";
    const syncText = result.updated_at ? "\\n\\nÚltima sincronización: " + esc(new Date(result.updated_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })) : "";
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🔴 <b>PARTIDOS EN JUEGO</b>\\n\\n" + noLiveText + syncText,
      parse_mode: "HTML", reply_markup: KEYBOARD,
    });
  }

  const formatEvents = (match: any) => {
    const incidents = sortSportScoreIncidents(Array.isArray(match.incidents) ? match.incidents : []);
    const keyEvents = incidents.filter((event: any) => {
      const type = String(event?.type ?? "").toLowerCase();
      return type.includes("goal") || type.includes("card");
    }).slice(-12);
    return keyEvents.map((event: any) => {
      const type = String(event.type ?? "").toLowerCase();
      const icon = type.includes("goal") ? "⚽" : type.includes("red") ? "🟥" : "🟨";
      const team = event.side === "home" ? String(match.home ?? "Local") : String(match.away ?? "Visitante");
      const eventMinute = event.time == null ? "—" : String(event.time) + "'";
      const player = String(event.player ?? "Jugador no identificado");
      const assist = event.assist ?? event.assister ?? event.assist_player;
      return icon + " " + esc(eventMinute) + " · <b>" + esc(player) + "</b> · " + esc(team) +
        (assist ? " (asistencia: " + esc(String(assist)) + ")" : "");
    });
  };

  const formatStats = (match: any) => {
    const stats = Array.isArray(match.stats) ? match.stats : [];
    const pairs: Array<[string, string]> = [
      ["Ball Possession", "Posesión"], ["Shots on Target", "Tiros a puerta"],
      ["Shots off Target", "Tiros fuera"], ["Corners", "Córneres"],
      ["Yellow Cards", "Amarillas"], ["Red Cards", "Rojas"],
    ];
    return pairs.flatMap(([label, title]) => {
      const item = stats.find((value: any) => String(value?.label ?? "").toLowerCase() === label.toLowerCase());
      if (!item || (item.home == null && item.away == null)) return [];
      const suffix = label === "Ball Possession" ? "%" : "";
      return ["• " + title + ": " + esc(String(item.home ?? "—")) + suffix + " – " +
        esc(String(item.away ?? "—")) + suffix];
    });
  };

  for (const match of matches.slice(0, 8)) {
    const home = String(match.home ?? "Local"), away = String(match.away ?? "Visitante");
    const homeScore = match.home_score == null ? "—" : String(match.home_score);
    const awayScore = match.away_score == null ? "—" : String(match.away_score);
    const minute = String(match.live_minute ?? "").trim();
    const phase = String(match.status_text ?? "En directo");
    const clock = minute ? minute + "'" : phase;
    const eventLines = formatEvents(match);
    const statLines = formatStats(match);
    const lineups = match.lineups ?? {};
    const formations = lineups.home_formation || lineups.away_formation
      ? "\n🧩 Sistemas: " + esc(String(lineups.home_formation ?? "—")) + " – " +
        esc(String(lineups.away_formation ?? "—")) + (lineups.confirmed ? " · XI confirmados" : "") : "";
    const round = match.round ? " · " + esc(String(match.round)) : "";
    const venue = match.venue ? "\n🏟️ " + esc(String(match.venue)) : "";
    const insights = buildSportScoreMatchInsight(match).map((line) => "• " + esc(line)).join("\n");
    const text =
      "🔴 <b>" + esc(String(match.competition ?? match.competition_name ?? "Fútbol")) + round + "</b>\n" +
      "<b>" + esc(home) + " " + esc(homeScore) + " – " + esc(awayScore) + " " + esc(away) + "</b>\n" +
      "⏱️ " + esc(clock) + " · " + esc(phase) + venue + formations +
      "\n\n<b>⚽ Goles y tarjetas</b>\n" +
      (eventLines.length ? eventLines.join("\n") : "Sin goles ni tarjetas registrados por la fuente.") +
      "\n\n<b>📊 Estadísticas</b>\n" +
      (statLines.length ? statLines.join("\n") : "Estadísticas en directo aún no disponibles.") +
      "\n\n<b>🧠 Lectura del partido</b>\n" + insights +
      "\n\n" + (result.data_status === "stale" ? "⚠️ Datos guardados desactualizados; no son tiempo real.\n" : "") +
      "Última sincronización: " + (result.updated_at ? esc(new Date(result.updated_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })) : "sin registro") +
      "\nFuente: SportScore · datos secundarios, sin verificación oficial.";
    await telegram("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", reply_markup: KEYBOARD });
  }

  if (matches.length > 8) {
    await telegram("sendMessage", {
      chat_id: chatId, text: "Se muestran 8 de " + matches.length + " partidos en juego. Vuelve a consultar para actualizar.",
      reply_markup: KEYBOARD,
    });
  }

  if (finishedMatches.length) {
    const lines = finishedMatches.slice(0, 5).map((match: any) => {
      const home = String(match.home ?? "Local"), away = String(match.away ?? "Visitante");
      const score = String(match.home_score ?? "—") + "–" + String(match.away_score ?? "—");
      const competition = String(match.competition ?? "Fútbol");
      const events = formatEvents(match).slice(0, 6);
      const eventText = events.length ? events.join("\n") : "Sin incidencias registradas por la fuente.";
      const statsText = formatStats(match).slice(0, 6).join("\n") || "Estadísticas finales no disponibles.";
      const insightText = buildSportScoreMatchInsight(match).map((line) => "• " + esc(line)).join("\n");
      return "🏁 <b>" + esc(competition) + "</b>\n<b>" + esc(home) + " " + esc(score) + " " + esc(away) + "</b>" +
        "\n\n<b>⚽ Goles y tarjetas</b>\n" + eventText +
        "\n\n<b>📊 Estadísticas finales</b>\n" + statsText +
        "\n\n<b>🧠 Lectura</b>\n" + insightText;
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🏁 <b>FINALIZADOS HOY</b>\n\n" + lines.join("\n\n") +
        "\n\n" + (result.data_status === "stale" ? "⚠️ Datos guardados desactualizados; no son tiempo real.\n" : "") +
        "Última sincronización: " + (result.updated_at ? esc(new Date(result.updated_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })) : "sin registro") +
        "\nFuente: SportScore · resultados secundarios pendientes de contraste oficial.",
      parse_mode: "HTML", reply_markup: KEYBOARD,
    });
  }
}

async function sendTodayResults(chatId: number | string, selectedLeague?: string): Promise<void> {
  const now = new Date();
  const localToday = madridDate(now);
  const window = getCanchaWindow(now);
  const { data, error } = await supabase
    .from("partidos")
    .select("id,fecha_utc,estado,goles_local,goles_visitante,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .gte("fecha_utc", window.start)
    .lte("fecha_utc", window.end)
    .order("fecha_utc", { ascending: true })
    .limit(500);

  if (error) throw new Error("Resultados hoy: " + error.message);
  const rows = data ?? [];
  if (!rows.length) {
    await telegram("sendMessage", { chat_id: chatId, text: "No hay partidos registrados para hoy.", reply_markup: KEYBOARD });
    return;
  }

  const grouped = new Map<string, any[]>();
  for (const m of rows) {
    const comp = (m.competicion as any)?.[0]?.nombre ?? (m.competicion as any)?.nombre ?? "Otras competiciones";
    if (!grouped.has(comp)) grouped.set(comp, []);
    grouped.get(comp)!.push(m);
  }

  const leagues = [...grouped.keys()].sort((a, b) => a.localeCompare(b, "es"));
  const leagueKeyboard: string[][] = [["🏟️ Todas las ligas", "✅ Ya jugados"]];
  for (let i = 0; i < leagues.length; i += 2) {
    leagueKeyboard.push(leagues.slice(i, i + 2).map((l) => `🏟️ ${l}`));
  }
  leagueKeyboard.push(["↩️ Menú"]);

  if (!selectedLeague) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `🏟️ <b>JORNADA DE HOY (${madridDate(now).split("-").reverse().join("/")})</b>\nSelecciona una liga para ver sus partidos y resultados:`,
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const targetLeagues = selectedLeague === "ALL" ? leagues : leagues.filter((l) => l === selectedLeague);
  if (!targetLeagues.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "No hay partidos de esa liga para hoy. Elige otra del teclado:",
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const liveStates = new Set(["IN_PLAY", "PAUSED", "LIVE", "HALFTIME", "1H", "2H", "HT"]);
  const finishedStates = new Set(["FINISHED", "FT", "AET", "PEN"]);

  const sections: string[] = [];
  for (const league of targetLeagues) {
    const lines = [`🏆 <b>${esc(league)}</b>`];
    for (const m of grouped.get(league) ?? []) {
      const home = esc((m.equipo_local as any)?.[0]?.nombre ?? (m.equipo_local as any)?.nombre ?? "Local");
      const away = esc((m.equipo_visitante as any)?.[0]?.nombre ?? (m.equipo_visitante as any)?.nombre ?? "Visitante");
      const st = String(m.estado ?? "").toUpperCase();
      const hasScore = m.goles_local != null && m.goles_visitante != null;
      const time = fmtTime(new Date(m.fecha_utc)).split(" ")[1] ?? "";

      if (finishedStates.has(st) && hasScore) {
        lines.push(`✅ <b>${home} ${m.goles_local} - ${m.goles_visitante} ${away}</b> <i>(Final)</i>`);
      } else if (liveStates.has(st) && hasScore) {
        lines.push(`🔴 <b>${home} ${m.goles_local} - ${m.goles_visitante} ${away}</b> <i>(En juego)</i>`);
      } else if (hasScore) {
        lines.push(`⚽ <b>${home} ${m.goles_local} - ${m.goles_visitante} ${away}</b>`);
      } else {
        lines.push(`🕒 ${time} · ${home} — ${away}`);
      }
    }
    sections.push(lines.join("\n"));
  }

  const header = `🏟️ <b>JORNADA DE HOY (${madridDate(now).split("-").reverse().join("/")})</b>\n\n`;
  let chunk = header;
  const messages: string[] = [];
  for (const sec of sections) {
    if ((chunk + sec + "\n\n").length > 3800) {
      messages.push(chunk.trimEnd());
      chunk = sec + "\n\n";
    } else {
      chunk += sec + "\n\n";
    }
  }
  if (chunk.trim()) messages.push(chunk.trimEnd());

  for (let i = 0; i < messages.length; i++) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: messages[i] + "\n\n<a href=\"https://sportscore.com/\">Powered by SportScore</a>",
      reply_markup: i === messages.length - 1 ? { keyboard: leagueKeyboard, resize_keyboard: true } : undefined,
    });
  }

  const finishedMatches = rows.filter((m: any) =>
    targetLeagues.includes((m.competicion as any)?.[0]?.nombre ?? (m.competicion as any)?.nombre ?? "") &&
    finishedStates.has(String(m.estado ?? "").toUpperCase()) &&
    m.goles_local != null && m.goles_visitante != null
  ).slice(0, 40);
  if (finishedMatches.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📜 Consulta los eventos de un partido:",
      reply_markup: {
        inline_keyboard: finishedMatches.map((m: any) => {
          const home = String((m.equipo_local as any)?.[0]?.nombre ?? (m.equipo_local as any)?.nombre ?? "Local").slice(0, 30);
          const away = String((m.equipo_visitante as any)?.[0]?.nombre ?? (m.equipo_visitante as any)?.nombre ?? "Visitante").slice(0, 30);
          return [{ text: `${home} - ${away}`.slice(0, 64), callback_data: `evt:${m.id}` }];
        }),
      },
    });
  }
}

async function sendPlayedResults(chatId: number | string, selectedLeague?: string): Promise<void> {
  const now = new Date();
  const fromDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const from = fromDate.toISOString();
  const { data, error } = await supabase
    .from("partidos")
    .select("id,fecha_utc,estado,goles_local,goles_visitante,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
    .gte("fecha_utc", from)
    .lte("fecha_utc", now.toISOString())
    .not("goles_local", "is", null)
    .not("goles_visitante", "is", null)
    .in("estado", ["FINISHED", "FT", "AET", "PEN"])
    .order("fecha_utc", { ascending: true })
    .limit(500);

  if (error) throw new Error("Resultados jugados: " + error.message);
  const rows = data ?? [];
  if (!rows.length) {
    await telegram("sendMessage", { chat_id: chatId, text: "No hay partidos finalizados registrados en los últimos 3 días.", reply_markup: KEYBOARD });
    return;
  }

  const grouped = new Map<string, any[]>();
  for (const m of rows) {
    const comp = (m.competicion as any)?.[0]?.nombre ?? (m.competicion as any)?.nombre ?? "Otras competiciones";
    if (!grouped.has(comp)) grouped.set(comp, []);
    grouped.get(comp)!.push(m);
  }

  const leagues = [...grouped.keys()].sort((a, b) => a.localeCompare(b, "es"));
  const leagueKeyboard: string[][] = [["✅ Todas las ligas", "🏟️ RESULTADOS HOY"]];
  for (let i = 0; i < leagues.length; i += 2) {
    leagueKeyboard.push(leagues.slice(i, i + 2).map((l) => `✅ ${l}`));
  }
  leagueKeyboard.push(["↩️ Menú"]);

  if (!selectedLeague) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "✅ <b>RESULTADOS YA JUGADOS (ÚLTIMOS 3 DÍAS)</b>\nSelecciona una liga para ver los marcadores:",
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const targetLeagues = selectedLeague === "ALL" ? leagues : leagues.filter((l) => l === selectedLeague);
  if (!targetLeagues.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "No hay resultados recientes de esa liga. Elige otra del teclado:",
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const leagueIcon = (name: string): string => {
    const n = name.toLowerCase();
    if (n.includes("laliga") || n.includes("esp") || n.includes("segunda")) return "🇪🇸";
    if (n.includes("premier") || n.includes("championship") || n.includes("fa cup")) return "🏴󠁧󠁢󠁥󠁮󠁧󠁿";
    if (n.includes("serie a") || n.includes("italia")) return "🇮🇹";
    if (n.includes("bundesliga")) return "🇩🇪";
    if (n.includes("ligue")) return "🇫🇷";
    if (n.includes("primeira") || n.includes("portugal")) return "🇵🇹";
    if (n.includes("eredivisie")) return "🇳🇱";
    if (n.includes("champions") || n.includes("europa") || n.includes("conference")) return "🇪🇺";
    return "🏆";
  };

  const shortClub = (name: string): string => {
    return name
      .replace(/\b(FC|CF|UD|CD|SD|SS|SV|AFC|CFC|BC|AC|AS|US|SC|1909|1913|1899|1904)\b/g, "")
      .replace(/^Club\s+/i, "")
      .replace(/\s+de Madrid$/i, "")
      .replace(/\s+de Santander$/i, "")
      .replace(/\s+Balompié$/i, "")
      .replace(/^Deportivo\s+/i, "")
      .replace(/^Real Racing Club$/i, "Racing")
      .replace(/Internazionale Milano/i, "Inter")
      .replace(/Calcio/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  };

  const sections: string[] = [];
  for (const league of targetLeagues) {
    const lines = [`${leagueIcon(league)} <b>${esc(league.toUpperCase())}</b>`];
    for (const m of grouped.get(league) ?? []) {
      const homeRaw = shortClub((m.equipo_local as any)?.[0]?.nombre ?? (m.equipo_local as any)?.nombre ?? "Local");
      const awayRaw = shortClub((m.equipo_visitante as any)?.[0]?.nombre ?? (m.equipo_visitante as any)?.nombre ?? "Visitante");
      const dateStr = fmtTime(new Date(m.fecha_utc)).split(" ")[0] ?? "";
      const hg = Number(m.goles_local);
      const ag = Number(m.goles_visitante);
      const homeTxt = hg > ag ? `<b>${esc(homeRaw)}</b>` : esc(homeRaw);
      const awayTxt = ag > hg ? `<b>${esc(awayRaw)}</b>` : esc(awayRaw);
      lines.push(`<code>${dateStr}</code>  ${homeTxt} <code>${hg}-${ag}</code> ${awayTxt}`);
      lines.push(`  📜 <code>/eventos ${m.id}</code>`);
    }
    sections.push(lines.join("\n"));
  }

  const header = "✅ <b>RESULTADOS YA JUGADOS (ÚLTIMOS 3 DÍAS)</b>\n\n";
  let chunk = header;
  const messages: string[] = [];
  for (const sec of sections) {
    if ((chunk + sec + "\n\n").length > 3800) {
      messages.push(chunk.trimEnd());
      chunk = sec + "\n\n";
    } else {
      chunk += sec + "\n\n";
    }
  }
  if (chunk.trim()) messages.push(chunk.trimEnd());

  for (let i = 0; i < messages.length; i++) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: messages[i] + "\n\n<a href=\"https://sportscore.com/\">Powered by SportScore</a>",
      reply_markup: i === messages.length - 1 ? { keyboard: leagueKeyboard, resize_keyboard: true } : undefined,
    });
  }

  const finishedMatches = rows.filter((m: any) =>
    targetLeagues.includes((m.competicion as any)?.[0]?.nombre ?? (m.competicion as any)?.nombre ?? "") &&
    ["FINISHED", "FT", "AET", "PEN"].includes(String(m.estado ?? "").toUpperCase())
  ).slice(0, 40);
  if (finishedMatches.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "📜 Consulta los eventos de un partido:",
      reply_markup: {
        inline_keyboard: finishedMatches.map((m: any) => {
          const home = shortClub((m.equipo_local as any)?.[0]?.nombre ?? (m.equipo_local as any)?.nombre ?? "Local");
          const away = shortClub((m.equipo_visitante as any)?.[0]?.nombre ?? (m.equipo_visitante as any)?.nombre ?? "Visitante");
          return [{ text: `${home} - ${away}`.slice(0, 64), callback_data: `evt:${m.id}` }];
        }),
      },
    });
  }
}

function formatRachaIcons(racha: string): string {
  return String(racha ?? "")
    .split("")
    .map((c) => (c === "G" ? "🟢" : c === "E" ? "🟡" : c === "P" ? "🔴" : ""))
    .join("");
}

function shortStandingsClub(name: string): string {
  return name
    .replace(/\b(FC|CF|UD|CD|SD|SS|SV|AFC|CFC|BC|AC|AS|US|SC|1909|1913|1899|1904)\b/g, "")
    .replace(/^Club\s+/i, "")
    .replace(/\s+de Madrid$/i, "")
    .replace(/\s+de Santander$/i, "")
    .replace(/\s+Balompié$/i, "")
    .replace(/^Deportivo\s+/i, "")
    .replace(/^Real Racing Club$/i, "Racing")
    .replace(/Internazionale Milano/i, "Inter")
    .replace(/Calcio/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function fetchStandingsMap() {
  const map = new Map();
  const { data, error } = await supabase.rpc("get_league_standings_and_form");
  if (error || !Array.isArray(data)) return map;
  for (const row of data) {
    map.set(`${String(row.league_name).toLowerCase()}|${String(row.team_name).toLowerCase()}`, row);
  }
  return map;
}

function standingLine(standingsMap: any, m: any): string[] {
  const comp = String(m.competicion?.nombre ?? "").toLowerCase();
  const hName = String(m.equipo_local?.nombre ?? "");
  const aName = String(m.equipo_visitante?.nombre ?? "");
  const hs = standingsMap.get(`${comp}|${hName.toLowerCase()}`);
  const as = standingsMap.get(`${comp}|${aName.toLowerCase()}`);
  if (!hs && !as) return [];
  const hTxt = hs ? `#${hs.pos} (${formatRachaIcons(hs.racha) || "—"})` : "—";
  const aTxt = as ? `#${as.pos} (${formatRachaIcons(as.racha) || "—"})` : "—";
  return [`📊 Tabla y racha: ${hTxt} vs ${aTxt}`];
}

async function sendStandings(chatId: number | string, selectedLeague?: string) {
  const { data, error } = await supabase.rpc("get_league_standings_and_form");
  if (error) throw new Error("Clasificación: " + error.message);
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) {
    await telegram("sendMessage", { chat_id: chatId, text: "No hay suficientes partidos jugados esta temporada para calcular la clasificación.", reply_markup: KEYBOARD });
    return;
  }

  const grouped = new Map();
  for (const r of rows) {
    const comp = String(r.league_name ?? "Otras");
    if (!grouped.has(comp)) grouped.set(comp, []);
    grouped.get(comp).push(r);
  }

  const leagues = [...grouped.keys()].sort((a: string, b: string) => a.localeCompare(b, "es"));
  const leagueKeyboard: string[][] = [];
  for (let i = 0; i < leagues.length; i += 2) {
    leagueKeyboard.push(leagues.slice(i, i + 2).map((l: string) => `📊 ${l}`));
  }
  leagueKeyboard.push(["↩️ Menú"]);

  if (!selectedLeague) {
    await telegram("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: "📊 <b>CLASIFICACIÓN Y RACHAS</b>\nSelecciona una liga para ver la tabla actual:",
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const list = grouped.get(selectedLeague);
  if (!list || !list.length) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "No se encontró esa liga. Elige una del teclado:",
      reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
    });
    return;
  }

  const leagueIcon = (name: string): string => {
    const n = name.toLowerCase();
    if (n.includes("laliga") || n.includes("esp") || n.includes("segunda")) return "🇪🇸";
    if (n.includes("premier") || n.includes("championship")) return "🏴󠁧󠁢󠁥󠁮󠁧󠁿";
    if (n.includes("serie a") || n.includes("italia")) return "🇮🇹";
    if (n.includes("bundesliga")) return "🇩🇪";
    if (n.includes("ligue")) return "🇫🇷";
    if (n.includes("primeira") || n.includes("portugal")) return "🇵🇹";
    if (n.includes("eredivisie")) return "🇳🇱";
    return "🏆";
  };

  const lines = [
    `${leagueIcon(selectedLeague)} <b>CLASIFICACIÓN · ${esc(selectedLeague.toUpperCase())}</b>`,
    `<i>Pts · (G-E-P) · Últimos 5</i>\n`,
  ];

  for (const r of list) {
    const pos = String(r.pos).padStart(2, "0");
    const club = esc(shortStandingsClub(String(r.team_name ?? "")));
    const form = formatRachaIcons(String(r.racha ?? ""));
    lines.push(`<code>${pos}.</code> <b>${club}</b> · <b>${r.pts}</b> pts <i>(${r.pg}-${r.pe}-${r.pp})</i> ${form}`);
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: lines.join("\n"),
    reply_markup: { keyboard: leagueKeyboard, resize_keyboard: true },
  });
}

async function sendUpcomingFixtures(chatId: number | string): Promise<void> {
  const now = new Date();
  const window = getUpcomingWindow(now);
  const rows: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from("partidos")
      .select("fecha_utc,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre),competicion:competiciones!partidos_competid_id_fkey(nombre)")
      .gte("fecha_utc", window.start).lt("fecha_utc", window.end)
      .in("estado", ["SCHEDULED", "POSTPONED"])
      .order("fecha_utc", { ascending: true }).range(offset, offset + 999);
    if (error) throw new Error("Calendario: " + error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  if (!rows.length) {
    await telegram("sendMessage", { chat_id: chatId, text: buildNoUpcomingCanchaMessage() });
    return;
  }
  for (const message of formatUpcomingFixturesMessages(rows, now, UPCOMING_LOOKAHEAD_DAYS)) {
    await telegram("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: message });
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
  if (!TELEGRAM_WEBHOOK_SECRET || secretHeader !== TELEGRAM_WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
  let update: any;
  try { update = await req.json(); } catch { return new Response("Bad Request", { status: 400 }); }
  try { await handleUpdate(update); }
  catch (err) { console.error("telegram_update_failed", err instanceof Error ? err.stack ?? err.message : String(err)); }
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
});









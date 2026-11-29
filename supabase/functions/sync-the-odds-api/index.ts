import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const API = "https://api.the-odds-api.com/v4";
const PROVIDER = "The Odds API";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const SPORTS: Record<string, string> = {
  "140": "soccer_spain_la_liga",
  "39": "soccer_epl",
  "78": "soccer_germany_bundesliga",
  "135": "soccer_italy_serie_a",
  "61": "soccer_france_ligue_one",
  "2": "soccer_uefa_champs_league",
  "3": "soccer_uefa_europa_league",
  "848": "soccer_uefa_europa_conference_league",
};
type Match = { id:number; home:string; away:string; kickoff:string; competitionId?:string|number };
type Outcome = { outcomeId:string; outcomeName:string; playerId:string; playerName:string|null; price:number|null; active:boolean; changedAt:string|null };
type Market = { marketId:string; marketName:string; marketType:string; period:string; handicap:number|null; playerProp:boolean; provider:string; outcomes:Outcome[] };
const cache = new Map<string,{at:number;events:any[];remaining:string|null;used:string|null;last:string|null}>();
const detailCache = new Map<string,{at:number;bookmakers:any[]}>();
function response(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:CORS});}
function norm(s:unknown){return String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\b(fc|cf|afc|sc|s\.a\.d\.)\b/g," ").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
function validPrice(v:unknown):number|null{const n=Number(v);return Number.isFinite(n)&&n>1?n:null;}
function matchEvent(m:Match,events:any[]){
 const h=norm(m.home),a=norm(m.away),t=Date.parse(m.kickoff);
 return events.map(e=>({e,d:Math.abs(Date.parse(e.commence_time)-t)}))
  .filter(x=>norm(x.e.home_team)===h&&norm(x.e.away_team)===a&&Number.isFinite(x.d)&&x.d<=4*60*60*1000)
  .sort((x,y)=>x.d-y.d)[0]?.e??null;
}
function isAllowed(req:Request){
 const key=req.headers.get("apikey")??"";
 const anon=Deno.env.get("SUPABASE_ANON_KEY")??"";
 let pubs:string[]=[];
 try{const raw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");if(raw)pubs=Object.values(JSON.parse(raw)).filter((x):x is string=>typeof x==="string");}catch{}
 return !!key&&(key===anon||pubs.includes(key));
}
async function fetchOdds(sport:string,key:string,force:boolean){
 const old=cache.get(sport);
 if(!force&&old&&Date.now()-old.at<12*60*60*1000)return old;
 const url=new URL(API+"/sports/"+encodeURIComponent(sport)+"/odds/");
 url.searchParams.set("apiKey",key);url.searchParams.set("regions","eu");
 url.searchParams.set("markets","h2h,totals");url.searchParams.set("oddsFormat","decimal");
 const res=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(25000)});
 const raw=await res.text();let data:any;
 try{data=raw?JSON.parse(raw):null;}catch{throw new Error("The Odds API devolvió una respuesta no JSON.");}
 if(!res.ok)throw new Error("The Odds API HTTP "+res.status+": "+String(data?.message??data?.error??"Error del proveedor").slice(0,180));
 const result={at:Date.now(),events:Array.isArray(data)?data:[],remaining:res.headers.get("x-requests-remaining"),used:res.headers.get("x-requests-used"),last:res.headers.get("x-requests-last")};
 cache.set(sport,result);return result;
}
function normalizeBook(book:any,capturedAt:string){
 const markets:Market[]=[];
 const ml={home:null as number|null,draw:null as number|null,away:null as number|null};
 const totals25={over:null as number|null,under:null as number|null};
 for(const m of book.markets??[]){
  const key=String(m.key??"");
  const rawOutcomes=Array.isArray(m.outcomes)?m.outcomes:[];
  if(key==="h2h"){
   for(const o of rawOutcomes){
    if(norm(o.name)===norm(book.__home))ml.home=validPrice(o.price);
    else if(norm(o.name)===norm(book.__away))ml.away=validPrice(o.price);
    else if(/^draw$|^empate$/.test(norm(o.name)))ml.draw=validPrice(o.price);
   }
  }
  if(key==="totals"||key==="alternate_totals"){
   for(const o of rawOutcomes){
    if(Number(o.point)===2.5&&/^over$/.test(norm(o.name)))totals25.over=validPrice(o.price);
    if(Number(o.point)===2.5&&/^under$/.test(norm(o.name)))totals25.under=validPrice(o.price);
   }
   // Odds API puede devolver varias líneas (1.5, 2.5, 3.5, 4.5...)
   // dentro de un único mercado. Separarlas conserva la línea exacta
   // y permite que CANCHA contraste cada apuesta IA con su cuota real.
   const groups=new Map<string,{point:number|null;outcomes:Outcome[]}>();
   rawOutcomes.forEach((o:any,i:number)=>{
    const point=Number(o.point);
    const handicap=Number.isFinite(point)?point:null;
    const groupKey=handicap===null?"sin-linea":String(handicap);
    if(!groups.has(groupKey))groups.set(groupKey,{point:handicap,outcomes:[]});
    groups.get(groupKey)!.outcomes.push({
     outcomeId:String(i),outcomeName:String(o.name??""),
     playerId:"0",playerName:typeof o.description==="string"?o.description:null,
     price:validPrice(o.price),active:validPrice(o.price)!==null,
     changedAt:m.last_update??book.last_update??null
    });
   });
   for(const group of groups.values()){
    if(!group.outcomes.length)continue;
    markets.push({
     marketId:key+(group.point===null?"":"_"+String(group.point)),
     marketName:"Total de goles",marketType:key,period:"full_time",
     handicap:group.point,playerProp:false,provider:PROVIDER,
     outcomes:group.outcomes
    });
   }
   continue;
  }
  const outcomes:Outcome[]=rawOutcomes.map((o:any,i:number)=>({
   outcomeId:String(i),outcomeName:String(o.name??""),
   playerId:"0",playerName:typeof o.description==="string"?o.description:null,
   price:validPrice(o.price),active:validPrice(o.price)!==null,
   changedAt:m.last_update??book.last_update??null
  }));
  if(key==="double_chance"){
   for(const o of outcomes){
    const n=norm(o.outcomeName);
    if(/home.*draw|draw.*home|local.*empate/.test(n))o.outcomeName="1X";
    else if(/draw.*away|away.*draw|empate.*visitante/.test(n))o.outcomeName="X2";
    else if(/home.*away|away.*home|local.*visitante/.test(n))o.outcomeName="12";
   }
  }
  const marketName=key==="h2h"?"Resultado 1X2":key==="h2h_lay"?"Resultado 1X2 · Lay (intercambio)":key==="double_chance"?"Doble oportunidad":key;
  markets.push({
   marketId:key,marketName,marketType:key,period:"full_time",
   handicap:null,playerProp:false,provider:PROVIDER,outcomes
  });
 }
 return {ml,totals25,btts:{yes:null,no:null},updatedAt:book.last_update??null,capturedAt,markets};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:CORS});
 if(req.method!=="POST")return response({status:"method_not_allowed"},405);
 if(!isAllowed(req))return response({status:"unauthorized"},401);
 const apiKey=Deno.env.get("THE_ODDS_API_KEY");
 const capturedAt=new Date().toISOString();
 if(!apiKey)return response({status:"not_configured",source:PROVIDER,message:"Falta THE_ODDS_API_KEY en los secretos de Supabase.",matches:[]},503);
 let payload:any;try{payload=await req.json();}catch{return response({status:"invalid_json"},400);}
 const input:Match[]=Array.isArray(payload?.matches)?payload.matches.slice(0,30):[];
 const force=payload?.force===true;
 const matches=input.filter(m=>Number.isSafeInteger(Number(m?.id))&&m.home&&m.away&&Number.isFinite(Date.parse(m.kickoff)));
 if(!matches.length)return response({status:"ok",source:PROVIDER,capturedAt,matches:[],diagnostics:{sportsQueried:0,matchedMatches:0,verifiedQuotes:0}});
 try{
  const sports=[...new Set(matches.map(m=>SPORTS[String(m.competitionId??"")]).filter(Boolean))];
  const bySport=new Map<string,any>();
  const quota:any[]=[];
  for(const sport of sports){
   const data=await fetchOdds(sport,apiKey,force);bySport.set(sport,data);
   quota.push({sport,remaining:data.remaining,used:data.used,lastCost:data.last});
  }
  const result:any[]=[];
  for(const m of matches){
   const sport=SPORTS[String(m.competitionId??"")];
   if(!sport){result.push({id:m.id,home:m.home,away:m.away,kickoff:m.kickoff,matched:false,reason:"competition_not_mapped",bookmakers:{}});continue;}
   const feed=bySport.get(sport);
   const event=matchEvent(m,feed?.events??[]);
   if(!event){result.push({id:m.id,home:m.home,away:m.away,kickoff:m.kickoff,matched:false,bookmakers:{}});continue;}
   const books:any={};
   for(const b of event.bookmakers??[]){
    const label=String(b.title??b.key??"");
    let target:string|null=null;
    if(/betfair/i.test(label+" "+b.key))target="Betfair";
    if(/bet365/i.test(label+" "+b.key))target="Bet365";
    if(!target)continue;
    books[target]=normalizeBook({...b,__home:event.home_team,__away:event.away_team},capturedAt);
   }
   // Proteger el plan gratuito: como máximo 8 eventos por lote y caché de 12 horas.
   if(result.length<8){
    try{
     const cachedDetail=detailCache.get(String(event.id));
     let detailBooks=cachedDetail&&Date.now()-cachedDetail.at<12*60*60*1000?cachedDetail.bookmakers:null;
     if(!detailBooks){
      const detailUrl=new URL(API+"/sports/"+encodeURIComponent(sport)+"/events/"+encodeURIComponent(String(event.id))+"/odds");
      detailUrl.searchParams.set("apiKey",apiKey);detailUrl.searchParams.set("regions","eu");
      detailUrl.searchParams.set("markets","alternate_totals,double_chance");detailUrl.searchParams.set("oddsFormat","decimal");
      const detailRes=await fetch(detailUrl,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
      const detailRaw=await detailRes.text();let detail:any=null;try{detail=detailRaw?JSON.parse(detailRaw):null;}catch{}
      if(detailRes.ok){detailBooks=detail?.bookmakers??[];detailCache.set(String(event.id),{at:Date.now(),bookmakers:detailBooks});}
      else console.warn("The Odds API event markets unavailable",detailRes.status,String(detail?.message??detail?.error??"").slice(0,120));
     }
     for(const b of detailBooks??[]){
      const label=String(b.title??b.key??"");
      let target:string|null=null;
      if(/betfair/i.test(label+" "+b.key))target="Betfair";
      if(/bet365/i.test(label+" "+b.key))target="Bet365";
      if(!target)continue;
      const extra=normalizeBook({...b,__home:event.home_team,__away:event.away_team},capturedAt);
      const current=books[target]??{ml:{home:null,draw:null,away:null},totals25:{over:null,under:null},btts:{yes:null,no:null},markets:[],capturedAt};
      current.markets=[...(current.markets??[]),...(extra.markets??[])];
      books[target]=current;
     }
    }catch(detailError){console.warn("The Odds API additional markets request failed",String(detailError));}
   }
   result.push({id:m.id,home:m.home,away:m.away,kickoff:m.kickoff,matched:true,providerEventId:event.id,bookmakers:books});
  }
  const rows:any[]=[];
  for(const m of result)for(const [house,book] of Object.entries(m.bookmakers??{}) as Array<[string,any]>)
   for(const market of book.markets??[])for(const outcome of market.outcomes??[])
    if(outcome.active&&outcome.price>1)rows.push({partido_id:Number(m.id),casa_apuestas:house,mercado:market.marketName+(market.handicap!=null?" ("+market.handicap+")":""),seleccion:outcome.outcomeName+(outcome.playerName?" · "+outcome.playerName:""),cuota:outcome.price,proveedor:PROVIDER,hora_captura:outcome.changedAt??capturedAt});
  let stored=false;
  if(rows.length){
   const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
   if(url&&service){const save=await fetch(url.replace(/\/$/,"")+"/rest/v1/cuotas_mercado",{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify(rows)});stored=save.ok;if(!save.ok)console.error("No se guardaron cuotas The Odds API",save.status,(await save.text()).slice(0,250));}
  }
  return response({status:"ok",source:PROVIDER,capturedAt,stored,diagnostics:{sportsQueried:sports.length,matchedMatches:result.filter(x=>x.matched).length,verifiedQuotes:rows.length,quota,bookmakers:[...new Set(result.flatMap(x=>Object.keys(x.bookmakers??{})))]},matches:result});
 }catch(error){console.error("sync-the-odds-api",error);return response({status:"provider_error",source:PROVIDER,capturedAt,message:error instanceof Error?error.message:"Error consultando The Odds API.",matches:[]},502);}
});

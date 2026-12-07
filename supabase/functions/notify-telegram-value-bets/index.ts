import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TELEGRAM_BOT_TOKEN = (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim().replace(/^["']|["']$/g, "");
const DEFAULT_CHAT_ID = (Deno.env.get("TELEGRAM_CHAT_ID") ?? "").trim().replace(/^["']|["']$/g, "");
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

type QuoteRow = {
  partido_id: number;
  casa_apuestas: string | null;
  mercado: string | null;
  seleccion: string | null;
  cuota: number | null;
  hora_captura: string | null;
};

type ValueSignal = {
  matchId: number;
  home: string;
  away: string;
  kickoffAt: string;
  outcome: string;
  label: string;
  bookmaker: string;
  odds: number;
  fairOdds: number;
  fairPct: number;
  modelPct: number;
  edgePct: number;
  stakePct: number;
  hasPinnacle: boolean;
};

const LABELS: Record<string, string> = {
  "1": "Gana Local (1)",
  "X": "Empate (X)",
  "2": "Gana Visitante (2)",
  "OVER_2_5": "Más de 2,5 goles",
  "UNDER_2_5": "Menos de 2,5 goles",
  "BTTS_YES": "Ambos marcan: SÍ",
  "BTTS_NO": "Ambos marcan: NO",
};

function escHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function removeOverround(oddsList: number[]): number[] | null {
  if (!oddsList.length || oddsList.some((o) => !Number.isFinite(o) || o <= 1.0)) return null;
  const inv = oddsList.map((o) => 1 / o);
  const sum = inv.reduce((a, b) => a + b, 0);
  return sum > 0 ? inv.map((x) => x / sum) : null;
}

function quarterKelly(pModel: number, odds: number, maxPct = 3.0): number {
  if (!Number.isFinite(pModel) || !Number.isFinite(odds) || odds <= 1.0 || pModel <= 0 || pModel >= 1) {
    return 0;
  }
  const b = odds - 1;
  const fFull = Math.max(0, (pModel * b - (1 - pModel)) / b);
  return Math.min(maxPct, Math.max(0, Math.round(fFull * 0.25 * 10000) / 100));
}

function norm(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function classifyQuote(q: QuoteRow): { market: string; outcome: string } | null {
  const m = norm(q.mercado);
  const s = norm(q.seleccion);
  if (m.includes("1x2") || m.includes("h2h") || m.includes("winner")) {
    if (s === "1" || s === "home" || s === "local") return { market: "1X2", outcome: "1" };
    if (s === "x" || s === "draw" || s === "empate") return { market: "1X2", outcome: "X" };
    if (s === "2" || s === "away" || s === "visitante") return { market: "1X2", outcome: "2" };
  }
  if (m.includes("2.5") || m.includes("total") || m.includes("goals") || m.includes("goles")) {
    if (s.startsWith("over") || s.startsWith("mas")) return { market: "OU_2_5", outcome: "OVER_2_5" };
    if (s.startsWith("under") || s.startsWith("menos")) return { market: "OU_2_5", outcome: "UNDER_2_5" };
  }
  if (m.includes("btts") || m.includes("both_teams") || m.includes("ambos")) {
    if (s === "yes" || s === "si" || s === "sí") return { market: "BTTS", outcome: "BTTS_YES" };
    if (s === "no") return { market: "BTTS", outcome: "BTTS_NO" };
  }
  return null;
}

const REQ_OUTCOMES: Record<string, string[]> = {
  "1X2": ["1", "X", "2"],
  "OU_2_5": ["OVER_2_5", "UNDER_2_5"],
  "BTTS": ["BTTS_YES", "BTTS_NO"],
};

function computeDeViggedMap(quotes: QuoteRow[]): Map<string, { odds: number; fairProb: number }> {
  const latest = new Map<string, { q: QuoteRow; market: string; outcome: string }>();
  for (const q of quotes) {
    const c = Number(q.cuota);
    if (!(c > 1.0)) continue;
    const cls = classifyQuote(q);
    if (!cls) continue;
    const key = `${cls.market}|${cls.outcome}`;
    const prev = latest.get(key);
    const ts = q.hora_captura ? Date.parse(q.hora_captura) : 0;
    const prevTs = prev?.q.hora_captura ? Date.parse(prev.q.hora_captura) : -1;
    if (!prev || ts >= prevTs) {
      latest.set(key, { q, ...cls });
    }
  }

  const byMarket = new Map<string, Map<string, number>>();
  for (const item of latest.values()) {
    if (!byMarket.has(item.market)) byMarket.set(item.market, new Map());
    byMarket.get(item.market)!.set(item.outcome, Number(item.q.cuota));
  }

  const res = new Map<string, { odds: number; fairProb: number }>();
  for (const [market, outMap] of byMarket.entries()) {
    const req = REQ_OUTCOMES[market];
    if (!req || !req.every((o) => outMap.has(o))) continue;
    const oddsArr = req.map((o) => outMap.get(o)!);
    const fairArr = removeOverround(oddsArr);
    if (!fairArr) continue;
    req.forEach((o, i) => {
      res.set(o, { odds: oddsArr[i], fairProb: fairArr[i] });
    });
  }
  return res;
}

function formatMadridDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

async function sendTelegramMessage(chatId: string, text: string) {
  if (!TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN no configurado.");
  const resp = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(`Telegram error (${resp.status}): ${data?.description ?? "rechazado"}`);
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const authHeader = req.headers.get("authorization") ?? "";
    const cronHeader = req.headers.get("x-cron-secret") ?? body?.secret ?? "";

    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
    const candidateKey = bearerToken || apiKeyHeader;

    let isServiceRole = Boolean(
      SUPABASE_SERVICE_ROLE_KEY &&
      (candidateKey === SUPABASE_SERVICE_ROLE_KEY || candidateKey.startsWith("sb_secret_"))
    );

    if (!isServiceRole && candidateKey.split(".").length === 3) {
      try {
        const payloadB64 = candidateKey.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const claims = JSON.parse(atob(payloadB64));
        if (claims?.role === "service_role" && SUPABASE_URL) {
          const probe = await fetch(`${SUPABASE_URL}/rest/v1/`, {
            headers: { apikey: candidateKey, Authorization: `Bearer ${candidateKey}` },
          });
          isServiceRole = probe.ok;
        }
      } catch (_) {}
    }

    const isCronValid = Boolean(CRON_SECRET && cronHeader === CRON_SECRET);

    if (!isServiceRole && !isCronValid) {
      return new Response(JSON.stringify({ error: "No autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const minEdgePct = Number(body?.min_edge_pct ?? 5.0);
    const minEdge = minEdgePct / 100;
    const minOdds = Number(body?.min_odds ?? 1.45);
    const maxOdds = Number(body?.max_odds ?? 5.0);
    const hoursAhead = Number(body?.hours_ahead ?? 168);
    const requirePinnacle = Boolean(body?.require_pinnacle ?? false);
    const dryRun = Boolean(body?.dry_run ?? false);
    const targetChatId = String(body?.chat_id ?? DEFAULT_CHAT_ID).trim();

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const nowIso = new Date().toISOString();
    const untilIso = new Date(Date.now() + hoursAhead * 3600 * 1000).toISOString();

    const { data: snapshots, error: snapErr } = await admin
      .from("cancha_prediction_snapshots")
      .select("match_id, competition_id, kickoff_at, home_team, away_team, prediction_payload")
      .eq("status", "PENDING")
      .gt("kickoff_at", nowIso)
      .lte("kickoff_at", untilIso)
      .order("kickoff_at", { ascending: true })
      .limit(200);

    if (snapErr) throw snapErr;
    if (!snapshots || !snapshots.length) {
      return new Response(
        JSON.stringify({ ok: true, sent: false, reason: "Sin snapshots PENDING en la ventana", signals: [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const matchIds = snapshots.map((s) => Number(s.match_id)).filter(Number.isFinite);
    const { data: qRows, error: qErr } = await admin
      .from("cuotas_mercado")
      .select("partido_id, casa_apuestas, mercado, seleccion, cuota, hora_captura")
      .in("partido_id", matchIds)
      .order("hora_captura", { ascending: false })
      .limit(4000);

    if (qErr) throw qErr;

    const quotesByMatch = new Map<number, QuoteRow[]>();
    for (const q of (qRows ?? []) as QuoteRow[]) {
      const pid = Number(q.partido_id);
      if (!quotesByMatch.has(pid)) quotesByMatch.set(pid, []);
      quotesByMatch.get(pid)!.push(q);
    }

    const signals: ValueSignal[] = [];

    for (const snap of snapshots) {
      const pid = Number(snap.match_id);
      const mQuotes = quotesByMatch.get(pid) ?? [];
      if (!mQuotes.length) continue;

      const metrics = snap.prediction_payload?.metrics ?? {};
      const probs: Record<string, number> = {
        "1": Number(metrics.home_win_pct ?? 0) / 100,
        "X": Number(metrics.draw_pct ?? 0) / 100,
        "2": Number(metrics.away_win_pct ?? 0) / 100,
        "OVER_2_5": Number(metrics.over_2_5_pct ?? 0) / 100,
        "UNDER_2_5": 1 - Number(metrics.over_2_5_pct ?? 0) / 100,
        "BTTS_YES": Number(metrics.btts_pct ?? 0) / 100,
        "BTTS_NO": 1 - Number(metrics.btts_pct ?? 0) / 100,
      };

      const byBookmaker = new Map<string, QuoteRow[]>();
      for (const q of mQuotes) {
        const bm = String(q.casa_apuestas ?? "Mercado").trim();
        if (!byBookmaker.has(bm)) byBookmaker.set(bm, []);
        byBookmaker.get(bm)!.push(q);
      }

      const deViggedByBm = new Map<string, Map<string, { odds: number; fairProb: number }>>();
      let pinMap: Map<string, { odds: number; fairProb: number }> | null = null;

      for (const [bm, rows] of byBookmaker.entries()) {
        const dv = computeDeViggedMap(rows);
        deViggedByBm.set(bm, dv);
        if (bm.toLowerCase().includes("pinnacle")) {
          pinMap = dv;
        }
      }

      if (requirePinnacle && !pinMap) continue;

      for (const outcome of Object.keys(LABELS)) {
        const pMod = probs[outcome];
        if (!(pMod > 0 && pMod < 1)) continue;

        let bestOffer: { bookmaker: string; odds: number; ownFair: number } | null = null;
        for (const [bm, dv] of deViggedByBm.entries()) {
          const item = dv.get(outcome);
          if (!item || item.odds < minOdds || item.odds > maxOdds) continue;
          if (!bestOffer || item.odds > bestOffer.odds) {
            bestOffer = { bookmaker: bm, odds: item.odds, ownFair: item.fairProb };
          }
        }
        if (!bestOffer) continue;

        const pinItem = pinMap?.get(outcome) ?? null;
        if (requirePinnacle && !pinItem) continue;

        const fairProb = pinItem ? pinItem.fairProb : bestOffer.ownFair;
        const edge = pMod - fairProb;
        if (edge < minEdge) continue;

        const stakePct = quarterKelly(pMod, bestOffer.odds, 3.0);
        if (stakePct <= 0) continue;

        signals.push({
          matchId: pid,
          home: snap.home_team,
          away: snap.away_team,
          kickoffAt: snap.kickoff_at,
          outcome,
          label: LABELS[outcome],
          bookmaker: bestOffer.bookmaker,
          odds: bestOffer.odds,
          fairOdds: 1 / fairProb,
          fairPct: Math.round(fairProb * 1000) / 10,
          modelPct: Math.round(pMod * 1000) / 10,
          edgePct: Math.round(edge * 1000) / 10,
          stakePct,
          hasPinnacle: Boolean(pinItem),
        });
      }
    }

    signals.sort((a, b) => b.edgePct - a.edgePct);

    if (!signals.length) {
      return new Response(
        JSON.stringify({ ok: true, sent: false, reason: `Ninguna señal supera +${minEdgePct}% de edge`, signals: [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const topSignals = signals.slice(0, 8);
    const matchCounts = new Map<number, number>();
    for (const s of topSignals) {
      matchCounts.set(s.matchId, (matchCounts.get(s.matchId) ?? 0) + 1);
    }

    const lines = [
      `⚡ <b>OPORTUNIDADES DE VALOR · CANCHA</b>`,
      `<i>Solo avisos con al menos +${minEdgePct.toFixed(1)}% de ventaja sobre el mercado</i>`,
      ``,
    ];

    topSignals.forEach((s, idx) => {
      const minProfitableOdds = 100 / s.modelPct;
      const eurosPer1000 = (s.stakePct * 10).toFixed(2).replace(".", ",");
      const refTag = s.hasPinnacle ? " · ref. Pinnacle" : "";
      const sameMatchNote = (matchCounts.get(s.matchId) ?? 0) > 1
        ? `\n• ⚠️ <i>Hay varias señales en este partido: reparte el stake entre ellas.</i>`
        : "";

      lines.push(
        `<b>${idx + 1}. ${escHtml(s.home)} vs ${escHtml(s.away)}</b> (${formatMadridDate(s.kickoffAt)})`,
        `• Qué apostar: <b>${escHtml(s.label)}</b>`,
        `• Mejor cuota: <b>${escHtml(s.bookmaker)} @ ${s.odds.toFixed(2)}</b> (entrar solo si paga ≥ <b>${minProfitableOdds.toFixed(2)}</b>)`,
        `• Por qué hay valor: Mercado <b>${s.fairPct.toFixed(1)}%</b> vs Tu modelo <b>${s.modelPct.toFixed(1)}%</b> → <b>+${s.edgePct.toFixed(1)}% a tu favor</b>${refTag}`,
        `• Cuánto apostar: <b>${s.stakePct.toFixed(2)}%</b> de tu saldo (<b>${eurosPer1000} €</b> por cada 1.000 €)${sameMatchNote}`,
        ``
      );
    });

    lines.push(`📊 <a href="https://apuestas-europeas.vercel.app">Ver todas las cuotas en CANCHA</a>`);
    const messageText = lines.join("\n");

    if (dryRun) {
      return new Response(
        JSON.stringify({ ok: true, dry_run: true, count: topSignals.length, signals: topSignals, preview: messageText }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (!targetChatId) {
      return new Response(
        JSON.stringify({ error: "Falta TELEGRAM_CHAT_ID o chat_id en el body", signals: topSignals }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const tgResult = await sendTelegramMessage(targetChatId, messageText);

    return new Response(
      JSON.stringify({ ok: true, sent: true, count: topSignals.length, signals: topSignals, telegram_message_id: tgResult?.result?.message_id }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("notify-telegram-value-bets error:", err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
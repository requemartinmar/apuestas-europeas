import { createClient } from "npm:@supabase/supabase-js@2";
import { planCaptures, type Candidate, type LogInfo, type Planned } from "./planner.ts";

const env = (name: string) => Deno.env.get(name)?.trim() ?? "";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const PROVIDER_CALL_TIMEOUT_MS = 140_000;
const LOG_CHUNK = 50;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ error: "missing_supabase_env" }, 500);
  const db = createClient(url, key, { auth: { persistSession: false } });

  const secret = req.headers.get("x-sync-secret")?.trim() ?? "";
  if (!secret) return json({ error: "unauthorized" }, 401);
  const auth = await db.rpc("can_run_odds_sync", { p_secret: secret });
  if (auth.error || auth.data !== true) return json({ error: "unauthorized" }, 401);

  const started = new Date();
  const run: Record<string, unknown> = {
    started_at: started.toISOString(),
    candidatos: 0,
    seleccionados: 0,
    cierre: 0,
    emparejados: 0,
    parcial: false,
  };
  let runId: number | null = null;
  const finish = async (extra: Record<string, unknown>) => {
    Object.assign(run, extra, { finished_at: new Date().toISOString() });
    try {
      if (runId !== null) await db.from("odds_capture_runs").update(run).eq("id", runId);
      else await db.from("odds_capture_runs").insert(run);
    } catch (e) {
      console.error("odds_capture_runs_write_failed", e instanceof Error ? e.message : String(e));
    }
  };

  try {
    const ins = await db.from("odds_capture_runs").insert({ started_at: run.started_at }).select("id").single();
    if (!ins.error && ins.data) runId = Number(ins.data.id);

    const now = Date.now();
    const { data: matches, error: matchError } = await db
      .from("partidos")
      .select(
        "id,fecha_utc,equipo_local:equipos!partidos_equipo_local_id_fkey(nombre),equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre)",
      )
      .eq("estado", "SCHEDULED")
      .gt("fecha_utc", new Date(now).toISOString())
      .lt("fecha_utc", new Date(now + 168 * 3600_000).toISOString())
      .order("fecha_utc", { ascending: true })
      .limit(500);
    if (matchError) throw new Error("partidos: " + matchError.message);

    const cands: Candidate[] = (matches ?? []).flatMap((m: any) => {
      const home = m.equipo_local?.nombre;
      const away = m.equipo_visitante?.nombre;
      return home && away && m.fecha_utc
        ? [{ id: Number(m.id), kickoff: String(m.fecha_utc), home: String(home), away: String(away) }]
        : [];
    });

    const logs = new Map<number, LogInfo>();
    for (const part of chunks(cands.map((c) => c.id), LOG_CHUNK)) {
      const { data, error } = await db
        .from("odds_capture_log")
        .select("partido_id,captured_at,matched")
        .in("partido_id", part)
        .order("captured_at", { ascending: false })
        .limit(1000);
      if (error) throw new Error("odds_capture_log: " + error.message);
      const seen = new Map<number, { streakOpen: boolean }>();
      for (const row of (data ?? []) as any[]) {
        const id = Number(row.partido_id);
        const info = logs.get(id) ?? { lastAt: String(row.captured_at), unmatchedStreak: 0 };
        const st = seen.get(id) ?? { streakOpen: true };
        if (st.streakOpen && row.matched === false) info.unmatchedStreak++;
        else st.streakOpen = false;
        logs.set(id, info);
        seen.set(id, st);
      }
    }

    const plan = planCaptures(cands, logs, now);
    run.candidatos = cands.length;
    run.seleccionados = plan.selected.length;
    run.cierre = plan.selected.filter((p) => p.fase === "cierre").length;
    if (!plan.selected.length) {
      await finish({ detenido: null });
      return json({ ok: true, seleccionados: 0, omitidos: plan.omitidos, nota: "Nada que capturar." });
    }

    let status = 0;
    let body: any = null;
    try {
      const res = await fetch(url.replace(/\/+$/, "") + "/functions/v1/sync-bookmaker-odds", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-sync-secret": secret,
          apikey: key,
          Authorization: "Bearer " + key,
        },
        body: JSON.stringify({
          force: true,
          matches: plan.selected.map((p: Planned) => ({ id: p.id, home: p.home, away: p.away, kickoff: p.kickoff })),
        }),
        signal: AbortSignal.timeout(PROVIDER_CALL_TIMEOUT_MS),
      });
      status = res.status;
      body = await res.json().catch(() => null);
    } catch (e) {
      await finish({ detenido: "sin_respuesta", error: e instanceof Error ? e.message.slice(0, 300) : String(e) });
      return json({ ok: false, detenido: "sin_respuesta" }, 502);
    }

    if (status === 429 || body?.status === "rate_limited") {
      await finish({ detenido: "rate_limited" });
      return json({ ok: true, detenido: "rate_limited", seleccionados: plan.selected.length });
    }
    if (
      status === 503 ||
      status === 401 ||
      body?.status === "unavailable" ||
      body?.status === "not_configured" ||
      body?.status === "unauthorized"
    ) {
      await finish({
        detenido: String(body?.status ?? "http_" + status),
        error: String(body?.message ?? "").slice(0, 300),
      });
      return json({ ok: false, detenido: body?.status ?? "http_" + status }, 502);
    }
    if (body?.status !== "ok") {
      await finish({ detenido: "provider_error", error: String(body?.message ?? "respuesta no válida").slice(0, 300) });
      return json({ ok: false, detenido: "provider_error" }, 502);
    }

    const returned = new Map<number, boolean>((body.matches ?? []).map((m: any) => [Number(m.id), m.matched === true]));
    const bookErrors = body.diagnostics?.bookmakerErrors ?? {};
    const partial = Object.keys(bookErrors).length > 0;
    const capturedAt = new Date().toISOString();
    const logRows = plan.selected.map((p: Planned) => ({
      run_id: runId,
      partido_id: p.id,
      captured_at: capturedAt,
      fase: p.fase,
      matched: returned.get(p.id) === true,
      parcial: partial,
    }));
    const { error: logError } = await db.from("odds_capture_log").insert(logRows);
    if (logError) console.error("odds_capture_log_insert_failed", logError.message);

    const matched = logRows.filter((r) => r.matched).length;
    await finish({
      emparejados: matched,
      filas_guardadas: Number(body.diagnostics?.verifiedQuotes ?? 0),
      parcial: partial,
      detenido: null,
    });
    return json({
      ok: true,
      seleccionados: plan.selected.length,
      cierre: run.cierre,
      emparejados: matched,
      guardadas: body.stored === true,
      filas: body.diagnostics?.verifiedQuotes ?? null,
      parcial: partial,
      errores_casas: partial ? bookErrors : undefined,
      omitidos: plan.omitidos,
    });
  } catch (error) {
    console.error("capture_odds_cron_failed", error instanceof Error ? error.message : String(error));
    await finish({ detenido: "error", error: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    return json({ ok: false, error: "capture_failed" }, 500);
  }
});

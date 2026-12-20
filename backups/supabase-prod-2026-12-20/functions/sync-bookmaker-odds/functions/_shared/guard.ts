// Utilidades de protección compartidas por las Edge Functions.

const encoder = new TextEncoder();

/** Comparación en tiempo constante. Devuelve false si falta alguno de los dos valores. */
export function timingSafeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export type QuotaResult = { ok: true } | { ok: false; status: number; reason: string };

/**
 * Cuota GLOBAL compartida entre todas las instancias (se guarda en Postgres).
 * Falla cerrado: si no se puede comprobar la cuota, no se llama al proveedor.
 */
export async function consumeGlobalQuota(bucket: string, limit: number, windowSeconds: number): Promise<QuotaResult> {
  const url = Deno.env.get("SUPABASE_URL")?.trim();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !key) return { ok: false, status: 503, reason: "quota_not_configured" };
  try {
    const res = await fetch(`${url}/rest/v1/rpc/consume_rate_limit`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, status: 503, reason: "quota_check_failed" };
    const allowed = await res.json();
    return allowed === true ? { ok: true } : { ok: false, status: 429, reason: "global_rate_limited" };
  } catch {
    return { ok: false, status: 503, reason: "quota_check_failed" };
  }
}

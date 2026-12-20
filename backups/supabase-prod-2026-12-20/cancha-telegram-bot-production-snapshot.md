# Supabase production snapshot — cancha-telegram-bot v9
Captured: 2026-12-20
Project: ieqwkcznmbvewtavbpbn
SHA256: a56b3be4c95f0977e839b4eef73d4d7d3e7b98c2bedd6c815ad6dc885f6e8e7f
verify_jwt: false



===== FILE: index.ts =====

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("OK", { status: 200 });
  }

  const target = "https://ieqwkcznmbvewtavbpbn.supabase.co/functions/v1/quant-telegram";
  const headers = new Headers();
  headers.set("content-type", req.headers.get("content-type") ?? "application/json");
  const telegramSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (telegramSecret) headers.set("x-telegram-bot-api-secret-token", telegramSecret);
  const cronSecret = req.headers.get("x-cron-secret");
  if (cronSecret) headers.set("x-cron-secret", cronSecret);

  try {
    const response = await fetch(target, {
      method: "POST",
      headers,
      body: await req.arrayBuffer(),
      signal: AbortSignal.timeout(25000),
    });
    const body = await response.arrayBuffer();
    return new Response(body, {
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    console.error("telegram_forward_failed", error instanceof Error ? error.message : String(error));
    return new Response(JSON.stringify({ ok: false, error: "No se pudo reenviar la actualización a quant-telegram" }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
});
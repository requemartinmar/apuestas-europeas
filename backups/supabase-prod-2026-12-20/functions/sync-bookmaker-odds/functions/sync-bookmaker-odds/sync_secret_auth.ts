import { timingSafeEqual } from "../_shared/guard.ts";

export function isAuthorizedSyncSecret(req: Request): boolean {
  const syncSecret = Deno.env.get("SYNC_FUNCTION_SECRET")?.trim();
  const headerSecret = req.headers.get("x-sync-secret")?.trim() ?? "";
  return Boolean(syncSecret && headerSecret && timingSafeEqual(headerSecret, syncSecret));
}

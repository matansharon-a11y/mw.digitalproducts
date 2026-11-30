// ============================================================================
// Meta Conversions API: the Purchase event from the server (Matan, 30 Nov 2026). The browser's Meta Pixel sends
// Purchase on the thank-you page; this sends the same purchase from the payment webhook, so it still counts when the
// browser blocks the pixel or the buyer never reaches the thank-you page. Both carry one event id (the cart's "eid"),
// so Meta counts the purchase once.
// Sent only when the buyer allowed Advertising cookies (the cart sends ads=1), never for test orders, and only when the
// function secret META_CAPI_TOKEN is set (Events Manager > dataset > Settings > Conversions API > Generate access
// token, saved as the GitHub secret META_CAPI_TOKEN; the deploy passes it on). Never throws: a failure here must never
// stop an order being fulfilled.
// ============================================================================
const PIXEL_ID = Deno.env.get("META_PIXEL_ID") || "1506012024515040";
const GRAPH = "https://graph.facebook.com/v21.0";

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type CapiPurchase = {
  orderId: string;            // the provider's order / payment id (fallback event id)
  email: string;
  country: string | null;
  totalCents: number;
  currency: string;
  createdAt: string;
  slugs: string[];
  testMode: boolean;
  custom: Record<string, string>;   // from the cart: ads, eid, fbp, fbc, user_id
};

export async function sendCapiPurchase(p: CapiPurchase): Promise<void> {
  try {
    const token = Deno.env.get("META_CAPI_TOKEN") ?? "";
    if (!token || p.testMode || p.custom.ads !== "1") return;
    const user: Record<string, unknown> = {};
    if (p.email) user.em = [await sha256(p.email.trim().toLowerCase())];
    if (/^[0-9a-f-]{36}$/i.test(p.custom.user_id ?? "")) user.external_id = [await sha256(p.custom.user_id)];
    if (p.country) user.country = [await sha256(p.country.trim().toLowerCase())];
    if (/^fb\.\d\.\d+\.[\w.-]+$/.test(p.custom.fbp ?? "")) user.fbp = p.custom.fbp;
    if (/^fb\.\d\.\d+\.[\w.-]+$/.test(p.custom.fbc ?? "")) user.fbc = p.custom.fbc;
    const t = Math.floor(new Date(p.createdAt).getTime() / 1000);
    const now = Math.floor(Date.now() / 1000);
    const site = (Deno.env.get("SITE_URL") || "https://shop.mw.photography").replace(/\/$/, "");
    const event = {
      event_name: "Purchase",
      event_time: Number.isFinite(t) && t <= now && t > now - 7 * 86400 ? t : now,
      event_id: /^[\w-]{8,64}$/.test(p.custom.eid ?? "") ? p.custom.eid : `order-${p.orderId}`,
      action_source: "website",
      event_source_url: `${site}/thank-you/`,
      user_data: user,
      custom_data: { value: Math.round(p.totalCents) / 100, currency: (p.currency || "USD").toUpperCase(),
        content_ids: p.slugs, content_type: "product", num_items: p.slugs.length, order_id: p.orderId },
    };
    const res = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [event] }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error(`Meta CAPI Purchase for ${p.orderId}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  } catch (e) {
    console.error(`Meta CAPI Purchase for ${p.orderId} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

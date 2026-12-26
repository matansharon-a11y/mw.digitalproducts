// ============================================================================
// hit: the shop's own visit counter (Jeinna, 26 Dec 2026). The page sends "view", "cart" (an Add to cart click) or
// "checkout" (the cart's Checkout click) with the page's path, the linking site and utm_source, and this adds one
// to the day's counters (record_visit). Nothing about the visitor is kept: no cookie, no IP, no id, so the Privacy
// page's "no analytics trackers" stays true. Bots are left out. Always answers 204: it must never get in the way.
// ============================================================================
import { admin, cors } from "../_shared/http.ts";

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|curl|wget|python|axios|scrapy|facebookexternalhit|whatsapp|telegram|embedly|claude|perplexity|ahrefs|semrush|playwright|puppeteer/i;
const EVENTS = new Set(["view", "cart", "checkout"]);
const SHOP = "shop.mw.photography";

function sourceOf(utm: string, ref: string): string {
  const u = utm.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
  if (u) return u;
  try {
    const h = new URL(ref).hostname.replace(/^www\./, "").toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 60);
    if (!h) return "direct";
    if (/(^|\.)google\./.test(h)) return "google";
    if (/instagram\.com$/.test(h)) return "instagram";
    if (/facebook\.com$|fb\.com$|fb\.me$/.test(h)) return "facebook";
    if (/youtube\.com$|youtu\.be$/.test(h)) return "youtube";
    if (/(^|\.)bing\.com$/.test(h)) return "bing";
    if (/^t\.co$|twitter\.com$|^x\.com$/.test(h)) return "x";
    return h;
  } catch { return "direct"; }
}

Deno.serve(async (req) => {
  const done = () => new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return done();
  try {
    const ua = req.headers.get("user-agent") ?? "";
    if (!ua || BOT.test(ua)) return done();
    const b = JSON.parse((await req.text()).slice(0, 2000));
    const event = String(b.e ?? "");
    if (!EVENTS.has(event)) return done();
    const path = String(b.p ?? "/").split("?")[0].split("#")[0].slice(0, 80);
    if (!/^\/[A-Za-z0-9\/._-]*$/.test(path) || path.startsWith("/admin")) return done();
    const ref = String(b.r ?? "").slice(0, 300);
    let inside = false;
    try { inside = new URL(ref).hostname === SHOP; } catch { /* no referrer: a visit from outside */ }
    const c = (req.headers.get("cf-ipcountry") ?? "").toUpperCase();
    const sent = String(b.c ?? "").toUpperCase();
    const country = /^[A-Z]{2}$/.test(c) && c !== "XX" && c !== "T1" ? c : /^[A-Z]{2}$/.test(sent) ? sent : "unknown";
    const device = /ipad|tablet|android(?!.*mobile)/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "phone" : "computer";
    const { error } = await admin().rpc("record_visit", {
      p_event: event, p_entry: !inside, p_path: path, p_source: sourceOf(String(b.s ?? ""), ref),
      p_country: country, p_device: device,
    });
    if (error) console.error("record_visit", error.message);
  } catch (err) { console.error("hit", err); }
  return done();
});

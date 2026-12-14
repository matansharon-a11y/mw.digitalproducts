// ============================================================================
// claim — the thank-you page's instant access after a guest checkout (Matan, 14 Dec 2026: "from the cart it made me
// sign up first, wait for email, then use a link… the email went to junk, then I already gave up").
// Checkout no longer needs an account. The checkout function puts a one-time code (metadata.claim, 32 random
// characters) on the Dodo payment and in the return address (/thank-you/?c=<code>); Dodo adds payment_id and status.
// The thank-you page sends both here:
//   1. Dodo is asked for the payment (live key first, then the test key): it must have succeeded, be under 24 hours
//      old and carry the same code (constant-time compare). The code only exists in the buyer's checkout tab and at Dodo.
//   2. The shop's order must be in (the webhook usually lands within seconds): until then { pending: true } and the page
//      asks again.
//   3. An email with no MWP account yet: the account is made for it, confirmed (paying from this tab with this code is
//      the proof), and the page is signed in with a one-time token (generateLink's hashed_token, used by verifyOtp in
//      the browser). Then the page offers to choose a password.
//      An email that already has an account is never signed in from here: { existing: true } and the page asks them to
//      sign in, as before. So paying with someone else's email never opens that person's account.
//   4. Each payment is claimed once (webhook_events "claim:<payment id>"); a reload then gets { existing: true }.
// Test payments sign in only when the order unlocked something (test orders unlock nothing except for the admin).
// ============================================================================
import { admin, cors, fail, json, safeEqual } from "../_shared/http.ts";

const API = (mode: "live" | "test") => (mode === "test" ? "https://test.dodopayments.com" : "https://live.dodopayments.com");
const KEY = (mode: "live" | "test") => {
  const main = Deno.env.get("DODO_API_KEY") ?? "", test = Deno.env.get("DODO_API_KEY_TEST") ?? "";
  return mode === "test" ? (test || (main.startsWith("dodo_test_") ? main : "")) : (main.startsWith("dodo_test_") ? "" : main);
};

// deno-lint-ignore no-explicit-any
async function payment(id: string): Promise<{ p: any; mode: "live" | "test" } | null> {
  for (const mode of ["live", "test"] as const) {
    const key = KEY(mode);
    if (!key) continue;
    try {
      const res = await fetch(`${API(mode)}/payments/${id}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
      if (res.ok) return { p: await res.json(), mode };
    } catch (err) { console.error("claim: dodo lookup", mode, err); }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return fail(req, "Method not allowed", 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* checked below */ }
  const pay = String(body.payment_id ?? "");
  const code = String(body.c ?? "");
  if (!/^pay_[A-Za-z0-9]{6,64}$/.test(pay) || !/^[A-Za-z0-9]{32}$/.test(code)) return fail(req, "Unknown payment.", 400);

  const found = await payment(pay);
  if (!found) return fail(req, "We couldn't find this payment.", 404);
  const p = found.p;
  if (!safeEqual(String(p?.metadata?.claim ?? ""), code)) return fail(req, "We couldn't find this payment.", 404);
  if (String(p?.status ?? "") !== "succeeded") return json(req, { pending: true, status: String(p?.status ?? "") });
  const created = Date.parse(String(p?.created_at ?? ""));
  if (!Number.isFinite(created) || Date.now() - created > 24 * 3600 * 1000) return json(req, { existing: true, email: "" });

  const db = admin();
  const { data: order } = await db.from("orders").select("id, customer_id, test_mode, customers(email)").eq("checkout_order_id", pay).maybeSingle();
  if (!order) return json(req, { pending: true });
  // deno-lint-ignore no-explicit-any
  const email = String((order as any).customers?.email ?? p?.customer?.email ?? "").trim().toLowerCase();
  if (!email) return json(req, { pending: true });

  // A test order unlocks nothing (except for the admin): nothing to sign in to
  if (order.test_mode) {
    const { count } = await db.from("entitlements").select("id", { count: "exact", head: true }).eq("order_id", order.id);
    if (!count) return json(req, { existing: true, email });
  }

  // once per payment
  const once = `claim:${pay}`;
  const { data: seen } = await db.from("webhook_events").select("event_id").eq("event_id", once).maybeSingle();
  if (seen) return json(req, { existing: true, email });

  // Already an account with this email? Never signed in from here.
  const { data: has } = await db.rpc("auth_user_exists", { p_email: email });
  if (has) {
    await db.from("webhook_events").insert({ event_id: once, provider: "claim", payload: { payment: pay } });
    return json(req, { existing: true, email });
  }

  const name = String(p?.customer?.name ?? "").trim().slice(0, 100);
  const { error: made } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { ...(name ? { name } : {}), source: "checkout" } });
  if (made) { console.error("claim: create user", made.message); return json(req, { existing: true, email }); }
  const { data: link, error: linkErr } = await db.auth.admin.generateLink({ type: "magiclink", email });
  const token = String(link?.properties?.hashed_token ?? "");
  if (linkErr || !token) { console.error("claim: link", linkErr?.message); return json(req, { existing: true, email, created: true }); }
  await db.from("webhook_events").insert({ event_id: once, provider: "claim", payload: { payment: pay } });
  return json(req, { token_hash: token, email, created: true });
});

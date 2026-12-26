// ============================================================================
// Data layer: one Supabase client, catalogue queries, Edge Function calls and
// formatting helpers. Pages import from here and never talk to Supabase directly.
// ============================================================================
import { createClient } from "../vendor/supabase-js-2.118.0.js";
import { CONFIG, FUNCTIONS_URL, IS_CONFIGURED } from "../config.js";

export const supabase = IS_CONFIGURED
  ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
    })
  : null;

export class ApiError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

function requireClient() {
  if (!supabase) {
    throw new ApiError("The shop is not connected yet. Add the Supabase URL and anon key in assets/js/config.js.");
  }
  return supabase;
}

// ---------------------------------------------------------------- formatting
export function money(cents, currency = "USD") {
  return new Intl.NumberFormat(CONFIG.LOCALE, {
    style: "currency", currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function shortDate(iso) {
  // Hebrew pages show Hebrew dates (everything on the Hebrew site is Hebrew)
  const loc = typeof document !== "undefined" && document.documentElement.lang === "he" ? "he-IL" : CONFIG.LOCALE;
  return new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

export function bytes(n) {
  if (!n) return "";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

/** Public URL of an image in the product-media bucket; resized by Supabase when IMAGE_TRANSFORMS is on (Pro plan). */
export function mediaUrl(path, { width } = {}) {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  const base = `${CONFIG.SUPABASE_URL}/storage/v1`;
  if (width && CONFIG.IMAGE_TRANSFORMS) {
    return `${base}/render/image/public/product-media/${encodeURI(path)}?width=${width}&quality=78`;
  }
  return `${base}/object/public/product-media/${encodeURI(path)}`;
}

/** Escape text before putting it into innerHTML. */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------------------------------------------------------------- catalogue
const PRODUCT_FIELDS =
  "id, slug, name, name_emphasis, tagline, description, badge, price_cents, compare_at_cents, currency, " +
  "category, item_count, includes, compatibility, checkout_url, version, cover_path, hover_path, is_featured, sort_order, created_at";

export async function listProducts({ featuredOnly = false } = {}) {
  let q = requireClient().from("products").select(PRODUCT_FIELDS).eq("is_active", true).order("sort_order");
  if (featuredOnly) q = q.eq("is_featured", true);
  const { data, error } = await q;
  if (error) throw new ApiError(error.message);
  return data;
}

export async function getProduct(slug) {
  const { data, error } = await requireClient()
    .from("products")
    .select(`${PRODUCT_FIELDS}, product_media(id, kind, pair_key, path, alt, caption, width, height, sort_order)`)
    .eq("slug", slug).eq("is_active", true).maybeSingle();
  if (error) throw new ApiError(error.message);
  if (data) data.product_media.sort((a, b) => a.sort_order - b.sort_order);
  return data;
}

/** Groups media into before/after pairs and gallery images. */
export function splitMedia(media = []) {
  const pairs = new Map();
  const gallery = [];
  for (const m of media) {
    if (m.kind === "gallery") { gallery.push(m); continue; }
    const key = m.pair_key || m.id;
    const pair = pairs.get(key) || {};
    pair[m.kind] = m;
    pairs.set(key, pair);
  }
  return { pairs: [...pairs.values()].filter((p) => p.before && p.after), gallery };
}

// ---------------------------------------------------------------- auth
export async function currentUser() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

/** The signed-in user from the session kept in this browser: no round trip to the server (it only goes out to renew an
 *  expired session). For speed only, as at checkout (16 Dec 2026): the functions check the session themselves. */
export async function sessionUser() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user ?? null;
}

export async function sendMagicLink(email, redirectPath = "/account/") {
  const { error } = await requireClient().auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: `${CONFIG.SITE_URL}${redirectPath}`, shouldCreateUser: true },
  });
  if (error) throw new ApiError(error.message, error.status);
}

// Accounts: email + password. New accounts confirm their email first (Supabase sends the link),
// so nobody can open an account on someone else's email. Passwords go straight to Supabase Auth.
const back = (path) => `${CONFIG.SITE_URL}${path}`;

export async function signInWithPassword(email, password) {
  const { data, error } = await requireClient().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new ApiError(error.message, error.status);
  return data;
}

// The visitor's country from their device's time zone (geo.js, loaded only when someone signs up)
async function visitorCountry() {
  try { return (await import("./geo.js")).visitorCountry(); } catch { return ""; }
}

/** Creates the account. Returns "signed-in", "confirm" (check your inbox) or "exists" (email already has an account). */
export async function signUpWithPassword(email, password, { name = "", redirectPath = "/account/" } = {}) {
  const country = await visitorCountry();   // shown in the admin (customers.signup_country)
  const { data, error } = await requireClient().auth.signUp({
    email: email.trim().toLowerCase(), password,
    // lang: the confirmation email comes in the language of the page they signed up on (supabase/templates)
    options: { emailRedirectTo: back(redirectPath), data: { ...(name ? { name } : {}), ...(country ? { country } : {}), lang: document.documentElement.lang === "he" ? "he" : "en" } },
  });
  if (error) {
    if (/already registered|already exists/i.test(error.message)) return "exists";
    throw new ApiError(error.message, error.status);
  }
  if (data.session) return "signed-in";
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return "exists";
  return "confirm";
}

export async function sendPasswordReset(email, redirectPath = "/account/?reset=1") {
  const { error } = await requireClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: back(redirectPath) });
  if (error) throw new ApiError(error.message, error.status);
}

export async function updatePassword(password) {
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw new ApiError(error.message, error.status);
}

// ---------------------------------------------------------------- My details
/** The signed-in customer's name, phone and address (also links the login to its customer record). */
export async function myProfile() {
  const { data, error } = await requireClient().rpc("my_profile");
  if (error) throw new ApiError(error.message);
  return data?.[0] ?? null;
}

export async function saveMyProfile(p) {
  const { error } = await requireClient().rpc("save_my_profile", {
    p_name: p.name, p_phone: p.phone, p_address_line1: p.address_line1, p_address_line2: p.address_line2,
    p_city: p.city, p_region: p.region, p_postal_code: p.postal_code, p_country: p.country,
  });
  if (error) throw new ApiError(error.message);
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut();
}

// ---------------------------------------------------------------- customer library
// Only the signed-in person's own products. The database also lets the admin read everyone's (for the admin page), so
// without this the admin's My downloads listed every customer's purchases and Download said "This pack isn't in your
// library" (Jeinna, 5 Nov 2026). Their own = the customer record linked to their login or on their confirmed email,
// the same rule get-download uses.
export async function myLibrary() {
  const db = requireClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return [];
  const email = String(user.email || "").toLowerCase();
  const { data: mine, error: cErr } = await db.from("customers").select("id")
    .or(`auth_user_id.eq.${user.id},email.eq."${email.replace(/["\\]/g, "")}"`);
  if (cErr) throw new ApiError(cErr.message);
  const ids = (mine || []).map((c) => c.id);
  if (!ids.length) return [];
  const { data, error } = await db
    .from("entitlements")
    .select("id, granted_at, revoked_at, view_only, online_only, guide_lang, products(slug, name, name_emphasis, category, cover_path, version, item_count)")
    .in("customer_id", ids)
    .is("revoked_at", null)
    .order("granted_at", { ascending: false });
  if (error) throw new ApiError(error.message);
  return data;
}

// The extra downloads (no storage path) and the video tutorials of the products the person owns.
export async function myExtras() {
  const db = requireClient();
  const [files, videos] = await Promise.all([
    db.rpc("my_extra_files"),
    db.from("product_tutorials").select("app, title, title_he, url, sort_order, products(slug)").order("sort_order"),
  ]);
  // before the database has these (or on any error) My downloads simply shows the main downloads
  return { files: files.error ? [] : files.data || [], videos: videos.error ? [] : videos.data || [] };
}

// The signed-in person's orders (newest first): number, date, total, status and what each bought. Only their own:
// my_orders() reads the login, never an id or email from here.
export async function myOrders() {
  const { data, error } = await requireClient().rpc("my_orders");
  if (error) throw new ApiError(error.message);
  return data || [];
}

// ---------------------------------------------------------------- Edge Functions
async function callFunction(name, body, { auth = false } = {}) {
  const headers = { "content-type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY };
  if (auth) {
    // auth "optional": the session when there is one, else the public key (guest checkout, 14 Dec 2026)
    // optional: a session check that doesn't answer in 5 seconds (seen in Safari, 14 Dec 2026) goes on as a guest
    const ask = requireClient().auth.getSession();
    const { data } = auth === "optional"
      ? await Promise.race([ask, new Promise((ok) => setTimeout(() => ok({ data: { session: null } }), 5000))])
      : await ask;
    if (!data.session && auth !== "optional") throw new ApiError("Please sign in first.", 401);
    headers.authorization = `Bearer ${data.session ? data.session.access_token : CONFIG.SUPABASE_ANON_KEY}`;
  } else {
    headers.authorization = `Bearer ${CONFIG.SUPABASE_ANON_KEY}`;
  }
  const res = await fetch(`${FUNCTIONS_URL}/${name}`, { method: "POST", headers, body: JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(payload.error || `Request failed (${res.status})`, res.status);
  return payload;
}

// lang: the Field Guides buyer's language choice ("en" or "he"), sent once with their first download
// file: one of the product's extra downloads (e.g. "lightroom-classic"); none = the main zip
export const requestDownload = (slug, lang, file) => callFunction("get-download", { slug, ...(lang ? { lang } : {}), ...(file ? { file } : {}) }, { auth: true });
export const panelDevices = () => callFunction("license", { action: "devices" }, { auth: true });
export const removePanelDevice = (device_id) => callFunction("license", { action: "remove", device_id }, { auth: true });
export const sendSupport = (form) => callFunction("support", form);
// ambassadors and testers, signed in: feedback to the team (monday Shop Feedback)
export const sendFeedback = (form) => callFunction("beta", { action: "feedback", ...form }, { auth: true });
export const betaApply = (form) => callFunction("beta", { action: "apply", ...form });
// after approval: the personal link from the welcome email (?accept=<token>)
export const betaAcceptInfo = (token) => callFunction("beta", { action: "accept_info", token });
export const betaAccept = (token, lang) => callFunction("beta", { action: "accept", token, agree: true, lang });
export const betaStatus = () => callFunction("beta", { action: "status" });
// The MWP Affiliate Program (supabase/functions/affiliate; the affiliate's own numbers come from my_affiliate())
export const affiliateInviteInfo = (token) => callFunction("affiliate", { action: "invite_info", token });
export const affiliateAccept = (token, lang) => callFunction("affiliate", { action: "accept", token, agree: true, lang });
export const affiliateAdmin = (action, o = {}) => callFunction("affiliate", { action, ...o }, { auth: true });
export async function myAffiliate() {
  const { data, error } = await supabase.rpc("my_affiliate");
  if (error) throw new ApiError(error.message);
  return data || null;
}
// The ambassador's signed-terms PDF: { url } when ready, { preparing } while it's being made (202).
// Written reviews (migration 20261226000002): only for products in the signed-in person's own downloads
export async function myReviews() {
  const { data, error } = await requireClient().rpc("my_reviews");
  if (error) throw new ApiError(error.message);
  return data || [];
}
export async function saveMyReview({ product, rating, body, show_name, lang }) {
  const { error } = await requireClient().rpc("save_my_review", { p_product: product, p_rating: rating, p_body: body, p_show_name: show_name, p_lang: lang });
  if (error) throw new ApiError(error.message);
}
export const signedTerms = (receipt) => callFunction("beta", { action: "signed_terms", ...(receipt ? { receipt } : {}) }, { auth: !receipt });
// The buyer's checkout, made by the shop in English (Lemon Squeezy has no Hebrew and showed Hebrew browsers Bulgarian): { url }
// guest: the sign-in check already failed to answer, so don't wait for the session again
export const createCheckout = (o, { guest = false } = {}) => callFunction("checkout", o, { auth: guest ? false : "optional" });
// The thank-you page after a guest checkout: { token_hash, email } (a new account, sign in at once), { existing, email }
// (sign in as usual) or { pending } (the order is still on its way: ask again)
export const claimPurchase = (payment_id, c) => callFunction("claim", { payment_id, c });
// Signs this browser in with the claim's one-time token
export async function signInWithClaim(token_hash) {
  const { error } = await requireClient().auth.verifyOtp({ token_hash, type: "magiclink" });
  if (error) throw new ApiError(error.message);
}
// The Field Guides online. Each browser has its own device id (kept on this device), so the reader can hold a person
// to 2 devices (guide-view; Matan, 14 Nov 2026). The name only helps them recognise it in My downloads.
function readerDevice() {
  let id = "";
  try { id = localStorage.getItem("mwp_reader_device") || ""; } catch { /* blocked */ }
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) {
    id = crypto.randomUUID();
    try { localStorage.setItem("mwp_reader_device", id); } catch { /* blocked: this visit only */ }
  }
  const ua = navigator.userAgent;
  const os = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iPad" : /iPhone/.test(ua) ? "iPhone"
    : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return { device_id: id, device_name: br ? `${os} · ${br}` : os };
}
export const guideView = () => callFunction("guide-view", readerDevice(), { auth: true });
export const guideDevices = () => callFunction("guide-view", { action: "devices" }, { auth: true });
export const removeGuideDevice = (device_id) => callFunction("guide-view", { action: "remove", device_id }, { auth: true });
export const testerLink = (email, lang) => callFunction("tester", { action: "link", email, lang });
export const testerJoin = (form) => callFunction("tester", { action: "join", ...form });
export const testerMe = () => callFunction("tester", { action: "me" }, { auth: true });
export const subscribe = async (email, source = "free-sampler") => callFunction("subscribe", { email, source, country: await visitorCountry() });

// The free Field Guides sample (gift.js): keep the details, then email a sign-in link that opens their account.
// The link is the kind that works in any browser (#access_token, handled on My downloads), not only in the one that
// asked for it: people fill the pop-up on a phone and open the email in their mail app.
export async function giftSignup({ name, email, phone, consent, lang }) {
  email = email.trim().toLowerCase();
  await callFunction("subscribe", { source: "free-guide", name, email, phone, consent, lang, country: await visitorCountry() });
  const once = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
  });
  const { error } = await once.auth.signInWithOtp({
    email,
    // gift + lang pick the free-guide version of the confirmation email, in their language (supabase/templates)
    options: { emailRedirectTo: `${CONFIG.SITE_URL}/account/?gift=1`, shouldCreateUser: true, data: { name, gift: "1", lang } },
  });
  if (error) throw new ApiError(error.message, error.status);
}

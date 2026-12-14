// Thank-you page: the checkout redirects here. Passes the buyer's email on to My downloads.
import { initChrome } from "../lib/ui.js";
import { EMAIL_RE } from "./shared-forms.js";

initChrome();

// My downloads waits a few minutes for this order if it hasn't arrived yet (account.js justBought), but only when
// the visitor really comes from checkout: the checkout page sent them here, or this tab went to checkout (cart.js)
// in the last two hours. A visit from a bookmark or a search result shouldn't make My downloads wait.
try {
  const from = document.referrer ? new URL(document.referrer).hostname : "";
  const fromCheckout = /(^|\.)(lemonsqueezy|dodopayments)\.com$/.test(from) || from === "checkout.mw.photography";
  const wentToCheckout = Date.now() - Number(sessionStorage.getItem("mwp_checkout_at") || 0) < 2 * 3600 * 1000;
  if (fromCheckout || wentToCheckout) sessionStorage.setItem("mwp_just_bought", String(Date.now()));
  // Meta Pixel Purchase, once per checkout, with what was in the cart (cart.js keeps it in mwp_px_checkout); nav.js
  // sends it only with Advertising consent
  const px = sessionStorage.getItem("mwp_px_checkout");
  if (px && (fromCheckout || wentToCheckout)) {
    sessionStorage.removeItem("mwp_px_checkout");
    const { eid, ...params } = JSON.parse(px);
    const opts = eid ? { eventID: eid } : {};   // the server's Conversions API Purchase uses the same id
    if (window.mwpTrack) window.mwpTrack("Purchase", params, opts);
    else (window.__mwpq = window.__mwpq || []).push(["Purchase", params, opts]);
  }
} catch { /* blocked */ }

const q = new URLSearchParams(location.search);
const he = () => document.documentElement.lang === "he";
const T = (en, hb) => (he() ? hb : en);
const $ = (id) => document.getElementById(id);
const email = q.get("email");
const link = $("to-downloads");
if (email && EMAIL_RE.test(email)) {
  link.href = `/account/?email=${encodeURIComponent(email)}`;
  $("sent-to").textContent = email;
  $("sent-to-wrap").hidden = false;
}

// Guest checkout (Matan, 14 Dec 2026): Dodo sends the buyer back with payment_id and the checkout's one-time code (c).
// The claim function checks both with Dodo. A new buyer is signed in here at once, with no email to wait for; someone
// who already has an account signs in as usual (never signed in from here).
const pay = q.get("payment_id"), code = q.get("c");
if (pay && code && q.get("status") !== "failed") claim(pay, code);

function say(html) { $("ty-msg").innerHTML = html; }
const escH = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function claim(pay, code) {
  const box = $("ty-box"), acts = $("ty-acts");
  box.classList.add("ty-wait");
  acts.hidden = true;
  say(T("Getting your files ready…", "מכינים את הקבצים שלכם…"));
  let api;
  try { api = await import("../lib/api.js"); } catch { return done(null); }
  // The order usually lands within seconds; ask for up to 90 seconds
  for (let i = 0; i < 30; i++) {
    let r = null;
    try { r = await api.claimPurchase(pay, code); } catch { r = null; }
    if (r?.token_hash) {
      try { await api.signInWithClaim(r.token_hash); return ready(r.email); } catch { return done(r.email, true); }
    }
    if (r && !r.pending) {
      // Already signed in with this email (a reload, or a buyer who was signed in): straight to the files
      try { const u = await api.currentUser(); if (u?.email && r.email && u.email.toLowerCase() === r.email) return ready(r.email, true); } catch { /* below */ }
      return done(r.email, true);
    }
    if (!r) break;
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  done(null);
}

// Signed in: the files are one tap away, and an optional password keeps the account
function ready(mail, hadAccount) {
  $("ty-box").classList.remove("ty-wait");
  say(T("You're in. Your files are ready.", "נכנסתם. הקבצים שלכם מוכנים.")
    + (mail ? `<br><span class="muted">${T("Your account is", "החשבון שלכם:")} <b data-no-i18n>${escH(mail)}</b></span>` : ""));
  link.href = "/account/";
  link.textContent = T("Download my files", "להורדת הקבצים");
  $("ty-acts").hidden = false;
  if (hadAccount) return;
  const form = $("ty-pass");
  form.hidden = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = form.elements.password.value, err = form.querySelector(".ty-pass-err");
    if (pw.length < 8) { err.textContent = T("At least 8 characters, please.", "לפחות 8 תווים, בבקשה."); return; }
    const btn = form.querySelector("button"); btn.disabled = true;
    try {
      const api = await import("../lib/api.js");
      await api.updatePassword(pw);
      form.innerHTML = `<p class="ty-pass-t">${T("Password saved. Next time, sign in with your email and this password.", "הסיסמה נשמרה. בפעם הבאה נכנסים עם המייל והסיסמה הזו.")}</p>`;
    } catch {
      btn.disabled = false;
      err.textContent = T("Couldn't save the password. You can set it later in My downloads.", "לא הצלחנו לשמור את הסיסמה. אפשר לקבוע אותה אחר כך בהורדות שלי.");
    }
  });
}

// Not signed in from here: sign in as usual (an existing account), or the order is still on its way
function done(mail, known) {
  $("ty-box").classList.remove("ty-wait");
  const to = `/account/${mail ? `?email=${encodeURIComponent(mail)}` : ""}`;
  link.href = to;
  if (known && mail) {
    say(T(`Your files are in your MWP account. Sign in with <b data-no-i18n>${escH(mail)}</b> to download them.`,
      `הקבצים מחכים בחשבון ה-MWP שלכם. היכנסו עם <b data-no-i18n>${escH(mail)}</b> כדי להוריד אותם.`));
    link.textContent = T("Sign in and download", "כניסה והורדה");
  } else {
    say(T("Your payment went through. Your files will be in My downloads within a few minutes, and we're emailing you too.",
      "התשלום עבר. הקבצים יחכו בהורדות שלי תוך כמה דקות, ונשלח לכם גם מייל."));
  }
  $("ty-acts").hidden = false;
}

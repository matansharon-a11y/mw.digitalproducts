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

const email = new URLSearchParams(location.search).get("email");
const link = document.getElementById("to-downloads");
if (email && EMAIL_RE.test(email)) {
  link.href = `/account/?email=${encodeURIComponent(email)}`;
  document.getElementById("sent-to").textContent = email;
  document.getElementById("sent-to-wrap").hidden = false;
}

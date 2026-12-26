// The shop's own visit counter (26 Dec 2026): tells the `hit` function about a page view, an Add to cart click and
// the cart's Checkout click, so the admin can see how many people come, from where and how far they get.
// It only adds one to the day's counters: no cookie, nothing saved on the device, nothing kept about the visitor.
// Left out: browsers that ask not to be tracked (Do Not Track / Global
// Privacy Control), automated browsers, the admin, and any device that opened a page once with ?count=off
// (the team's own: ?count=on brings it back). Never waits and never throws: the counter can't get in a buyer's way.
(function () {
  try {
    var q = new URLSearchParams(location.search), off = false;
    try {
      if (q.get("count") === "off") localStorage.setItem("mwp_nocount", "1");
      if (q.get("count") === "on") localStorage.removeItem("mwp_nocount");
      off = localStorage.getItem("mwp_nocount") === "1";
    } catch (e) { /* storage blocked: count as usual */ }
    if (off || navigator.webdriver || navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.globalPrivacyControl) return;
    if (!/(^|\.)mw\.photography$/.test(location.hostname) || location.pathname.indexOf("/admin") === 0) return;
    var URL_ = "https://tkkpxsyioetzexgbmbqy.supabase.co/functions/v1/hit";
    var src = q.get("utm_source") || "", zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Jerusalem" ? "IL" : ""; } catch (e) { /* no zone */ }
    var send = function (e) {
      try {
        var body = JSON.stringify({ e: e, p: location.pathname, r: document.referrer || "", s: src, c: zone });
        // text/plain: a "simple" request, so the browser sends it without asking first, even as the page leaves
        if (!(navigator.sendBeacon && navigator.sendBeacon(URL_, new Blob([body], { type: "text/plain" }))))
          fetch(URL_, { method: "POST", body: body, keepalive: true, headers: { "content-type": "text/plain" } }).catch(function () {});
      } catch (err) { /* never in the way */ }
    };
    send("view");
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target : null;
      if (!t) return;
      if (t.closest("a[data-checkout]")) send("checkout");
      else if (t.closest("[data-add-to-cart]")) send("cart");
    }, true);
  } catch (err) { /* never in the way */ }
})();

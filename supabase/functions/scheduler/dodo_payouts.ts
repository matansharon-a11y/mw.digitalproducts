// Morning payout invoices for Dodo Payments (Jeinna, 7 Dec 2026). Dodo pays out twice a month (sales 1st–15th on the
// 18th, 16th–month end on the 4th; below $100 carried over). Daily, this reads Dodo's payouts (GET /payouts) and, for
// each successful payout the shop hasn't seen, makes a payout invoice preview in morning_documents, as the Lemon Squeezy
// CSV upload does: the live paid Dodo orders up to the payout's period end that no earlier Dodo payout invoice holds,
// with the payout's net amount shared between them in proportion to what each buyer paid (Dodo's payout gives one net
// total, after its fees). payoutDoc() in morning.ts then splits Israel / abroad. Nothing is issued: the admin enters
// the shekels the bank received and clicks Issue in Morning.
// deno-lint-ignore-file no-explicit-any
const list = (j: any): any[] => (Array.isArray(j?.items) ? j.items : Array.isArray(j?.data) ? j.data : []);

// The day the payout's sales period ended (Israel time): a payout on the 1st–10th covers up to the 1st of its month,
// a later one up to the 16th.
function periodEnd(paidAt: string) {
  const d = new Date(new Date(paidAt).toLocaleString("en-US", { timeZone: "Asia/Jerusalem" }));
  const day = d.getDate() <= 10 ? 1 : 16;
  const m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(day).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dd}T00:00:00+02:00`;
}

function israelDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });   // YYYY-MM-DD
}

export async function dodoPayouts(db: any, send: (id: string) => Promise<unknown>) {
  const key = Deno.env.get("DODO_API_KEY") ?? "";
  if (!key) return { skipped: "DODO_API_KEY not set" };
  if (key.startsWith("dodo_test_")) return { skipped: "test key: no real payouts" };
  const res = await fetch("https://live.dodopayments.com/payouts?page_size=50&page_number=0",
    { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Dodo /payouts answered ${res.status}`);
  const payouts = list(await res.json())
    .filter((p) => String(p.status).toLowerCase() === "success" && Number(p.amount) > 0)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const made: string[] = [];
  for (const p of payouts) {
    const { data: seen } = await db.from("morning_documents").select("id").eq("payout_ref", p.payout_id).maybeSingle();
    if (seen) continue;
    // orders already held by an earlier Dodo payout invoice
    const { data: earlier } = await db.from("morning_documents").select("payout_rows").eq("kind", "payout").eq("payout_provider", "dodo");
    const taken = new Set<string>();
    for (const e of earlier ?? []) for (const r of e.payout_rows ?? []) taken.add(String(r.order_id));
    const { data: orders } = await db.from("orders").select("order_number, created_at, total_cents")
      .eq("provider", "dodo").eq("test_mode", false).eq("status", "paid").lt("created_at", periodEnd(p.created_at))
      .order("created_at");
    const mine = (orders ?? []).filter((o: any) => !taken.has(String(o.order_number)) && Number(o.total_cents) > 0);
    if (!mine.length) { console.error("dodo payout with no orders", p.payout_id); continue; }
    // share the payout's net amount by what each buyer paid (largest remainder, so the lines add up exactly)
    const amount = Math.round(Number(p.amount)), gross = mine.reduce((s: number, o: any) => s + Number(o.total_cents), 0);
    const parts: { o: any; c: number; r: number }[] = mine.map((o: any) => { const x = amount * Number(o.total_cents) / gross; return { o, c: Math.floor(x), r: x - Math.floor(x) }; });
    let left = amount - parts.reduce((s: number, x: any) => s + x.c, 0);
    for (const x of [...parts].sort((a, b) => b.r - a.r)) { if (left <= 0) break; x.c++; left--; }
    const rows = parts.map((x) => ({ date: israelDate(x.o.created_at), sale: x.o.order_number, order_id: x.o.order_number, net_cents: x.c }));
    const { data: doc, error } = await db.from("morning_documents").insert({
      kind: "payout", doc_type: 320, status: "waiting", action: "preview", payload: {}, payout_provider: "dodo",
      payout_ref: p.payout_id, payout_date: israelDate(p.created_at), payout_rows: rows,
    }).select("id").single();
    if (error) { console.error("dodo payout insert", p.payout_id, error.message); continue; }
    await send(doc.id);
    made.push(p.payout_id);
  }
  return { ok: true, payouts: payouts.length, new: made };
}

"""Read-only (workflow "Check Morning invoices"): every payout invoice and credit note in morning_documents, with its
status, Morning number, link and amounts. No customer data."""
import json, os, urllib.request

DB, KEY = os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"]
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}


def get(path):
    with urllib.request.urlopen(urllib.request.Request(f"{DB}/rest/v1/{path}", headers=H), timeout=60) as r:
        return json.loads(r.read())


rows = get("morning_documents?select=*&kind=in.(payout,credit_note)&order=created_at.desc")
print(f"## Payout invoices and credit notes ({len(rows)})")
for d in rows:
    p = d.get("payload") or {}
    cur = p.get("currency") or "?"
    total = sum(float(i.get("price") or 0) * float(i.get("quantity") or 1) for i in (p.get("income") or []))
    ils = d.get("received_ils_agorot")
    print(f"- {d['kind']} · payout {d.get('payout_date') or '-'} · status {d['status']} (last action {d.get('action') or '-'})"
          f" · Morning no. {d.get('number') or '-'} · issued {(d.get('issued_at') or '-')[:16]}"
          f" · {cur} {total:,.2f}{f' · bank ₪{ils/100:,.2f}' if ils else ''}"
          f" · link {'yes' if d.get('url') else 'no'}{' · error: ' + d['error'] if d.get('error') else ''}")

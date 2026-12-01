"""Read-only (workflow "Check guide downloads"): every Field Guides entitlement that can be downloaded (bought, not
read-online): masked email, product, chosen language, personal copy version, downloads so far and the last one."""
import json, os, urllib.request

DB, KEY = os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"]
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}


def get(path):
    with urllib.request.urlopen(urllib.request.Request(f"{DB}/rest/v1/{path}", headers=H), timeout=60) as r:
        return json.loads(r.read())


def mask(e):
    u, _, d = (e or "?@?").partition("@")
    return f"{u[:2]}***@{d}"


guides = {p["id"]: p["slug"] for p in get("products?select=id,slug&category=eq.guide")}
ents = get("entitlements?select=id,product_id,guide_lang,granted_at,view_only,online_only,revoked_at,customers(email),personal_files(version)"
           f"&product_id=in.({','.join(guides)})&view_only=is.false&revoked_at=is.null&order=granted_at.desc")
print(f"## Downloadable Field Guides ({len(ents)})")
for e in ents:
    pf = e.get("personal_files")
    pf = (pf[0] if isinstance(pf, list) and pf else pf) or {}
    dl = get(f"downloads?select=created_at&entitlement_id=eq.{e['id']}&order=granted_at.desc")
    print(f"- {e["granted_at"][:10]} · {mask((e.get('customers') or {}).get('email'))} · {guides[e['product_id']]} · lang {e.get('guide_lang') or '-'}"
          f" · copy {pf.get('version') or 'none'} · downloads {len(dl)}{' (last ' + dl[0]['created_at'][:16] + ')' if dl else ''}")

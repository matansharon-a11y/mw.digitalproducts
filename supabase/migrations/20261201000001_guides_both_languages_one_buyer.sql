-- One buyer gets the Field Guides in both English and Hebrew (Jeinna, 1 Dec 2026, after a download complaint).
-- The repository is public, so the buyer is matched by the md5 of their email, never the address itself.
-- guide_lang 'both' = the full set (the worker makes a copy with both languages; get-download serves it).
update public.entitlements e set guide_lang = 'both'
  from public.customers c, public.products p
 where c.id = e.customer_id and p.id = e.product_id
   and p.slug = 'mwp-field-guides' and e.revoked_at is null
   and md5(lower(c.email)) = 'a91125ed3e4cea7ebabd3767aa1e7da5';

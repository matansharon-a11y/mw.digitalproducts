-- The 15 Nov 2026 payout invoice was a duplicate upload of the 28 Nov payout's file ($933.79; Jeinna, 7 Dec 2026).
-- It was only ever a preview (never issued in Morning), so remove it from the admin list so it can't be issued by
-- mistake. Issued documents and anything linked to it are left alone.
delete from public.morning_documents d
 where d.kind = 'payout' and d.payout_date = date '2026-11-15'
   and d.status not in ('issued', 'sending') and d.morning_id is null and d.number is null
   and not exists (select 1 from public.morning_documents c where c.linked_id = d.id);

-- The 4 Dec 2026 Dodo payout ($301.95): the bank received ₪966.99 (Jeinna, 7 Dec 2026). Preview again in shekels.
do $$
declare v_id uuid;
begin
  select id into v_id from public.morning_documents
   where kind = 'payout' and payout_provider = 'dodo' and payout_date = date '2026-12-04' and status not in ('issued', 'sending');
  if v_id is not null then
    update public.morning_documents set received_ils_agorot = 96699, status = 'waiting', action = 'preview', error = null, attempts = 0
     where id = v_id;
    perform public.call_scheduler('morning_send', jsonb_build_object('id', v_id));
  end if;
end $$;

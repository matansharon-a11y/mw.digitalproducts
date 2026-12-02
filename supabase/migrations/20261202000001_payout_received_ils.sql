-- Payout invoice in shekels at what the bank received (Jeinna, 2 Dec 2026, for the accountant: the 28 Nov payout was
-- $933.79, which Morning turned into ₪3,041.35 at the official rate, while the bank credited ₪3,075.96).
-- Entering the shekels received on a payout invoice makes its preview again in ILS at exactly that amount
-- (scheduler/morning.ts payoutDoc); clearing it goes back to dollars.
alter table public.morning_documents add column if not exists received_ils_agorot integer
  check (received_ils_agorot is null or received_ils_agorot > 0);

create or replace function public.morning_payout_received(p_id uuid, p_agorot integer)
returns text language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_agorot is not null and (p_agorot <= 0 or p_agorot > 100000000) then raise exception 'Enter the amount the bank received, in shekels.'; end if;
  select * into v from morning_documents where id = p_id and kind = 'payout';
  if not found then raise exception 'unknown payout invoice'; end if;
  if v.status = 'issued' then raise exception 'This payout''s invoice is already issued.'; end if;
  if v.status = 'sending' then raise exception 'Morning is working on this payout. Give it a minute.'; end if;
  update morning_documents set received_ils_agorot = p_agorot, status = 'waiting', action = 'preview', error = null, attempts = 0
   where id = p_id;
  perform public.call_scheduler('morning_send', jsonb_build_object('id', p_id));
  return case when p_agorot is null then 'Back to dollars. Morning is making the preview again.'
              else 'Morning is making the preview again, in shekels.' end;
end $$;
revoke all on function public.morning_payout_received(uuid, integer) from public, anon;
grant execute on function public.morning_payout_received(uuid, integer) to authenticated;

-- The 28 Nov 2026 payout ($933.79): the bank received ₪3,075.96 (Jeinna, 2 Dec 2026). Preview again in shekels.
do $$
declare v_id uuid;
begin
  select id into v_id from public.morning_documents
   where kind = 'payout' and payout_date = date '2026-11-28' and status not in ('issued', 'sending');
  if v_id is not null then
    update public.morning_documents set received_ils_agorot = 307596, status = 'waiting', action = 'preview', error = null, attempts = 0
     where id = v_id;
    perform public.call_scheduler('morning_send', jsonb_build_object('id', v_id));
  end if;
end $$;

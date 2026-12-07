-- Morning payout invoices for Dodo Payments (Jeinna, 7 Dec 2026): scheduler/dodo_payouts.ts reads Dodo's payouts daily
-- and makes a payout invoice preview for each new one (the sales it holds, shared by what each buyer paid). The admin
-- enters the shekels received and issues it, as with Lemon Squeezy's.
alter table public.morning_documents add column if not exists payout_provider text not null default 'lemonsqueezy'
  check (payout_provider in ('lemonsqueezy', 'dodo'));
alter table public.morning_documents add column if not exists payout_ref text;      -- Dodo's payout id
create unique index if not exists morning_documents_payout_ref_uq on public.morning_documents (payout_ref) where payout_ref is not null;

select cron.unschedule('mwp-dodo-payouts') where exists (select 1 from cron.job where jobname = 'mwp-dodo-payouts');
select cron.schedule('mwp-dodo-payouts', '17 7 * * *', $$ select public.call_scheduler('dodo_payouts') $$);

-- the first one (4 Dec 2026) now
select public.call_scheduler('dodo_payouts');

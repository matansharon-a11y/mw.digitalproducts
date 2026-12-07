-- Run the Dodo payout job again now that its function is deployed (20261207000002 called it before the deploy):
-- makes the 4 Dec 2026 payout's invoice preview.
select public.call_scheduler('dodo_payouts');

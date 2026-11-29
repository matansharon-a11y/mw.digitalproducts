-- MWP Affiliate Program: 5% off for buyers and 5% to the affiliate (Matan, 29 Nov 2026: "We need to give 5% and 5%"),
-- was 10% and 10%. New affiliates get rate 0.05; nobody had joined yet, so no agreement changes. Codes: MWP + name + 5.
alter table public.affiliates alter column rate set default 0.05;
update public.affiliates set rate = 0.05 where status = 'invited' and rate = 0.10;

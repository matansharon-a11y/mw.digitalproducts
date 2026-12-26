-- Visit counts (Jeinna, 26 Dec 2026): the shop had no way to see how many people come, from where, or how far they get.
-- Plain daily counters, nothing about any one visitor: no cookie, nothing kept on the device, no IP, no visitor id
-- (the Privacy page says the site uses no analytics trackers, and this keeps it true). A "visit" is a page opened
-- from outside the shop; the rest are page views, Add to cart clicks and Checkout clicks.
--   kind: total | source | landing | country | device | cart_page      label: '' for total, else the value
-- Only the `hit` function writes (service role); admins read through admin_visits().
create table if not exists public.visit_counts (
  day       date    not null,
  kind      text    not null,
  label     text    not null default '',
  visits    integer not null default 0,
  views     integer not null default 0,
  carts     integer not null default 0,
  checkouts integer not null default 0,
  primary key (day, kind, label)
);
alter table public.visit_counts enable row level security;   -- no policies: service role only

create or replace function public.record_visit(p_event text, p_entry boolean, p_path text, p_source text,
                                               p_country text, p_device text)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Jerusalem')::date;
        v int := (p_event = 'view' and p_entry)::int; w int := (p_event = 'view')::int;
        c int := (p_event = 'cart')::int; k int := (p_event = 'checkout')::int;
        r record;
begin
  -- a script that makes up labels can't fill the table: at most 1,500 rows a day, and the total row always counts
  for r in select * from (values ('total', ''), ('source', case when v = 1 then p_source end),
                                 ('landing', case when v = 1 then p_path end), ('country', case when v = 1 then p_country end),
                                 ('device', case when v = 1 then p_device end), ('cart_page', case when c = 1 then p_path end)
                         ) as t(kind, label) where label is not null loop
    if r.kind <> 'total' and not exists (select 1 from visit_counts where day = d and kind = r.kind and label = r.label)
       and (select count(*) from visit_counts where day = d) >= 1500 then continue; end if;
    insert into visit_counts (day, kind, label, visits, views, carts, checkouts)
    values (d, r.kind, r.label, v, case when r.kind = 'total' then w else 0 end, c, case when r.kind = 'total' then k else 0 end)
    on conflict (day, kind, label) do update set visits = visit_counts.visits + excluded.visits,
      views = visit_counts.views + excluded.views, carts = visit_counts.carts + excluded.carts,
      checkouts = visit_counts.checkouts + excluded.checkouts;
  end loop;
end $$;
revoke all on function public.record_visit(text, boolean, text, text, text, text) from public, anon, authenticated;

create or replace function public.admin_visits(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d0 date := (now() at time zone 'Asia/Jerusalem')::date - greatest(1, least(p_days, 366)) + 1;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'since', (select min(day) from visit_counts),
    'total', (select jsonb_build_object('visits', coalesce(sum(visits), 0), 'views', coalesce(sum(views), 0),
                'carts', coalesce(sum(carts), 0), 'checkouts', coalesce(sum(checkouts), 0))
              from visit_counts where day >= d0 and kind = 'total'),
    'daily', (select coalesce(jsonb_agg(x order by x.day desc), '[]'::jsonb) from (
                select day, visits, views, carts, checkouts from visit_counts where day >= d0 and kind = 'total') x),
    'by',    (select coalesce(jsonb_object_agg(kind, rows), '{}'::jsonb) from (
                select kind, jsonb_agg(jsonb_build_object('label', label, 'n', n) order by n desc) rows from (
                  select kind, label, sum(case when kind = 'cart_page' then carts else visits end) n,
                         row_number() over (partition by kind order by sum(case when kind = 'cart_page' then carts else visits end) desc) rn
                  from visit_counts where day >= d0 and kind <> 'total' group by kind, label) y
                where rn <= 12 group by kind) z));
end $$;
revoke all on function public.admin_visits(integer) from public, anon;
grant execute on function public.admin_visits(integer) to authenticated;

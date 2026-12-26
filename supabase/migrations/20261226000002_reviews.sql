-- Written reviews from people who really have the product (26 Dec 2026).
-- Someone signed in with a product in My downloads writes a rating and a few lines. Nothing shows on the shop
-- until the admin approves it. Each review says who wrote it: a buyer, an MWP ambassador, affiliate or tester, or
-- someone MWP invited (given access another way). Never entered by hand for someone else: there is no way to add one except
-- as the signed-in owner.

create table if not exists public.product_reviews (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  product     text not null check (product in ('presets', 'plugin', 'panel', 'guides')),
  rating      integer not null check (rating between 1 and 5),
  body        text not null check (char_length(body) between 20 and 1200),
  show_name   text not null default 'first' check (show_name in ('full', 'first', 'none')),
  lang        text not null default 'en' check (lang in ('en', 'he')),
  basis       text not null check (basis in ('bought', 'ambassador', 'affiliate', 'tester', 'invited')),
  status      text not null default 'new' check (status in ('new', 'approved', 'hidden')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  decided_at  timestamptz,
  unique (customer_id, product)
);
alter table public.product_reviews enable row level security;   -- no policies: only through the functions below

-- which review group a product belongs to (the free sample and bundles: none)
create or replace function public.review_group(p_slug text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_slug = 'mwp-presets' then 'presets'
    when p_slug = 'mwp-lightroom-plugin' then 'plugin'
    when p_slug = 'mwp-panel' then 'panel'
    when p_slug = 'mwp-field-guides' or p_slug like 'field-guide-%' then 'guides'
  end;
$$;

-- who a person is to MWP when they didn't buy the product: shown beside their review
create or replace function public.review_role(p_customer uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.beta_members b where b.customer_id = p_customer) then 'ambassador'
    when exists (select 1 from public.affiliates a where a.customer_id = p_customer and a.accepted_at is not null) then 'affiliate'
    when exists (select 1 from public.testers t where t.customer_id = p_customer) then 'tester'
    else 'invited' end;
$$;
revoke all on function public.review_role(uuid) from public, anon, authenticated;

-- the caller's own customer record(s): linked login or the same confirmed email (as my_orders)
create or replace function public.my_customer_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.customers c
   where auth.uid() is not null
     and (c.auth_user_id = auth.uid() or lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.my_customer_ids() from public, anon;
grant execute on function public.my_customer_ids() to authenticated;

-- what the signed-in person may review (products they have now), how they got each, and what they wrote
create or replace function public.my_reviews() returns jsonb
language sql stable security definer set search_path = public as $$
  with own as (
    select public.review_group(p.slug) as product, e.customer_id,
           bool_or(o.id is not null and o.status = 'paid' and not o.test_mode) as bought
      from public.entitlements e
      join public.products p on p.id = e.product_id
      left join public.orders o on o.id = e.order_id
     where e.customer_id in (select public.my_customer_ids())
       and e.revoked_at is null
       and public.review_group(p.slug) is not null
     group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'product', own.product, 'basis', case when own.bought then 'bought' else public.review_role(own.customer_id) end,
           'rating', r.rating, 'body', r.body, 'show_name', r.show_name, 'status', r.status)
           order by array_position(array['plugin', 'presets', 'panel', 'guides'], own.product)), '[]'::jsonb)
    from own
    left join public.product_reviews r on r.customer_id = own.customer_id and r.product = own.product;
$$;
revoke all on function public.my_reviews() from public, anon;
grant execute on function public.my_reviews() to authenticated;

-- write or change the caller's own review of a product they have; a change waits for approval again
create or replace function public.save_my_review(p_product text, p_rating integer, p_body text, p_show_name text, p_lang text default 'en')
returns text language plpgsql security definer set search_path = public as $$
declare
  cid uuid; was_bought boolean; txt text := btrim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Please sign in first.' using errcode = '42501'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Please choose a rating.'; end if;
  if char_length(txt) < 20 then raise exception 'Please write a little more (at least 20 characters).'; end if;
  if char_length(txt) > 1200 then raise exception 'Please keep it under 1,200 characters.'; end if;
  if txt ~* '(https?://|www\.)' then raise exception 'Please leave links out of your review.'; end if;
  select e.customer_id, bool_or(o.id is not null and o.status = 'paid' and not o.test_mode)
    into cid, was_bought
    from public.entitlements e
    join public.products p on p.id = e.product_id
    left join public.orders o on o.id = e.order_id
   where e.customer_id in (select public.my_customer_ids())
     and e.revoked_at is null
     and public.review_group(p.slug) = p_product
   group by e.customer_id
   limit 1;
  if cid is null then raise exception 'This product isn''t in your downloads.' using errcode = '42501'; end if;
  insert into public.product_reviews (customer_id, product, rating, body, show_name, lang, basis)
  values (cid, p_product, p_rating, txt, case when p_show_name in ('full', 'first', 'none') then p_show_name else 'first' end,
          case when p_lang = 'he' then 'he' else 'en' end, case when was_bought then 'bought' else public.review_role(cid) end)
  on conflict (customer_id, product) do update
     set rating = excluded.rating, body = excluded.body, show_name = excluded.show_name, lang = excluded.lang,
         basis = excluded.basis, status = 'new', decided_at = null, updated_at = now();
  return 'new';
end $$;
revoke all on function public.save_my_review(text, integer, text, text, text) from public, anon;
grant execute on function public.save_my_review(text, integer, text, text, text) to authenticated;

-- what the shop shows: approved reviews only, the name as the writer chose
create or replace function public.public_reviews() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'product', r.product, 'rating', r.rating, 'body', r.body, 'lang', r.lang, 'basis', r.basis,
           'name', case r.show_name when 'full' then nullif(btrim(c.name), '')
                                    when 'first' then nullif(split_part(btrim(coalesce(c.name, '')), ' ', 1), '') end,
           'month', to_char(r.created_at, 'YYYY-MM'))
           order by r.decided_at desc), '[]'::jsonb)
    from public.product_reviews r
    join public.customers c on c.id = r.customer_id
   where r.status = 'approved';
$$;
revoke all on function public.public_reviews() from public;
grant execute on function public.public_reviews() to anon, authenticated;

-- the admin: every review, and approve / hide
create or replace function public.admin_reviews() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not authorised' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', r.id, 'product', r.product, 'rating', r.rating, 'body', r.body, 'lang', r.lang, 'basis', r.basis,
            'show_name', r.show_name, 'status', r.status, 'created_at', r.created_at, 'updated_at', r.updated_at,
            'name', coalesce(c.name, ''), 'email', c.email)
            order by (r.status = 'new') desc, r.updated_at desc), '[]'::jsonb)
            from public.product_reviews r join public.customers c on c.id = r.customer_id);
end $$;
revoke all on function public.admin_reviews() from public, anon;
grant execute on function public.admin_reviews() to authenticated;

create or replace function public.admin_set_review(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_status not in ('approved', 'hidden', 'new') then raise exception 'unknown status'; end if;
  update public.product_reviews set status = p_status, decided_at = case when p_status = 'new' then null else now() end where id = p_id;
end $$;
revoke all on function public.admin_set_review(uuid, text) from public, anon;
grant execute on function public.admin_set_review(uuid, text) to authenticated;

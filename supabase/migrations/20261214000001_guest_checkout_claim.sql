-- Guest checkout (Matan, 14 Dec 2026): the claim function makes an account for a buyer's email only when none exists.
-- Service role only: answers yes / no, never anything about the account.
create or replace function public.auth_user_exists(p_email text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from auth.users where lower(email) = lower(trim(p_email)));
$$;
revoke all on function public.auth_user_exists(text) from public, anon, authenticated;
grant execute on function public.auth_user_exists(text) to service_role;

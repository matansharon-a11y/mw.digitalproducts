-- A second admin: Matan's own address, admin@matanwildphotography.com (Jeinna, 28 Nov 2026: "admin@ is Matan, he needs
-- to be an admin also"). Replaces the one-admin rule of 13 Oct 2026 (20261013000031). The password is never set here:
-- Matan creates or uses his shop login himself; it becomes admin once its email is confirmed (grant_admin_if_allowlisted).
insert into public.admin_allowlist (email) values ('admin@matanwildphotography.com') on conflict do nothing;

-- A login that already exists with that address and a confirmed email becomes admin now
insert into public.admins (user_id, email)
select u.id, lower(u.email)
from auth.users u
where lower(u.email) = 'admin@matanwildphotography.com' and u.email_confirmed_at is not null
on conflict (user_id) do nothing;

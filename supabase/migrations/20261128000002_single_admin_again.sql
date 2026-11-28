-- Back to one admin (Jeinna, 28 Nov 2026: "just delete admin@ completely, remain jlouise@"): admin@matanwildphotography.com
-- loses admin rights. Its shop account, if any, stays as an ordinary customer login.
delete from public.admin_allowlist where email = 'admin@matanwildphotography.com';
delete from public.admins where lower(email) = 'admin@matanwildphotography.com';

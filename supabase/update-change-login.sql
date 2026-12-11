-- =====================================================================
-- Excise DVR Services — UPDATE: change a login's email / password
-- Run this ONCE on your existing database:
-- Supabase Dashboard → SQL Editor → New query → paste all → Run.
--
-- Safe with real data: it only adds one function. It does NOT touch
-- your tables or delete anything. Safe to run again.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

drop function if exists public.admin_update_login(uuid, text, text);

-- Admin only: change the email (and optionally the password) of a login,
-- e.g. a dealer's portal login. Leave p_password empty to keep the old one.
create function public.admin_update_login(p_user uuid, p_email text, p_password text default null)
  returns void
  language plpgsql security definer set search_path = public, extensions as
$$
declare
  em text := lower(trim(coalesce(p_email, '')));
  pw text := coalesce(p_password, '');
begin
  if not public.is_admin() then
    raise exception 'Only an Admin can change logins';
  end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if pw <> '' and length(pw) < 8 then
    raise exception 'Password must be at least 8 characters';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'This login no longer exists';
  end if;
  if exists (select 1 from auth.users where lower(email) = em and id <> p_user) then
    raise exception 'That email already has an account';
  end if;

  update auth.users
     set email = em,
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         encrypted_password = case when pw <> '' then extensions.crypt(pw, extensions.gen_salt('bf')) else encrypted_password end,
         updated_at = now()
   where id = p_user;

  update auth.identities
     set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', em),
         updated_at = now()
   where user_id = p_user and provider = 'email';

  update public.profiles set email = em where id = p_user;

  -- New password → sign that person out everywhere.
  if pw <> '' then
    delete from auth.sessions where user_id = p_user;
  end if;
end;
$$;

revoke all on function public.admin_update_login(uuid, text, text) from public, anon;
grant execute on function public.admin_update_login(uuid, text, text) to authenticated;

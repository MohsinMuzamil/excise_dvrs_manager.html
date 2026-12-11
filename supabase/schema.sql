-- =====================================================================
-- Excise DVR Services v5 — Supabase schema + security (run ONCE)
-- Supabase Dashboard → SQL Editor → New query → paste all → Run.
--
-- This REPLACES any tables from earlier attempts. Safe only while the
-- database is still empty (before you import real data).
-- =====================================================================

-- ---------- 0. Clean slate ----------
drop table if exists
  public.profiles, public.records, public.dealers, public.dealer_payments,
  public.partner_payments, public.dealer_bills, public.movements,
  public.message_history, public.app_config, public.config,
  public.dealer_view, public.tracking
  cascade;
drop function if exists public.my_role(), public.my_dealer(), public.is_staff(),
  public.is_officer(), public.is_admin(), public.bootstrap_needed(),
  public.claim_first_admin(text), public.get_tracking(text),
  public.admin_update_login(uuid, text, text);

-- ---------- 1. Tables ----------
-- Users / roles (one row per login)
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null default '',
  email       text,
  role        text not null check (role in ('admin','officer','dataentry','dealer')),
  active      boolean not null default true,
  dealer_id   text,
  created_at  bigint not null default (extract(epoch from now()) * 1000)::bigint
);

-- Every other collection: id + the whole record as JSON (same shape the app uses)
create table public.records          (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.dealers          (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.dealer_payments  (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.partner_payments (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.dealer_bills     (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.message_history  (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.movements        (id text primary key, data jsonb not null default '{}'::jsonb);
create table public.config           (id text primary key, data jsonb not null default '{}'::jsonb);
-- Sanitised copy of each dealer file for the Dealer Portal (no costs / profit)
create table public.dealer_view      (id text primary key, dealer_key text not null, data jsonb not null default '{}'::jsonb);
create index dealer_view_dealer_key_idx on public.dealer_view (dealer_key);
-- Public status page: id = the file's private link token
create table public.tracking         (id text primary key, data jsonb not null default '{}'::jsonb);

-- ---------- 2. Helper functions ----------
-- "security definer" lets the policies read profiles without recursion.
create function public.my_role() returns text
  language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() and active $$;

create function public.my_dealer() returns text
  language sql stable security definer set search_path = public as
$$ select dealer_id from public.profiles where id = auth.uid() and active $$;

create function public.is_staff() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() in ('admin','officer','dataentry'), false) $$;

create function public.is_officer() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() in ('admin','officer'), false) $$;

create function public.is_admin() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() = 'admin', false) $$;

-- True only while no admin exists yet (drives the "First-time setup" screen)
create function public.bootstrap_needed() returns boolean
  language sql stable security definer set search_path = public as
$$ select not exists (select 1 from public.profiles where role = 'admin') $$;

-- The very first account becomes Admin. Refuses once any admin exists.
create function public.claim_first_admin(p_name text) returns void
  language plpgsql security definer set search_path = public as
$$
declare
  uid uuid := auth.uid();
  em  text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  perform pg_advisory_xact_lock(740011);
  if exists (select 1 from public.profiles where role = 'admin') then
    raise exception 'Setup is already complete';
  end if;
  select email into em from auth.users where id = uid;
  insert into public.profiles (id, name, email, role, active)
  values (uid, coalesce(nullif(trim(p_name), ''), 'Admin'), em, 'admin', true)
  on conflict (id) do update set role = 'admin', active = true, name = excluded.name;
end;
$$;

-- Customer tracking page: returns ONE file's status for an exact private token.
-- (The table itself cannot be listed or searched by the public.)
create function public.get_tracking(p_token text) returns jsonb
  language sql stable security definer set search_path = public as
$$ select data from public.tracking where id = p_token and p_token ~ '^[a-z0-9]{12,40}$' $$;

create extension if not exists pgcrypto with schema extensions;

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

-- ---------- 3. Row Level Security ----------
alter table public.profiles         enable row level security;
alter table public.records          enable row level security;
alter table public.dealers          enable row level security;
alter table public.dealer_payments  enable row level security;
alter table public.partner_payments enable row level security;
alter table public.dealer_bills     enable row level security;
alter table public.message_history  enable row level security;
alter table public.movements        enable row level security;
alter table public.config           enable row level security;
alter table public.dealer_view      enable row level security;
alter table public.tracking         enable row level security;

-- Users: you can read your own row; Admin manages everyone.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_insert on public.profiles for insert to authenticated
  with check (public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.is_admin());

-- Files + dealers: all staff read/add/edit; only Admin deletes.
create policy records_select on public.records for select to authenticated using (public.is_staff());
create policy records_insert on public.records for insert to authenticated with check (public.is_staff());
create policy records_update on public.records for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy records_delete on public.records for delete to authenticated using (public.is_admin());

create policy dealers_select on public.dealers for select to authenticated using (public.is_staff());
create policy dealers_insert on public.dealers for insert to authenticated with check (public.is_staff());
create policy dealers_update on public.dealers for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy dealers_delete on public.dealers for delete to authenticated using (public.is_admin());

-- Money tables: Officer + Admin only (Data entry cannot even read them).
create policy dealer_payments_select on public.dealer_payments for select to authenticated using (public.is_officer());
create policy dealer_payments_insert on public.dealer_payments for insert to authenticated with check (public.is_officer());
create policy dealer_payments_update on public.dealer_payments for update to authenticated using (public.is_officer()) with check (public.is_officer());
create policy dealer_payments_delete on public.dealer_payments for delete to authenticated using (public.is_admin());

create policy partner_payments_select on public.partner_payments for select to authenticated using (public.is_officer());
create policy partner_payments_insert on public.partner_payments for insert to authenticated with check (public.is_officer());
create policy partner_payments_update on public.partner_payments for update to authenticated using (public.is_officer()) with check (public.is_officer());
create policy partner_payments_delete on public.partner_payments for delete to authenticated using (public.is_admin());

create policy dealer_bills_select on public.dealer_bills for select to authenticated using (public.is_officer());
create policy dealer_bills_insert on public.dealer_bills for insert to authenticated with check (public.is_officer());
create policy dealer_bills_update on public.dealer_bills for update to authenticated using (public.is_officer()) with check (public.is_officer());
create policy dealer_bills_delete on public.dealer_bills for delete to authenticated using (public.is_admin());

-- Logs: staff read + add; only Admin edits/deletes.
create policy message_history_select on public.message_history for select to authenticated using (public.is_staff());
create policy message_history_insert on public.message_history for insert to authenticated with check (public.is_staff());
create policy message_history_update on public.message_history for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy message_history_delete on public.message_history for delete to authenticated using (public.is_admin());

create policy movements_select on public.movements for select to authenticated using (public.is_staff());
create policy movements_insert on public.movements for insert to authenticated with check (public.is_staff());
create policy movements_update on public.movements for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy movements_delete on public.movements for delete to authenticated using (public.is_admin());

-- Settings + price list: staff read, Admin writes.
create policy config_select on public.config for select to authenticated using (public.is_staff());
create policy config_insert on public.config for insert to authenticated with check (public.is_admin());
create policy config_update on public.config for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy config_delete on public.config for delete to authenticated using (public.is_admin());

-- Dealer Portal: dealers can READ only rows tagged with their own dealer id.
create policy dealer_view_select on public.dealer_view for select to authenticated
  using (public.is_staff() or (public.my_role() = 'dealer' and dealer_key = public.my_dealer()));
create policy dealer_view_insert on public.dealer_view for insert to authenticated with check (public.is_staff());
create policy dealer_view_update on public.dealer_view for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy dealer_view_delete on public.dealer_view for delete to authenticated using (public.is_staff());

-- Tracking: staff manage rows; the public reads one row only through get_tracking().
create policy tracking_select on public.tracking for select to authenticated using (public.is_staff());
create policy tracking_insert on public.tracking for insert to authenticated with check (public.is_staff());
create policy tracking_update on public.tracking for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy tracking_delete on public.tracking for delete to authenticated using (public.is_staff());

-- ---------- 4. Permissions ----------
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.bootstrap_needed()        to anon, authenticated;
grant execute on function public.get_tracking(text)        to anon, authenticated;
grant execute on function public.claim_first_admin(text)   to authenticated;

-- ---------- 5. Live updates (Realtime) ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','records','dealers','dealer_payments','partner_payments',
                           'dealer_bills','message_history','movements','config','dealer_view']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

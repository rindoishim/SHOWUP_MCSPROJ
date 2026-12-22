-- ============================================================================
-- Vreymar Hardware: security (sessions + per-role access rules)
--
-- How to use: run this AFTER schema.sql and seed.sql (Supabase > SQL Editor >
-- New query > paste > Run). It keeps all data and is safe to run again.
--
-- What it does
--   1. Sessions: signing in gives the browser a random session key. The website
--      sends it with every request (header x-vh-session). The database only keeps
--      a SHA-256 hash of it, and it expires (12 hours, or 30 days with
--      "Remember me"). Signing out deletes it.
--   2. Access rules (Row Level Security): every table checks who is asking.
--        guests        see products (not the store's buying price) and categories only
--        customers     see and change only their own account, orders and requests
--        cashier       POS sales; reads orders for the dashboard and reports
--        inventory     products, stock, categories, orders and replacements
--        admin         everything, including user accounts
--   3. Rules the database enforces itself, whatever the website sends:
--        - customers can't change their role or status, or anyone else's data
--        - order prices must match the catalog, totals must add up, stock must
--          be available; the database takes the stock and logs it
--        - a cancelled order puts its stock back; a POS sale takes stock
--        - a GCash/Maya reference number can be used on one order only
--        - customers can only cancel their own pending order, not edit it
--        - Google and Facebook sign-ins are checked with Google/Facebook
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists http with schema extensions;

-- ---------------------------------------------------------------- sessions
create table if not exists sessions (
  token_hash text primary key,                -- SHA-256 of the session key; the key itself is never stored
  user_id    integer not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);
alter table sessions enable row level security;   -- no policies: unreachable through the API
revoke all on sessions from anon, authenticated;

-- Public IDs used to check Google / Facebook sign-ins (same values as assets/js/auth-config.js)
create table if not exists app_config (key text primary key, value text not null);
insert into app_config (key, value) values
  ('google_client_id', '266165760040-kuhlnfjul9qk329j97acgftam1j5gieb.apps.googleusercontent.com'),
  ('facebook_app_id',  '2242780669636829')
on conflict (key) do update set value = excluded.value;
alter table app_config enable row level security;
revoke all on app_config from anon, authenticated;

-- ---------------------------------------------------------------- who is asking
-- True when the request did not come through the website's API (e.g. the Supabase SQL Editor)
create or replace function vh_trusted() returns boolean language sql stable as $$
  select coalesce(current_setting('request.headers', true), '') = '';
$$;

create or replace function vh_token_hash(token text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(digest(coalesce(token, ''), 'sha256'), 'hex');
$$;

-- The signed-in user's id, from the x-vh-session header (null for guests or expired sessions)
create or replace function vh_uid() returns integer
language sql stable security definer set search_path = public, extensions as $$
  select s.user_id from sessions s join users u on u.id = s.user_id
   where s.token_hash = vh_token_hash(nullif(current_setting('request.headers', true), '')::json->>'x-vh-session')
     and s.expires_at > now() and u.status = 'ACTIVE';
$$;

create or replace function vh_role() returns text
language sql stable security definer set search_path = public as $$
  select role from users where id = vh_uid();
$$;

create or replace function vh_has(roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(vh_role() = any(roles), false);
$$;

-- New session key for a user (returned once; only its hash is kept)
create or replace function vh_new_session(uid integer, remember boolean) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare tok text := encode(gen_random_bytes(32), 'hex');
begin
  delete from sessions where expires_at < now();
  insert into sessions (token_hash, user_id, expires_at)
  values (vh_token_hash(tok), uid, now() + case when remember then interval '30 days' else interval '12 hours' end);
  return tok;
end $$;

-- A free username based on a name or email
create or replace function vh_free_username(base text) returns text
language plpgsql stable security definer set search_path = public as $$
declare b text := nullif(regexp_replace(lower(coalesce(base, '')), '[^a-z0-9]', '', 'g'), ''); u text; i int := 1;
begin
  b := coalesce(b, 'customer'); u := b;
  while exists (select 1 from users where lower(username) = u) loop u := b || i; i := i + 1; end loop;
  return u;
end $$;

-- ---------------------------------------------------------------- sign in / out
drop function if exists vh_login(text, text);
create or replace function vh_login(identifier text, pw text, remember boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u users;
begin
  select * into u from users
   where lower(email) = lower(trim(identifier)) or lower(username) = lower(trim(identifier))
   limit 1;
  if u.id is null or u.password_hash <> crypt(coalesce(pw, ''), u.password_hash) then
    perform pg_sleep(0.4);  -- slows down password guessing
    return jsonb_build_object('ok', false, 'msg', 'Incorrect email/username or password.');
  end if;
  if u.status <> 'ACTIVE' then
    return jsonb_build_object('ok', false, 'msg', 'This account is deactivated. Please contact the store.');
  end if;
  return jsonb_build_object('ok', true, 'user', vh_user_json(u), 'token', vh_new_session(u.id, coalesce(remember, false)));
end $$;

create or replace function vh_logout() returns boolean
language sql security definer set search_path = public, extensions as $$
  delete from sessions where token_hash = vh_token_hash(nullif(current_setting('request.headers', true), '')::json->>'x-vh-session')
  returning true;
$$;

-- Sign-up from the website: always a customer account
create or replace function vh_register(acct jsonb, pw text, remember boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u users; mail text := lower(trim(acct->>'email'));
begin
  if coalesce(trim(acct->>'first_name'), '') = '' then return jsonb_build_object('ok', false, 'msg', 'Enter your first name.'); end if;
  if mail !~ '^\S+@\S+\.\S+$' then return jsonb_build_object('ok', false, 'msg', 'Enter a valid email address.'); end if;
  if length(coalesce(pw, '')) < 8 then return jsonb_build_object('ok', false, 'msg', 'Password must be at least 8 characters.'); end if;
  if exists (select 1 from users where lower(email) = mail) then
    return jsonb_build_object('ok', false, 'msg', 'An account with this email already exists.');
  end if;
  insert into users (first_name, last_name, email, username, password_hash, contact, role, status)
  values (trim(acct->>'first_name'), trim(coalesce(acct->>'last_name', '')), mail,
          vh_free_username(coalesce(acct->>'first_name', '') || coalesce(acct->>'last_name', '')),
          crypt(pw, gen_salt('bf')), coalesce(acct->>'contact', ''), 'CUSTOMER', 'ACTIVE')
  returning * into u;
  return jsonb_build_object('ok', true, 'user', vh_user_json(u), 'token', vh_new_session(u.id, coalesce(remember, false)));
end $$;

-- Google / Facebook: the database asks Google or Facebook whether the token is real
-- and was issued to this store's app, then finds, links or creates the account.
create or replace function vh_social_login(provider text, token text, profile jsonb, remember boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r extensions.http_response; info jsonb; sub text; mail text; verified boolean := false; u users; pname text;
begin
  pname := case provider when 'google' then 'Google' when 'facebook' then 'Facebook' else provider end;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '10');
  if provider = 'google' then
    r := extensions.http_get('https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=' || extensions.urlencode(coalesce(token, '')));
    if r.status <> 200 then return jsonb_build_object('ok', false, 'msg', 'Google could not confirm this sign-in. Try again.'); end if;
    info := r.content::jsonb;
    if coalesce(info->>'aud', info->>'azp') is distinct from (select value from app_config where key = 'google_client_id') then
      return jsonb_build_object('ok', false, 'msg', 'This Google sign-in was not made for Vreymar Hardware.');
    end if;
    sub := info->>'sub'; mail := lower(info->>'email'); verified := coalesce(info->>'email_verified', 'false') = 'true';
  elsif provider = 'facebook' then
    r := extensions.http_get('https://graph.facebook.com/app?access_token=' || extensions.urlencode(coalesce(token, '')));
    if r.status <> 200 or (r.content::jsonb->>'id') is distinct from (select value from app_config where key = 'facebook_app_id') then
      return jsonb_build_object('ok', false, 'msg', 'Facebook could not confirm this sign-in. Try again.');
    end if;
    r := extensions.http_get('https://graph.facebook.com/me?fields=id,email&access_token=' || extensions.urlencode(token));
    if r.status <> 200 then return jsonb_build_object('ok', false, 'msg', 'Facebook could not confirm this sign-in. Try again.'); end if;
    info := r.content::jsonb; sub := info->>'id'; mail := lower(info->>'email'); verified := mail is not null;
  else
    return jsonb_build_object('ok', false, 'msg', 'Unknown sign-in provider.');
  end if;
  if sub is null then return jsonb_build_object('ok', false, 'msg', pname || ' could not confirm this sign-in. Try again.'); end if;

  select * into u from users where oauth->>provider = sub limit 1;
  if u.id is null and mail is not null and verified then select * into u from users where lower(email) = mail limit 1; end if;
  if u.id is null then
    if mail is null then return jsonb_build_object('ok', false, 'msg', 'Your ' || pname || ' account didn''t share an email address. Sign up with your email instead.'); end if;
    if not verified then return jsonb_build_object('ok', false, 'msg', 'Verify your ' || pname || ' email address first, then try again.'); end if;
    insert into users (first_name, last_name, email, username, password_hash, role, status, picture)
    values (coalesce(nullif(trim(profile->>'first'), ''), split_part(mail, '@', 1)), coalesce(trim(profile->>'last'), ''), mail,
            vh_free_username(coalesce(profile->>'first', '') || coalesce(profile->>'last', '') || case when coalesce(profile->>'first', '') = '' then split_part(mail, '@', 1) else '' end),
            crypt(encode(gen_random_bytes(18), 'hex'), gen_salt('bf')), 'CUSTOMER', 'ACTIVE', nullif(profile->>'picture', ''))
    returning * into u;
    info := jsonb_build_object('created', true);
  else
    info := jsonb_build_object('created', false);
  end if;
  if u.status <> 'ACTIVE' then return jsonb_build_object('ok', false, 'msg', 'This account is deactivated. Please contact the store.'); end if;
  update users set oauth = coalesce(oauth, '{}'::jsonb) || jsonb_build_object(provider, sub),
                   picture = coalesce(picture, nullif(profile->>'picture', ''))
   where id = u.id returning * into u;
  return jsonb_build_object('ok', true, 'created', (info->>'created')::boolean, 'user', vh_user_json(u), 'token', vh_new_session(u.id, coalesce(remember, false)));
end $$;

-- ---------------------------------------------------------------- accounts
-- Admin creates an account (any role)
create or replace function vh_create_user(acct jsonb, pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u users;
begin
  if not (vh_trusted() or vh_has('{ADMIN}')) then raise exception 'Only an admin can create accounts here.' using errcode = '42501'; end if;
  if length(coalesce(pw, '')) < 8 then raise exception 'Password must be at least 8 characters.'; end if;
  if exists (select 1 from users where lower(email) = lower(acct->>'email')) then
    raise exception 'An account with this email already exists.';
  end if;
  insert into users (first_name, last_name, email, username, password_hash, contact, address, city, province,
                     role, status, picture, extra)
  values (acct->>'first_name', coalesce(acct->>'last_name', ''), lower(acct->>'email'),
          coalesce(nullif(acct->>'username', ''), vh_free_username(acct->>'first_name')),
          crypt(pw, gen_salt('bf')), coalesce(acct->>'contact', ''), coalesce(acct->>'address', ''),
          coalesce(acct->>'city', ''), coalesce(acct->>'province', ''), coalesce(acct->>'role', 'CUSTOMER'),
          coalesce(acct->>'status', 'ACTIVE'), acct->>'picture', coalesce(acct->'extra', '{}'))
  returning * into u;
  return vh_user_json(u);
end $$;

-- Admin resets someone's password
create or replace function vh_set_password(uid int, pw text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not (vh_trusted() or vh_has('{ADMIN}')) then raise exception 'Only an admin can reset passwords.' using errcode = '42501'; end if;
  if length(coalesce(pw, '')) < 8 then raise exception 'Password must be at least 8 characters.'; end if;
  update users set password_hash = crypt(pw, gen_salt('bf')) where id = uid;
  delete from sessions where user_id = uid;   -- signs them out everywhere
  return found;
end $$;

-- Signed-in user changes their own password (uid is kept for the website; the session decides whose)
create or replace function vh_change_password(uid int, old_pw text, new_pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare me int := vh_uid(); h text;
begin
  if me is null or me <> uid then return jsonb_build_object('ok', false, 'msg', 'Your session has ended. Sign in again.'); end if;
  select password_hash into h from users where id = me;
  if h is null or h <> crypt(coalesce(old_pw, ''), h) then
    return jsonb_build_object('ok', false, 'msg', 'Current password is incorrect.');
  end if;
  if length(coalesce(new_pw, '')) < 8 then
    return jsonb_build_object('ok', false, 'msg', 'Password must be at least 8 characters.');
  end if;
  update users set password_hash = crypt(new_pw, gen_salt('bf')) where id = me;
  return jsonb_build_object('ok', true);
end $$;

-- Customers and staff may edit their own profile, but only an admin changes role or status
create or replace function vh_users_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if vh_trusted() or vh_has('{ADMIN}') then return new; end if;
  if new.id <> old.id or new.role <> old.role or new.status <> old.status
     or new.created_at <> old.created_at or new.oauth is distinct from old.oauth then
    raise exception 'Only an admin can change roles or account status.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists users_guard on users;
create trigger users_guard before update on users for each row execute function vh_users_guard();

-- ---------------------------------------------------------------- numbering
-- Order and request numbers come from the database so two customers never get the same one
do $$
declare mo int; mr int;
begin
  select coalesce(max(nullif(regexp_replace(ref, '\D', '', 'g'), '')::int), 10000) into mo from orders;
  select coalesce(max(nullif(regexp_replace(ticket, '\D', '', 'g'), '')::int), 10000) into mr from replacements;
  if not exists (select 1 from pg_class where relname = 'vh_order_seq') then execute 'create sequence vh_order_seq'; end if;
  if not exists (select 1 from pg_class where relname = 'vh_rep_seq') then execute 'create sequence vh_rep_seq'; end if;
  perform setval('vh_order_seq', greatest(mo, (select last_value from vh_order_seq)));
  perform setval('vh_rep_seq', greatest(mr, (select last_value from vh_rep_seq)));
end $$;
revoke all on sequence vh_order_seq, vh_rep_seq from anon, authenticated;

create or replace function vh_next_ref(kind text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if vh_uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if kind = 'order' then return 'VH-' || nextval('vh_order_seq'); end if;
  if kind = 'rep' then return 'REP-' || nextval('vh_rep_seq'); end if;
  raise exception 'Unknown kind %', kind;
end $$;

-- How many active orders each upcoming delivery date/time window already has (no customer details)
create or replace function vh_slot_load() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(d, s), '{}'::jsonb) from (
    select d, jsonb_object_agg(slot, n) s from (
      select schedule->>'date' d, schedule->>'slot' slot, count(*) n from orders
       where status <> 'cancelled' and schedule ? 'date'
         and schedule->>'date' >= to_char((now() at time zone 'Asia/Manila') - interval '1 day', 'YYYY-MM-DD')
       group by 1, 2) x
    group by d) y;
$$;

-- ---------------------------------------------------------------- stock
-- Stock change + audit log, used by the triggers below and by staff (restock, adjustments, replacements)
create or replace function vh_move_stock(pid int, change int, why text, who text, strict boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare b int; a int; nm text; un text;
begin
  select stock, name, unit into b, nm, un from products where id = pid for update;
  if b is null then raise exception 'Product % no longer exists.', pid; end if;
  if strict and b + change < 0 then raise exception 'Only % % of % left in stock.', b, un, nm; end if;
  a := greatest(0, b + change);
  update products set stock = a where id = pid;
  insert into stock_log (product_id, sku, name, qty_before, qty_after, delta, reason, done_by)
    select id, sku, name, b, a, a - b, coalesce(why, ''), coalesce(nullif(who, ''), 'System') from products where id = pid;
  return a;
end $$;

create or replace function vh_adjust_stock(pid int, change int, why text, who text) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not (vh_trusted() or vh_has('{ADMIN,INVENTORY_STAFF}')) then
    raise exception 'Only admin or inventory staff can change stock.' using errcode = '42501';
  end if;
  return vh_move_stock(pid, change, why, who, false);
end $$;

-- ---------------------------------------------------------------- orders
-- New order: prices must match the catalog, totals must add up, stock must be there.
create or replace function vh_orders_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare it jsonb; p products; sub numeric := 0; expect numeric;
begin
  if vh_trusted() then return new; end if;
  if new.status not in ('pending', 'unpaid') then raise exception 'A new order must start as pending.'; end if;
  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then raise exception 'The order has no items.'; end if;
  for it in select * from jsonb_array_elements(new.items) loop
    select * into p from products where id = (it->>'id')::int;
    if p.id is null then raise exception 'An item in your cart is no longer sold. Remove it and try again.'; end if;
    if (it->>'qty')::int is null or (it->>'qty')::int < 1 then raise exception 'Invalid quantity for %.', p.name; end if;
    if (it->>'price')::numeric <> p.price then raise exception 'The price of % changed to ₱%. Refresh the page and check your cart.', p.name, p.price; end if;
    sub := sub + p.price * (it->>'qty')::int;
  end loop;
  if abs(new.subtotal - sub) > 0.01 then raise exception 'The order subtotal does not match the items.'; end if;
  if coalesce(new.discount, 0) < 0 or coalesce(new.discount, 0) > round(sub * 0.20, 2) + 0.01 then raise exception 'Invalid discount.'; end if;
  if coalesce(new.fee, 0) not in (0, 149) then raise exception 'Invalid delivery fee.'; end if;
  expect := (sub - coalesce(new.discount, 0)) * 1.12 + coalesce(new.fee, 0);
  if abs(new.total - expect) > 0.05 then raise exception 'The order total does not add up.'; end if;
  new.receipt := null; new.paid_at := null; new.placed_at := now();
  if new.payment is not null then new.payment := new.payment - 'paid' - 'paidAt' || '{"paid": false}'::jsonb; end if;
  return new;
end $$;

-- After a new order is saved, the database takes its stock (all or nothing)
create or replace function vh_orders_take_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare it jsonb;
begin
  for it in select * from jsonb_array_elements(new.items) loop
    perform vh_move_stock((it->>'id')::int, -(it->>'qty')::int, 'Online order ' || new.ref, new.customer, not vh_trusted());
  end loop;
  return null;
end $$;

-- Order changes: customers may only cancel their own pending order; a cancel puts the stock back
create or replace function vh_orders_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare it jsonb; who text;
begin
  if not (vh_trusted() or vh_has('{ADMIN,INVENTORY_STAFF}')) then
    if (to_jsonb(new) - 'status' - 'history' - 'payment') <> (to_jsonb(old) - 'status' - 'history' - 'payment') then
      raise exception 'Only the store can change an order.' using errcode = '42501';
    end if;
    if new.status <> old.status and not (new.status = 'cancelled' and old.status in ('pending', 'unpaid')) then
      raise exception 'You can only cancel an order before the store confirms it.' using errcode = '42501';
    end if;
    if coalesce((new.payment->>'paid')::boolean, false) and not coalesce((old.payment->>'paid')::boolean, false) then
      raise exception 'Only the store can mark an order as paid.' using errcode = '42501';
    end if;
  end if;
  if new.status = 'cancelled' and old.status not in ('cancelled', 'delivered') then
    who := coalesce(nullif(new.history -> -1 ->> 'by', ''), new.customer);
    for it in select * from jsonb_array_elements(old.items) loop
      perform vh_move_stock((it->>'id')::int, (it->>'qty')::int, 'Cancelled order ' || new.ref, who, false);
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists orders_check on orders;
drop trigger if exists orders_stock on orders;
drop trigger if exists orders_change on orders;
create trigger orders_check  before insert on orders for each row execute function vh_orders_insert();
create trigger orders_stock  after  insert on orders for each row execute function vh_orders_take_stock();
create trigger orders_change before update on orders for each row execute function vh_orders_update();

-- One GCash/Maya reference number = one order
create unique index if not exists orders_pay_ref_once on orders (upper(pay_ref))
  where pay_ref is not null and pay_ref <> '' and status <> 'cancelled';

-- ---------------------------------------------------------------- POS sales
create or replace function vh_tx_take_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare it jsonb;
begin
  for it in select * from jsonb_array_elements(new.items) loop
    perform vh_move_stock((it->>'id')::int, -(it->>'qty')::int, 'POS sale ' || new.ref, new.cashier, not vh_trusted());
  end loop;
  return null;
end $$;
drop trigger if exists tx_stock on transactions;
create trigger tx_stock after insert on transactions for each row execute function vh_tx_take_stock();

-- ---------------------------------------------------------------- replacements
create or replace function vh_reps_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if vh_trusted() or vh_has('{ADMIN,INVENTORY_STAFF}') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then raise exception 'A new request must start as pending.'; end if;
    if not exists (select 1 from orders o where o.ref = new.order_ref and o.user_id = new.user_id and o.status = 'delivered'
                     and exists (select 1 from jsonb_array_elements(o.items) i where (i->>'id')::int = new.item_id and (i->>'qty')::int >= new.qty)) then
      raise exception 'You can only request a replacement for an item from your own completed order.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- customer: may only switch a request that is waiting for stock to a refund
  if (to_jsonb(new) - 'status' - 'notes' - 'resolution') <> (to_jsonb(old) - 'status' - 'notes' - 'resolution')
     or not (old.status = 'waiting' and new.status = 'refunding') then
    raise exception 'Only the store can change a request.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists reps_guard on replacements;
create trigger reps_guard before insert or update on replacements for each row execute function vh_reps_guard();

-- ---------------------------------------------------------------- access rules
alter table categories   enable row level security;
alter table products     enable row level security;
alter table users        enable row level security;
alter table orders       enable row level security;
alter table transactions enable row level security;
alter table replacements enable row level security;
alter table stock_log    enable row level security;

drop policy if exists "prototype access" on categories;
drop policy if exists "prototype access" on products;
drop policy if exists "prototype access" on orders;
drop policy if exists "prototype access" on transactions;
drop policy if exists "prototype access" on replacements;
drop policy if exists "prototype read"   on stock_log;
drop policy if exists "prototype insert" on stock_log;
drop policy if exists "prototype read"   on users;
drop policy if exists "prototype update" on users;

do $$
declare t text; pol record;
begin
  -- start clean so running this file again doesn't stack rules
  for pol in select policyname, tablename from pg_policies where schemaname = 'public'
               and tablename in ('categories','products','users','orders','transactions','replacements','stock_log') loop
    execute format('drop policy %I on %I', pol.policyname, pol.tablename);
  end loop;
  -- catalog: everyone reads; admin and inventory staff change it
  foreach t in array array['categories', 'products'] loop
    execute format('create policy "anyone can read" on %I for select using (true)', t);
    execute format('create policy "stock staff add" on %I for insert with check ((select vh_has(''{ADMIN,INVENTORY_STAFF}'')))', t);
    execute format('create policy "stock staff edit" on %I for update using ((select vh_has(''{ADMIN,INVENTORY_STAFF}''))) with check ((select vh_has(''{ADMIN,INVENTORY_STAFF}'')))', t);
    execute format('create policy "stock staff delete" on %I for delete using ((select vh_has(''{ADMIN,INVENTORY_STAFF}'')))', t);
  end loop;
end $$;

-- accounts: your own, or all of them for an admin
create policy "own account or admin" on users for select using (id = (select vh_uid()) or (select vh_has('{ADMIN}')));
create policy "edit own account or admin" on users for update
  using (id = (select vh_uid()) or (select vh_has('{ADMIN}'))) with check (id = (select vh_uid()) or (select vh_has('{ADMIN}')));

-- online orders: customers their own; all staff can read (dashboard, reports); admin and inventory process them
create policy "own orders or staff" on orders for select
  using (user_id = (select vh_uid()) or (select vh_has('{ADMIN,CASHIER,INVENTORY_STAFF}')));
create policy "customers place own orders" on orders for insert
  with check (user_id = (select vh_uid()) and (select vh_role()) = 'CUSTOMER');
create policy "own orders or order staff" on orders for update
  using (user_id = (select vh_uid()) or (select vh_has('{ADMIN,INVENTORY_STAFF}')))
  with check (user_id = (select vh_uid()) or (select vh_has('{ADMIN,INVENTORY_STAFF}')));
create policy "admin deletes orders" on orders for delete using ((select vh_has('{ADMIN}')));

-- POS sales: staff read; admin and cashier ring up sales; only admin edits or deletes
create policy "staff read sales" on transactions for select using ((select vh_has('{ADMIN,CASHIER,INVENTORY_STAFF}')));
create policy "cashier records sales" on transactions for insert with check ((select vh_has('{ADMIN,CASHIER}')));
create policy "admin edits sales" on transactions for update using ((select vh_has('{ADMIN}'))) with check ((select vh_has('{ADMIN}')));
create policy "admin deletes sales" on transactions for delete using ((select vh_has('{ADMIN}')));

-- replacement requests: customers their own; staff all
create policy "own requests or staff" on replacements for select
  using (user_id = (select vh_uid()) or (select vh_has('{ADMIN,CASHIER,INVENTORY_STAFF}')));
create policy "customers file own requests" on replacements for insert
  with check (user_id = (select vh_uid()) and (select vh_role()) = 'CUSTOMER');
create policy "own requests or order staff" on replacements for update
  using (user_id = (select vh_uid()) or (select vh_has('{ADMIN,INVENTORY_STAFF}')))
  with check (user_id = (select vh_uid()) or (select vh_has('{ADMIN,INVENTORY_STAFF}')));
create policy "admin deletes requests" on replacements for delete using ((select vh_has('{ADMIN}')));

-- stock history: staff read; only the database itself writes it
create policy "staff read stock history" on stock_log for select using ((select vh_has('{ADMIN,CASHIER,INVENTORY_STAFF}')));
revoke insert, update, delete on stock_log from anon, authenticated;

-- ---------------------------------------------------------------- staff-only columns
-- products.cost is the store's buying price: with it anyone could work out the margins, so only staff
-- may read it. Guests and staff reach the database with the same public website key (the "anon" role),
-- and staff differ only by their session, which a column privilege can't see. So:
--   1. the website key may read every products column except cost
--      (asking for cost, or for select=*, gets "permission denied for table products");
--   2. signed-in staff (admin, cashier, inventory) read cost through vh_product_costs(), which checks the session.
-- Adding and editing products, cost included, still follows the "stock staff" rules above.
-- threshold (reorder level) and location (aisle) stay readable: the shop shows customers
-- "Low stock" and "Where in store".
-- A column added to products later can't be read by the website until this file is run again.
do $$
declare readable text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into readable
    from pg_attribute
   where attrelid = 'public.products'::regclass and attnum > 0 and not attisdropped and attname <> 'cost';
  -- taking back the read on the whole table also takes back any column reads given before
  revoke select on products from public, anon, authenticated;
  execute format('grant select (%s) on products to anon, authenticated', readable);
end $$;

-- Every product's buying price, for signed-in staff only: guests and customers get no rows
create or replace function vh_product_costs() returns table (id integer, cost numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.cost from products p
   where (select vh_has('{ADMIN,CASHIER,INVENTORY_STAFF}'))
   order by p.id;
$$;

-- ---------------------------------------------------------------- function access
revoke execute on function vh_move_stock(int, int, text, text, boolean), vh_new_session(int, boolean),
  vh_free_username(text), vh_token_hash(text) from public, anon, authenticated;
grant execute on function vh_login(text, text, boolean), vh_logout(), vh_register(jsonb, text, boolean),
  vh_social_login(text, text, jsonb, boolean), vh_create_user(jsonb, text), vh_set_password(int, text),
  vh_change_password(int, text, text), vh_adjust_stock(int, int, text, text), vh_next_ref(text), vh_slot_load(),
  vh_product_costs(), vh_uid(), vh_role(), vh_has(text[]), vh_trusted() to anon, authenticated;

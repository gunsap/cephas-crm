-- =====================================================================
-- Supabase only (run after db/migrations/*). Connects the CRM to
-- Supabase Auth and exposes one gateway function to the browser.
--
-- The gateway runs client SQL as the dedicated role crm_gateway
-- (security definer): it holds only the crm_app grants, row-level
-- security applies to it, and Postgres forbids changing roles inside a
-- security-definer function, so client SQL cannot switch to another role.
-- Only SELECT / WITH / INSERT / UPDATE / DELETE statements are accepted.
--
-- Identity: crm.uid() no longer trusts a setting the client could
-- change. public.crm_exec() looks up the signed-in Supabase user once,
-- before any client SQL runs, and stores the CRM user id in a temporary
-- table that is owned by the database owner and dropped at commit.
-- Client SQL cannot write, drop or replace it, so it cannot pose as
-- another user; every row-level policy and trigger reads crm.uid().
-- =====================================================================
set search_path = crm, public, extensions;

alter table crm.users add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

create or replace function crm.uid() returns uuid language plpgsql stable security definer set search_path = crm, public, extensions as $$
declare u uuid;
begin
  if to_regclass('pg_temp.crm_session_ident') is not null then
    select uid into u from pg_temp.crm_session_ident;
    return u;
  end if;
  -- Browser clients connect through PostgREST (session user "authenticator") and must use crm_exec
  if session_user = 'authenticator' then return null; end if;
  return nullif(current_setting('app.user_id', true), '')::uuid;   -- operators, seed scripts
end $$;

create or replace function crm.is_seeding() returns boolean language sql stable as $$
  select coalesce(current_setting('app.seeding', true), '') = 'on' and session_user <> 'authenticator'
$$;

create or replace function crm.bind_session() returns uuid language plpgsql security definer set search_path = crm, public, extensions as $$
declare u uuid;
begin
  if to_regclass('pg_temp.crm_session_ident') is not null then
    raise exception 'The session is already bound' using errcode = '42501';
  end if;
  select id into u from crm.users where auth_user_id = auth.uid() and is_active;
  if u is null then
    raise exception 'Your sign-in is not linked to an active CRM user' using errcode = '28000';
  end if;
  create temp table crm_session_ident(uid uuid not null) on commit drop;
  insert into crm_session_ident values (u);
  return u;
end $$;
revoke all on function crm.bind_session() from public;

-- One call = one transaction. stmts: [{"sql": "...", "params": [text|null|{"$ref":[stmt,row,col]}]}]
-- $n placeholders become quoted literals, which Postgres types by context like unknown-typed parameters.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_gateway') then create role crm_gateway nologin noinherit; end if;
end $$;
alter role crm_gateway inherit;
grant crm_app to crm_gateway;
grant crm_gateway to current_user;
grant execute on function crm.bind_session() to crm_gateway;

create or replace function public.crm_exec(stmts jsonb, read_only boolean default false)
returns jsonb language plpgsql security definer set search_path = crm, public, extensions as $$
declare
  results jsonb := '[]'::jsonb;
  s jsonb; p jsonb; x jsonb; v text; q text; o text; r jsonb; k int; j int; n int;
  parts text[]; nums int[];
begin
  perform crm.bind_session();
  if read_only then perform set_config('transaction_read_only', 'on', true); end if;
  if jsonb_typeof(stmts) <> 'array' or jsonb_array_length(stmts) > 1000 then raise exception 'Invalid request'; end if;
  for k in 0 .. jsonb_array_length(stmts) - 1 loop
    s := stmts -> k;
    q := regexp_replace(s ->> 'sql', ';\s*$', '');
    p := coalesce(s -> 'params', '[]'::jsonb);
    -- substitute $n in one pass, so a value can never be re-read as a placeholder
    parts := regexp_split_to_array(q, '\$[0-9]+');
    select array_agg(t.m[1]::int order by t.ord) into nums from regexp_matches(q, '\$([0-9]+)', 'g') with ordinality as t(m, ord);
    o := parts[1];
    for j in 1 .. coalesce(array_length(nums, 1), 0) loop
      n := nums[j];
      if n < 1 or n > jsonb_array_length(p) then raise exception 'Missing value for parameter $%', n; end if;
      x := p -> (n - 1);
      if jsonb_typeof(x) = 'object' then
        v := results -> ((x -> '$ref' ->> 0)::int) -> ((x -> '$ref' ->> 1)::int) ->> (x -> '$ref' ->> 2);
      else
        v := p ->> (n - 1);
      end if;
      o := o || quote_nullable(v) || parts[j + 1];
    end loop;
    q := o;
    if q ~* '^\s*(set|reset)\s' and q !~* '^\s*set\s+local\s+statement_timeout\s*=\s*''[0-9]{1,2}s''\s*$' then
      raise exception 'Statement not allowed' using errcode = '42501';
    end if;
    if q ~* '^\s*set\s' or (q ~* '^\s*(insert|update|delete)\s' and q !~* '\sreturning\s') then
      execute q;
      r := '[]'::jsonb;
    else
      execute format('with _r as (%s) select coalesce(jsonb_agg(to_jsonb(_r)), ''[]''::jsonb) from _r', q) into r;
    end if;
    results := results || jsonb_build_array(r);
  end loop;
  return results;
end $$;
grant create on schema public to crm_gateway;
alter function public.crm_exec(jsonb, boolean) owner to crm_gateway;
revoke create on schema public from crm_gateway;
revoke all on function public.crm_exec(jsonb, boolean) from public, anon;
grant execute on function public.crm_exec(jsonb, boolean) to authenticated;


-- ---------------------------------------------------------------------
-- Passwords live in Supabase Auth. Creating a CRM user's password creates
-- (or links) the Auth account; changing it updates Auth and signs the user
-- out of other devices.
-- ---------------------------------------------------------------------
create or replace function crm.set_password(p_user uuid, p_password text) returns void language plpgsql security definer set search_path = crm, public, extensions as $$
declare u crm.users; aid uuid;
begin
  if p_user is distinct from crm.uid() and not crm.is_seeding() then perform crm.require_perm('admin.users'); end if;
  if length(p_password) < 8 then raise exception 'Passwords must be at least 8 characters'; end if;
  select * into u from crm.users where id = p_user;
  if not found then raise exception 'Unknown user'; end if;
  aid := coalesce(u.auth_user_id, (select id from auth.users where lower(email) = lower(u.email)));
  if aid is null then
    aid := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                           created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', aid, 'authenticated', 'authenticated', lower(u.email), crypt(p_password, gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.full_name), now(), now(), '', '', '', '');
    insert into auth.identities(id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), aid, aid::text, jsonb_build_object('sub', aid::text, 'email', lower(u.email), 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = aid;
    if p_user is distinct from crm.uid() then delete from auth.sessions where user_id = aid; end if;
  end if;
  update crm.users set auth_user_id = aid, password_hash = null where id = p_user;
end $$;

-- Keep the Auth e-mail in step with the CRM user record; deactivating a user ends their sessions
create or replace function crm.tg_user_auth_sync() returns trigger language plpgsql security definer set search_path = crm, public, extensions as $$
begin
  if new.auth_user_id is not null and new.email is distinct from old.email then
    update auth.users set email = lower(new.email), updated_at = now() where id = new.auth_user_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', lower(new.email)) where user_id = new.auth_user_id and provider = 'email';
  end if;
  if new.auth_user_id is not null and old.is_active and not new.is_active then
    delete from auth.sessions where user_id = new.auth_user_id;
  end if;
  return new;
end $$;
drop trigger if exists user_auth_sync on crm.users;
create trigger user_auth_sync after update on crm.users for each row execute function crm.tg_user_auth_sync();

-- The browser never needs the old token login on Supabase
revoke execute on function crm.authenticate(text, text) from crm_app, public;
revoke execute on function crm.resolve_session(uuid) from crm_app, public;

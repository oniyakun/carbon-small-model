-- Administrative identities are independent of anonymous devices.
-- Only the server role can use these RPCs. No password, session or audit
-- table is in the exposed schema.
create schema if not exists admin_private;
revoke all on schema admin_private from public, anon, authenticated;
grant usage on schema admin_private to service_role;

create table if not exists admin_private.accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username ~ '^[a-z0-9_.-]{3,40}$'),
  password_digest text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now()
);

create table if not exists admin_private.sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  account_id uuid not null references admin_private.accounts on delete cascade,
  expires_at timestamptz not null default now() + interval '12 hours',
  last_seen timestamptz not null default now()
);

create table if not exists admin_private.attempts (
  bucket text primary key,
  started_at timestamptz not null default now(),
  attempts int not null default 1
);

create table if not exists admin_private.events (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references admin_private.accounts,
  action text not null,
  subject text,
  subject_id uuid,
  note text check (length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists admin_event_time on admin_private.events(created_at desc);
create index if not exists admin_event_subject on admin_private.events(subject, subject_id, created_at desc);

alter table admin_private.accounts enable row level security;
alter table admin_private.sessions enable row level security;
alter table admin_private.attempts enable row level security;
alter table admin_private.events enable row level security;
revoke all on all tables in schema admin_private from public, anon, authenticated;
grant select, insert, update on admin_private.accounts to service_role;
grant select, insert, update, delete on admin_private.sessions, admin_private.attempts to service_role;
grant select, insert on admin_private.events to service_role;

-- Called only from the operator's local provisioning script. Never resets an account.
create or replace function public.admin_provision(p_username text, p_digest text)
returns void language plpgsql security invoker set search_path = pg_catalog, admin_private, pg_temp as $$
begin
  lock table accounts in share row exclusive mode;
  if exists(select 1 from accounts) then raise exception 'ADMIN_EXISTS'; end if;
  insert into accounts(username, password_digest) values(p_username, p_digest);
end;
$$;

create or replace function admin_private.allow_attempt(p_key text, p_limit int)
returns boolean language plpgsql security invoker set search_path = pg_catalog, admin_private, pg_temp as $$
declare
  n int;
begin
  insert into attempts(bucket) values (p_key)
  on conflict (bucket) do update set
    attempts = case when attempts.started_at < now() - interval '10 minutes' then 1 else attempts.attempts + 1 end,
    started_at = case when attempts.started_at < now() - interval '10 minutes' then now() else attempts.started_at end
  returning attempts into n;
  return n <= p_limit;
end;
$$;

create or replace function public.admin_login_attempt(p_username text, p_client text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, admin_private, pg_temp as $$
declare
  credential text;
begin
  delete from attempts where started_at < now() - interval '10 minutes';
  if not allow_attempt('client/' || p_client, 10) then return '{"limited":true}'; end if;
  select password_digest into credential from accounts where username = p_username and enabled;
  if credential is not null and not allow_attempt('account/' || p_username, 30) then
    return '{"limited":true}';
  end if;
  return jsonb_build_object('digest', credential);
end;
$$;

-- Re-check the verified digest under lock to avoid racing a password change.
create or replace function public.admin_start_session(p_username text, p_digest text, p_session text, p_client text)
returns boolean language plpgsql security invoker set search_path = pg_catalog, admin_private, pg_temp as $$
declare
  operator_id uuid;
begin
  select id into operator_id from accounts
    where username = p_username and enabled and password_digest = p_digest for update;
  if operator_id is null then return false; end if;
  delete from sessions where expires_at <= now() or last_seen < now() - interval '1 hour';
  delete from attempts where bucket in ('account/' || p_username, 'client/' || p_client);
  insert into sessions(token_hash, account_id) values(p_session, operator_id);
  insert into events(admin_id, action) values(operator_id, 'login');
  return true;
end;
$$;

create or replace function admin_private.authorize(p_session text)
returns uuid language plpgsql security invoker set search_path = pg_catalog, admin_private, pg_temp as $$
declare
  actor uuid;
begin
  select a.id into actor from sessions s join accounts a on a.id = s.account_id
  where s.token_hash = p_session and a.enabled
    and s.expires_at > now() and s.last_seen > now() - interval '1 hour';
  if actor is null then raise exception 'ADMIN_UNAUTHORIZED'; end if;
  update sessions set last_seen = now()
    where token_hash = p_session and last_seen < now() - interval '1 minute';
  return actor;
end;
$$;

revoke execute on function public.admin_provision(text,text),
  public.admin_login_attempt(text,text), public.admin_start_session(text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_provision(text,text),
  public.admin_login_attempt(text,text), public.admin_start_session(text,text,text,text) to service_role;
revoke execute on all functions in schema admin_private from public, anon, authenticated;
grant execute on all functions in schema admin_private to service_role;

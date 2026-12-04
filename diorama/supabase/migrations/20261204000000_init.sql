-- Diorama schema: orgs, members and the CRM tables, with row-level security.
-- Every CRM row carries org_id, and only members of that org can read or change it.
-- Run once in the Supabase SQL editor, or with `npx supabase db push`.

create schema if not exists private;

-- Orgs and members ------------------------------------------------------------

create table public.orgs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(name) between 1 and 80),
  vertical text not null,
  config jsonb not null, -- copy of the vertical file, editable per org
  timezone text not null default 'America/Toronto',
  transfer_number text,
  el_agent_id text unique, -- the org's ElevenLabs agent; webhooks find the org by it
  phone_e164 text unique,
  plan text not null default 'trial',
  minutes_included integer not null default 30,
  minutes_purchased integer not null default 0,
  minutes_used numeric(10, 2) not null default 0,
  created_at timestamptz not null default now()
);

create table public.members (
  org_id uuid not null references public.orgs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index members_user_id on public.members (user_id);

-- CRM -------------------------------------------------------------------------
-- Links between CRM rows go through (org_id, id), so a row can only point at rows
-- in its own org, even if someone guesses another org's ids.

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  name text,
  phone_e164 text,
  email text,
  address text,
  tags text[] not null default '{}',
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, phone_e164) -- one contact per number per org; caller lookup uses this index
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  contact_id uuid,
  title text not null,
  stage text not null, -- a stage id from the org's config
  service_id text,
  value_cents integer,
  scheduled_at timestamptz,
  station integer, -- chair or bay (stations layout), crew (map layout)
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'cancelled')),
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, contact_id) references public.contacts (org_id, id) on delete set null (contact_id)
);
create index deals_org_scheduled on public.deals (org_id, scheduled_at);
create index deals_contact on public.deals (contact_id);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  contact_id uuid,
  deal_id uuid,
  type text not null check (type in ('call_started', 'call', 'note', 'stage_change', 'booking_request', 'message', 'email')),
  body jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (org_id, contact_id) references public.contacts (org_id, id) on delete cascade,
  foreign key (org_id, deal_id) references public.deals (org_id, id) on delete set null (deal_id)
);
create index activities_org_created on public.activities (org_id, created_at desc);
create index activities_contact on public.activities (contact_id, created_at desc);

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  contact_id uuid,
  el_conversation_id text unique, -- the post-call webhook upserts on this, because it retries
  from_e164 text,
  started_at timestamptz not null default now(),
  duration_sec integer,
  outcome text check (outcome in ('booked', 'lead', 'message', 'faq', 'spam', 'transferred', 'other')),
  summary text,
  data jsonb not null default '{}', -- data collection results
  transcript jsonb,
  created_at timestamptz not null default now(),
  foreign key (org_id, contact_id) references public.contacts (org_id, id) on delete set null (contact_id)
);
create index calls_org_started on public.calls (org_id, started_at desc);
create index calls_contact on public.calls (contact_id);

create function private.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger deals_updated_at before update on public.deals
  for each row execute function private.touch_updated_at();

-- Row-level security ------------------------------------------------------------

-- The orgs the signed-in user belongs to. security definer lets policies read
-- members without running into members' own policy.
create function private.my_org_ids(owner_only boolean default false) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.members
  where user_id = (select auth.uid()) and (not owner_only or role = 'owner')
$$;
revoke execute on function private.my_org_ids from public;
grant usage on schema private to authenticated;
grant execute on function private.my_org_ids to authenticated;

alter table public.orgs enable row level security;
alter table public.members enable row level security;
alter table public.contacts enable row level security;
alter table public.deals enable row level security;
alter table public.activities enable row level security;
alter table public.calls enable row level security;

create policy "Members read their orgs" on public.orgs
  for select to authenticated using (id in (select private.my_org_ids()));
create policy "Owners update their orgs" on public.orgs
  for update to authenticated
  using (id in (select private.my_org_ids(true)))
  with check (id in (select private.my_org_ids(true)));

create policy "Members read their org's members" on public.members
  for select to authenticated using (org_id in (select private.my_org_ids()));

create policy "Members manage their org's contacts" on public.contacts
  for all to authenticated
  using (org_id in (select private.my_org_ids()))
  with check (org_id in (select private.my_org_ids()));
create policy "Members manage their org's deals" on public.deals
  for all to authenticated
  using (org_id in (select private.my_org_ids()))
  with check (org_id in (select private.my_org_ids()));
create policy "Members manage their org's activities" on public.activities
  for all to authenticated
  using (org_id in (select private.my_org_ids()))
  with check (org_id in (select private.my_org_ids()));
create policy "Members manage their org's calls" on public.calls
  for all to authenticated
  using (org_id in (select private.my_org_ids()))
  with check (org_id in (select private.my_org_ids()));

-- Belt and braces on top of the policies. Signed-out visitors can't touch any table.
-- Signed-in users can change only the org settings the Settings screen edits, never
-- the plan, minutes or agent wiring; orgs and members are created by create_org.
revoke all on public.orgs, public.members, public.contacts, public.deals, public.activities, public.calls from anon;
revoke insert, update, delete, truncate on public.orgs from authenticated;
grant update (name, config, timezone, transfer_number) on public.orgs to authenticated;
revoke insert, update, delete, truncate on public.members from authenticated;
revoke truncate on public.contacts, public.deals, public.activities, public.calls from authenticated;

-- Creates an org and makes the signed-in user its owner, in one transaction.
-- Returns the new org's id.
create function public.create_org(org_name text, org_vertical text, org_config jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  new_slug text;
  new_id uuid;
begin
  if uid is null then
    raise exception 'Sign in first';
  end if;
  if (select count(*) from public.members where user_id = uid and role = 'owner') >= 5 then
    raise exception 'You can own up to 5 businesses';
  end if;
  new_slug := trim(both '-' from regexp_replace(lower(org_name), '[^a-z0-9]+', '-', 'g'));
  if new_slug = '' then
    new_slug := 'business';
  end if;
  if exists (select 1 from public.orgs where slug = new_slug) then
    new_slug := new_slug || '-' || substr(md5(gen_random_uuid()::text), 1, 5);
  end if;
  insert into public.orgs (slug, name, vertical, config)
  values (new_slug, trim(org_name), org_vertical, org_config)
  returning id into new_id;
  insert into public.members (org_id, user_id, role) values (new_id, uid, 'owner');
  return new_id;
end $$;
revoke execute on function public.create_org from public, anon;
grant execute on function public.create_org to authenticated;

-- Realtime: the 3D view and boards subscribe to these. Policies above still apply.
alter publication supabase_realtime add table public.deals, public.calls, public.activities;

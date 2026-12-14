-- STAGED CRM foundation; apply ONLY in disposable CI until identity binding, review and migration approval.
-- Existing leads remain denied to anon/authenticated. No public CRM writes are enabled.
create table private.crm_sellers (
  user_id uuid primary key,
  partner_agent_id uuid not null unique references public.partner_agents(id) on delete restrict,
  enabled boolean not null default false
);
alter table private.crm_sellers enable row level security;
revoke all on private.crm_sellers from public, anon, authenticated;
grant select on private.crm_sellers to service_role;

alter table public.leads
  add column cvr_number text,
  add column cvr_source text,
  add column cvr_retrieved_at timestamptz,
  add column cvr_snapshot jsonb,
  add column crm_seller_user_id uuid references private.crm_sellers(user_id) on delete restrict,
  add constraint leads_cvr_capture_consistent check (
    (cvr_number is null and cvr_source is null and cvr_retrieved_at is null and cvr_snapshot is null and crm_seller_user_id is null)
    or
    (cvr_number is not null and cvr_number ~ '^[1-9][0-9]{7}
      and crm_seller_user_id is not null and partner_id is not null and partner_agent_id is not null)
  );
create unique index leads_crm_unique_cvr_idx on public.leads(cvr_number) where cvr_number is not null;
create index leads_crm_active_seller_idx on public.leads(crm_seller_user_id)
  where status in ('new','qualified','audit','offered');

create table private.crm_capture_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete restrict,
  actor_user_id uuid not null references private.crm_sellers(user_id) on delete restrict,
  action text not null check (action='capture_verified_cvr'),
  created_at timestamptz not null default now()
);
alter table private.crm_capture_events enable row level security;
revoke all on private.crm_capture_events from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert on public.leads to service_role;
grant select on public.partner_agents, public.partners to service_role;
grant insert on private.crm_capture_events to service_role;

-- ONLY the authenticated server, after verifying the real Auth identity and refetching
-- public CVR data, may call this RPC using its service role. No browser/user role grant.
-- No arbitrary seller selection; the server derives p_actor from auth.getUser().
create function public.crm_capture_verified_cvr(
  p_actor uuid, p_cvr text, p_name text, p_snapshot jsonb, p_retrieved_at timestamptz
) returns table(outcome text, lead_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
  v_agent uuid; v_partner uuid; v_existing uuid; v_owner uuid; v_existing_agent uuid; v_existing_partner uuid; v_created uuid;
begin
  if p_actor is null or p_cvr is null or p_cvr !~ '^[1-9][0-9]{7}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 500
    or p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or octet_length(p_snapshot::text)>16384
    or (p_snapshot - array['companyForm','started','ceased','address','city','municipality','branches','advertisingProtection','registerStatus']) <> '{}'::jsonb
    or p_retrieved_at is null or p_retrieved_at < now()-interval '10 minutes' or p_retrieved_at > now()+interval '1 minute'
    or coalesce(p_snapshot->>'advertisingProtection','unknown') not in ('protected','unprotected','unknown')
  then return query select 'invalid'::text,null::uuid; return; end if;

  select s.partner_agent_id,a.partner_id into v_agent,v_partner
    from private.crm_sellers s
    join public.partner_agents a on a.id=s.partner_agent_id
    join public.partners p on p.id=a.partner_id
    where s.user_id=p_actor and s.enabled and a.active and p.status='active';
  if not found then return query select 'not_authorized'::text,null::uuid; return; end if;

  -- Serialize per seller; unique CVR index independently protects cross-seller races.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gainora.crm.seller:'||p_actor::text,0));
  select l.id,l.crm_seller_user_id,l.partner_agent_id,l.partner_id into v_existing,v_owner,v_existing_agent,v_existing_partner from public.leads l where l.cvr_number=p_cvr;
  if found then
    if v_owner=p_actor and v_existing_agent=v_agent and v_existing_partner=v_partner then return query select 'already_saved'::text,v_existing;
    else return query select 'unavailable'::text,null::uuid;
    end if; return;
  end if;

  if (select count(*) from public.leads l where l.crm_seller_user_id=p_actor and l.status in ('new','qualified','audit','offered'))>=20
    then return query select 'limit_reached'::text,null::uuid; return; end if;

  insert into public.leads (company_name,partner_id,partner_agent_id,status,cvr_number,cvr_source,cvr_retrieved_at,cvr_snapshot,crm_seller_user_id)
    values (btrim(p_name),v_partner,v_agent,'new',p_cvr,'Datafordeleren CVR',p_retrieved_at,p_snapshot,p_actor)
    on conflict (cvr_number) where cvr_number is not null do nothing
    returning id into v_created;
  if v_created is null then return query select 'unavailable'::text,null::uuid; return; end if;
  insert into private.crm_capture_events(lead_id,actor_user_id,action)
    values (v_created,p_actor,'capture_verified_cvr');
  return query select 'saved'::text,v_created;
end $$;
revoke all on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz) to service_role;
 and cvr_source is not null and cvr_source = 'Datafordeleren CVR'
      and cvr_retrieved_at is not null and cvr_snapshot is not null and jsonb_typeof(cvr_snapshot)='object'
      and crm_seller_user_id is not null and partner_id is not null and partner_agent_id is not null)
  );
create unique index leads_crm_unique_cvr_idx on public.leads(cvr_number) where cvr_number is not null;
create index leads_crm_active_seller_idx on public.leads(crm_seller_user_id)
  where status in ('new','qualified','audit','offered');

create table private.crm_capture_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete restrict,
  actor_user_id uuid not null references private.crm_sellers(user_id) on delete restrict,
  action text not null check (action='capture_verified_cvr'),
  created_at timestamptz not null default now()
);
alter table private.crm_capture_events enable row level security;
revoke all on private.crm_capture_events from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert on public.leads to service_role;
grant select on public.partner_agents, public.partners to service_role;
grant insert on private.crm_capture_events to service_role;

-- ONLY the authenticated server, after verifying the real Auth identity and refetching
-- public CVR data, may call this RPC using its service role. No browser/user role grant.
-- No arbitrary seller selection; the server derives p_actor from auth.getUser().
create function public.crm_capture_verified_cvr(
  p_actor uuid, p_cvr text, p_name text, p_snapshot jsonb, p_retrieved_at timestamptz
) returns table(outcome text, lead_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
  v_agent uuid; v_partner uuid; v_existing uuid; v_owner uuid; v_existing_agent uuid; v_existing_partner uuid; v_created uuid;
begin
  if p_actor is null or p_cvr is null or p_cvr !~ '^[1-9][0-9]{7}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 500
    or p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or octet_length(p_snapshot::text)>16384
    or (p_snapshot - array['companyForm','started','ceased','address','city','municipality','branches','advertisingProtection','registerStatus']) <> '{}'::jsonb
    or p_retrieved_at is null or p_retrieved_at < now()-interval '10 minutes' or p_retrieved_at > now()+interval '1 minute'
    or coalesce(p_snapshot->>'advertisingProtection','unknown') not in ('protected','unprotected','unknown')
  then return query select 'invalid'::text,null::uuid; return; end if;

  select s.partner_agent_id,a.partner_id into v_agent,v_partner
    from private.crm_sellers s
    join public.partner_agents a on a.id=s.partner_agent_id
    join public.partners p on p.id=a.partner_id
    where s.user_id=p_actor and s.enabled and a.active and p.status='active';
  if not found then return query select 'not_authorized'::text,null::uuid; return; end if;

  -- Serialize per seller; unique CVR index independently protects cross-seller races.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gainora.crm.seller:'||p_actor::text,0));
  select l.id,l.crm_seller_user_id,l.partner_agent_id,l.partner_id into v_existing,v_owner,v_existing_agent,v_existing_partner from public.leads l where l.cvr_number=p_cvr;
  if found then
    if v_owner=p_actor and v_existing_agent=v_agent and v_existing_partner=v_partner then return query select 'already_saved'::text,v_existing;
    else return query select 'unavailable'::text,null::uuid;
    end if; return;
  end if;

  if (select count(*) from public.leads l where l.crm_seller_user_id=p_actor and l.status in ('new','qualified','audit','offered'))>=20
    then return query select 'limit_reached'::text,null::uuid; return; end if;

  insert into public.leads (company_name,partner_id,partner_agent_id,status,cvr_number,cvr_source,cvr_retrieved_at,cvr_snapshot,crm_seller_user_id)
    values (btrim(p_name),v_partner,v_agent,'new',p_cvr,'Datafordeleren CVR',p_retrieved_at,p_snapshot,p_actor)
    on conflict (cvr_number) where cvr_number is not null do nothing
    returning id into v_created;
  if v_created is null then return query select 'unavailable'::text,null::uuid; return; end if;
  insert into private.crm_capture_events(lead_id,actor_user_id,action)
    values (v_created,p_actor,'capture_verified_cvr');
  return query select 'saved'::text,v_created;
end $$;
revoke all on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz) to service_role;

-- Schema-only fixture from the existing isolated CRM migration history; no customer or identity rows. CI ONLY.
create schema private;
revoke all on schema private from public,anon,authenticated;
create table public.partners(id uuid primary key default gen_random_uuid(),name text not null,partner_type text not null check(partner_type in ('referral','strategic','agency','adviser','other')),status text not null default 'pending' check(status in ('pending','active','paused','terminated')));
create table public.partner_agents(id uuid primary key default gen_random_uuid(),partner_id uuid not null references public.partners(id) on delete restrict,name text not null,active boolean not null default false);
create table public.leads(id uuid primary key default gen_random_uuid(),company_name text not null,partner_id uuid references public.partners(id) on delete restrict,partner_agent_id uuid references public.partner_agents(id) on delete restrict,status text not null default 'new' check(status in ('new','qualified','audit','offered','won','lost')),created_at timestamptz not null default now());
alter table public.partners enable row level security;
alter table public.partner_agents enable row level security;
alter table public.leads enable row level security;
revoke all on public.partners,public.partner_agents,public.leads from public,anon,authenticated;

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

-- Explicit, separately provisioned internal assignment-manager capability. Not inferred from email or UI.
create table private.crm_assignment_managers (user_id uuid primary key, enabled boolean not null default false);
alter table private.crm_assignment_managers enable row level security;
revoke all on private.crm_assignment_managers from public, anon, authenticated;
grant select on private.crm_assignment_managers to service_role;

alter table public.leads
  add column cvr_number text,
  add column cvr_source text,
  add column cvr_retrieved_at timestamptz,
  add column cvr_snapshot jsonb,
  add column crm_seller_user_id uuid references private.crm_sellers(user_id) on delete restrict,
  add constraint leads_cvr_capture_consistent check (
    (cvr_number is null and cvr_source is null and cvr_retrieved_at is null and cvr_snapshot is null and crm_seller_user_id is null)
    or
    (cvr_number is not null and cvr_number ~ '^[1-9][0-9]{7}$' and cvr_source is not null and cvr_source = 'Datafordeleren CVR'
      and cvr_retrieved_at is not null and cvr_snapshot is not null and jsonb_typeof(cvr_snapshot)='object'
      and crm_seller_user_id is not null and partner_id is not null and partner_agent_id is not null)
  );
create unique index leads_crm_unique_cvr_idx on public.leads(cvr_number) where cvr_number is not null;
create index leads_crm_active_seller_idx on public.leads(crm_seller_user_id)
  where status in ('new','qualified','audit','offered');

create table private.crm_capture_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete restrict,
  actor_user_id uuid not null,
  assigned_seller_user_id uuid not null references private.crm_sellers(user_id) on delete restrict,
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
-- The server derives p_actor from auth.getUser(). Only explicit assignment managers can select another approved seller.
create function public.crm_capture_verified_cvr(
  p_actor uuid, p_cvr text, p_name text, p_snapshot jsonb, p_retrieved_at timestamptz, p_assignee uuid default null
) returns table(outcome text, lead_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
  v_target uuid; v_agent uuid; v_partner uuid; v_existing uuid; v_owner uuid; v_existing_agent uuid; v_existing_partner uuid; v_created uuid;
begin
  if p_actor is null or p_cvr is null or p_cvr !~ '^[1-9][0-9]{7}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 500
    or p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or octet_length(p_snapshot::text)>16384
    or (p_snapshot - array['companyForm','started','ceased','address','city','municipality','branches','advertisingProtection','registerStatus']) <> '{}'::jsonb
    or p_retrieved_at is null or p_retrieved_at < now()-interval '10 minutes' or p_retrieved_at > now()+interval '1 minute'
    or coalesce(p_snapshot->>'advertisingProtection','unknown') not in ('protected','unprotected','unknown')
  then return query select 'invalid'::text,null::uuid; return; end if;

  v_target:=coalesce(p_assignee,p_actor);
  if v_target<>p_actor and not exists (select 1 from private.crm_assignment_managers m where m.user_id=p_actor and m.enabled) then
    return query select 'not_authorized'::text,null::uuid; return;
  end if;

  select s.partner_agent_id,a.partner_id into v_agent,v_partner
    from private.crm_sellers s
    join public.partner_agents a on a.id=s.partner_agent_id
    join public.partners p on p.id=a.partner_id
    where s.user_id=v_target and s.enabled and a.active and p.status='active';
  if not found then return query select 'not_authorized'::text,null::uuid; return; end if;

  -- Serialize per seller; unique CVR index independently protects cross-seller races.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gainora.crm.seller:'||v_target::text,0));
  select l.id,l.crm_seller_user_id,l.partner_agent_id,l.partner_id into v_existing,v_owner,v_existing_agent,v_existing_partner from public.leads l where l.cvr_number=p_cvr;
  if found then
    if v_owner=v_target and v_existing_agent=v_agent and v_existing_partner=v_partner then return query select 'already_saved'::text,v_existing;
    else return query select 'unavailable'::text,null::uuid;
    end if; return;
  end if;

  if (select count(*) from public.leads l where l.crm_seller_user_id=v_target and l.status in ('new','qualified','audit','offered'))>=20
    then return query select 'limit_reached'::text,null::uuid; return; end if;

  insert into public.leads (company_name,partner_id,partner_agent_id,status,cvr_number,cvr_source,cvr_retrieved_at,cvr_snapshot,crm_seller_user_id)
    values (btrim(p_name),v_partner,v_agent,'new',p_cvr,'Datafordeleren CVR',p_retrieved_at,p_snapshot,v_target)
    on conflict (cvr_number) where cvr_number is not null do nothing
    returning id into v_created;
  if v_created is null then return query select 'unavailable'::text,null::uuid; return; end if;
  insert into private.crm_capture_events(lead_id,actor_user_id,assigned_seller_user_id,action)
    values (v_created,p_actor,v_target,'capture_verified_cvr');
  return query select 'saved'::text,v_created;
end $$;
revoke all on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid) to service_role;

-- Server-only selector: only active registered sellers, restricted to self unless explicitly a manager.
create function public.crm_capture_sellers(p_actor uuid)
returns table(seller_id uuid,seller_name text)
language sql stable security invoker set search_path=''
as $$
 select s.user_id,a.name
 from private.crm_sellers s
 join public.partner_agents a on a.id=s.partner_agent_id
 join public.partners p on p.id=a.partner_id
 where s.enabled and a.active and p.status='active'
   and (s.user_id=p_actor or exists(select 1 from private.crm_assignment_managers m where m.user_id=p_actor and m.enabled))
 order by a.name,s.user_id;
$$;
revoke all on function public.crm_capture_sellers(uuid) from public,anon,authenticated;
grant execute on function public.crm_capture_sellers(uuid) to service_role;

-- Pilot candidates are distinct from confirmed/activated pilots. No customer data or consent is implied.
create table private.crm_pilot_candidates (
  lead_id uuid primary key references public.leads(id) on delete restrict,
  created_by uuid not null,
  seller_user_id uuid not null references private.crm_sellers(user_id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table private.crm_pilot_candidates enable row level security;
revoke all on private.crm_pilot_candidates from public,anon,authenticated;
grant select,insert on private.crm_pilot_candidates to service_role;

create function public.crm_register_pilot_candidate(
  p_actor uuid,p_cvr text,p_name text,p_snapshot jsonb,p_retrieved_at timestamptz,p_assignee uuid default null
) returns table(outcome text, lead_id uuid)
language plpgsql security invoker set search_path=''
as $$
declare v_capture record; v_target uuid; v_inserted uuid;
begin
  v_target:=coalesce(p_assignee,p_actor);
  select * into v_capture from public.crm_capture_verified_cvr(p_actor,p_cvr,p_name,p_snapshot,p_retrieved_at,p_assignee);
  if v_capture.outcome not in ('saved','already_saved') then
    return query select v_capture.outcome,null::uuid; return;
  end if;
  if not exists(select 1 from public.leads l where l.id=v_capture.lead_id and l.crm_seller_user_id=v_target and l.status in ('new','qualified','audit','offered')) then
    return query select 'unavailable'::text,null::uuid; return;
  end if;
  insert into private.crm_pilot_candidates(lead_id,created_by,seller_user_id)
  values(v_capture.lead_id,p_actor,v_target) on conflict do nothing returning crm_pilot_candidates.lead_id into v_inserted;
  return query select (case when v_inserted is null then 'already_pilot' else 'pilot_saved' end)::text,v_capture.lead_id;
end $$;
revoke all on function public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid) to service_role;

create function public.crm_list_pilot_candidates(p_actor uuid)
returns table(lead_id uuid,company_name text,cvr_number text,seller_name text,lead_status text,registered_at timestamptz)
language sql stable security invoker set search_path=''
as $$
 select l.id,l.company_name,l.cvr_number,a.name,l.status::text,c.created_at
 from private.crm_pilot_candidates c
 join public.leads l on l.id=c.lead_id and l.crm_seller_user_id=c.seller_user_id
 join private.crm_sellers s on s.user_id=c.seller_user_id
 join public.partner_agents a on a.id=s.partner_agent_id and l.partner_agent_id=a.id and l.partner_id=a.partner_id
 join public.partners p on p.id=a.partner_id
 where s.enabled and a.active and p.status='active'
 and (c.seller_user_id=p_actor or exists(select 1 from private.crm_assignment_managers m where m.user_id=p_actor and m.enabled))
 order by c.created_at desc,l.id
 limit 100;
$$;
revoke all on function public.crm_list_pilot_candidates(uuid) from public,anon,authenticated;
grant execute on function public.crm_list_pilot_candidates(uuid) to service_role;

create function public.crm_list_leads(p_actor uuid)
returns table(lead_id uuid,company_name text,cvr_number text,seller_name text,lead_status text,registered_at timestamptz,pilot boolean)
language sql stable security invoker set search_path=''
as $$
 select l.id,l.company_name,l.cvr_number,a.name,l.status::text,l.created_at,(c.lead_id is not null)
 from public.leads l
 join private.crm_sellers s on s.user_id=l.crm_seller_user_id
 join public.partner_agents a on a.id=s.partner_agent_id and l.partner_agent_id=a.id and l.partner_id=a.partner_id
 join public.partners p on p.id=a.partner_id
 left join private.crm_pilot_candidates c on c.lead_id=l.id and c.seller_user_id=s.user_id
 where s.enabled and a.active and p.status='active'
 and (s.user_id=p_actor or exists(select 1 from private.crm_assignment_managers m where m.user_id=p_actor and m.enabled))
 order by l.created_at desc,l.id limit 100;
$$;
revoke all on function public.crm_list_leads(uuid) from public,anon,authenticated;
grant execute on function public.crm_list_leads(uuid) to service_role;

-- Reproduce the broader public service-role grants observed in the isolated hosted project.
grant all on public.partners,public.partner_agents,public.leads to service_role;

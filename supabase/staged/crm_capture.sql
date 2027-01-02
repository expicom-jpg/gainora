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

-- Serialize authorized writes against access changes without granting UPDATE on
-- identity/partner mapping tables to the CRM service. Shared write-side lock
-- permits independent CRM writes; exclusive statement triggers wait for writes
-- already in flight and block new writes until the access change commits.
-- Never use a stale transaction snapshot for a write after waiting.
create function private.crm_guard_access_change() returns trigger
language plpgsql security invoker set search_path=''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gainora.crm.access',0));
  return null;
end $$;
revoke all on function private.crm_guard_access_change() from public,anon,authenticated;

create trigger crm_guard_seller_access before update or delete or truncate on private.crm_sellers
  for each statement execute function private.crm_guard_access_change();
create trigger crm_guard_manager_access before update or delete or truncate on private.crm_assignment_managers
  for each statement execute function private.crm_guard_access_change();
create trigger crm_guard_agent_access before update or delete or truncate on public.partner_agents
  for each statement execute function private.crm_guard_access_change();
create trigger crm_guard_partner_access before update or delete or truncate on public.partners
  for each statement execute function private.crm_guard_access_change();
-- Scope also includes the existing lead owner, partner, agent and status.
create trigger crm_guard_lead_access before update or delete or truncate on public.leads
  for each statement execute function private.crm_guard_access_change();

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

  -- At READ COMMITTED, subsequent commands observe the access change if
  -- it committed first. At stricter isolation a pre-existing snapshot could
  -- be stale, so reject rather than authorize a write on that snapshot.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    return query select 'not_authorized'::text,null::uuid; return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('gainora.crm.access',0));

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

-- Synthetic-only company card extension. No production migration is authorized.
create table private.crm_company_cards (
  lead_id uuid primary key references public.leads(id) on delete restrict,
  contact_name text not null default '' check (char_length(contact_name)<=120),
  contact_email text not null default '' check (char_length(contact_email)<=254),
  contact_phone text not null default '' check (char_length(contact_phone)<=40),
  notes text not null default '' check (char_length(notes)<=2000),
  next_meeting date,
  revision integer not null check (revision>0)
);
alter table private.crm_company_cards enable row level security;
revoke all on private.crm_company_cards from public,anon,authenticated;
grant select,insert,update on private.crm_company_cards to service_role;

create table private.crm_company_card_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete restrict,
  actor_user_id uuid not null,
  revision integer not null,
  created_at timestamptz not null default now()
);
alter table private.crm_company_card_events enable row level security;
revoke all on private.crm_company_card_events from public,anon,authenticated;
grant insert on private.crm_company_card_events to service_role;

create function private.crm_company_card_allowed(p_actor uuid,p_lead uuid) returns boolean
language sql stable security invoker set search_path=''
as $$
 select exists (
   select 1 from public.leads l
   join private.crm_sellers s on s.user_id=l.crm_seller_user_id
   join public.partner_agents a on a.id=s.partner_agent_id and l.partner_agent_id=a.id and l.partner_id=a.partner_id
   join public.partners p on p.id=a.partner_id
   where l.id=p_lead and s.enabled and a.active and p.status='active'
     and (s.user_id=p_actor or exists(select 1 from private.crm_assignment_managers m where m.user_id=p_actor and m.enabled))
 );
$$;
revoke all on function private.crm_company_card_allowed(uuid,uuid) from public,anon,authenticated;
grant execute on function private.crm_company_card_allowed(uuid,uuid) to service_role;

create function public.crm_get_company_card(p_actor uuid,p_lead uuid)
returns table(contact_name text,contact_email text,contact_phone text,notes text,next_meeting date,revision integer)
language sql stable security invoker set search_path=''
as $$
 select coalesce(c.contact_name,''),coalesce(c.contact_email,''),coalesce(c.contact_phone,''),coalesce(c.notes,''),c.next_meeting,coalesce(c.revision,0)
 from (select p_lead as id) l left join private.crm_company_cards c on c.lead_id=l.id
 where private.crm_company_card_allowed(p_actor,p_lead);
$$;
revoke all on function public.crm_get_company_card(uuid,uuid) from public,anon,authenticated;
grant execute on function public.crm_get_company_card(uuid,uuid) to service_role;

create function public.crm_save_company_card(p_actor uuid,p_lead uuid,p_revision integer,p_contact_name text,p_contact_email text,p_contact_phone text,p_notes text,p_next_meeting date)
returns text language plpgsql security invoker set search_path=''
as $$
declare v_revision integer;
begin
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then return 'unavailable'; end if;
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('gainora.crm.access',0));
  if not private.crm_company_card_allowed(p_actor,p_lead) then return 'unavailable'; end if;
  if p_revision is null or p_revision<0 or p_revision>=2147483647
    or p_contact_name is null or char_length(p_contact_name)>120
    or p_contact_email is null or char_length(p_contact_email)>254
    or p_contact_phone is null or char_length(p_contact_phone)>40
    or p_notes is null or char_length(p_notes)>2000
  then return 'invalid'; end if;
  -- Serialize edits per company. Recheck permissions before writing.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gainora.crm.company:'||p_lead::text,0));
  if not private.crm_company_card_allowed(p_actor,p_lead) then return 'unavailable'; end if;
  select c.revision into v_revision from private.crm_company_cards c where c.lead_id=p_lead;
  if coalesce(v_revision,0)<>p_revision then return 'conflict'; end if;
  insert into private.crm_company_cards(lead_id,contact_name,contact_email,contact_phone,notes,next_meeting,revision)
    values(p_lead,p_contact_name,p_contact_email,p_contact_phone,p_notes,p_next_meeting,p_revision+1)
  on conflict (lead_id) do update set contact_name=excluded.contact_name,contact_email=excluded.contact_email,
    contact_phone=excluded.contact_phone,notes=excluded.notes,next_meeting=excluded.next_meeting,revision=excluded.revision;
  -- Record actor, target and revision, never copy contact/notes into audit.
  insert into private.crm_company_card_events(lead_id,actor_user_id,revision) values(p_lead,p_actor,p_revision+1);
  return 'saved';
end $$;
revoke all on function public.crm_save_company_card(uuid,uuid,integer,text,text,text,text,date) from public,anon,authenticated;
grant execute on function public.crm_save_company_card(uuid,uuid,integer,text,text,text,text,date) to service_role;

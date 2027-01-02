-- STAGED incremental upgrade; NEVER run against Gainora 2.0 or a live database
-- before explicit CRM-only authorization, independent QA and rollout/rollback gate.
-- Origin: actual isolated CRM migration history (20261215163328, 20261215163427).
-- This file is a transaction. No existing rows, seller bindings or customer data
-- are modified. Existing tables are NOT recreated.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
-- Fail closed on missing/different installed foundation, existing partial upgrade, or unprotected tables.
do $$
declare rel text;
begin
  foreach rel in array array['private.crm_sellers','private.crm_assignment_managers',
    'private.crm_capture_events','private.crm_pilot_candidates','public.partners','public.partner_agents','public.leads']
  loop
    if to_regclass(rel) is null then raise exception 'Missing CRM foundation: %',rel; end if;
    if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass(rel) and relrowsecurity) then
      raise exception 'RLS missing: %',rel;
    end if;
    if has_table_privilege('anon',rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      or has_table_privilege('authenticated',rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      or has_any_column_privilege('anon',rel,'SELECT,INSERT,UPDATE,REFERENCES')
      or has_any_column_privilege('authenticated',rel,'SELECT,INSERT,UPDATE,REFERENCES')
    then raise exception 'Unexpected browser role privilege: %',rel; end if;
  end loop;
  if to_regclass('private.crm_company_cards') is not null or to_regclass('private.crm_company_card_events') is not null
     or to_regprocedure('private.crm_guard_access_change()') is not null
     or to_regprocedure('public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid)') is null
     or to_regprocedure('public.crm_list_leads(uuid)') is null
     or not exists(select 1 from pg_catalog.pg_attribute where attrelid='public.leads'::regclass
                    and attname='crm_seller_user_id' and not attisdropped)
     then raise exception 'Foundation differs or upgrade already installed'; end if;
end $$;

-- Existing hosted service_role has broad direct grants on public partner and
-- lead tables. Tighten this isolated CRM database to only the privileges used
-- by the existing server-only RPCs; partner/role administration remains owner
-- controlled. Verify no other authorized consumer before hosted application.
revoke all on public.partners,public.partner_agents,public.leads from service_role;
grant select on public.partners,public.partner_agents to service_role;
grant select,insert on public.leads to service_role;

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

create or replace function public.crm_capture_verified_cvr(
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

-- New tables may receive default service-role grants from Supabase; restrict
-- privileges explicitly so audit rows cannot be modified by the app credential.
revoke all on private.crm_company_cards,private.crm_company_card_events from service_role;
grant select,insert,update on private.crm_company_cards to service_role;
grant insert on private.crm_company_card_events to service_role;
-- PostgreSQL 17 MAINTAIN is an independent table privilege: check it as well.
-- Abort instead of committing if inherited/default grants defeat the plan.
do $$
declare rel text; role_name text; sig text;
begin
  foreach rel in array array['private.crm_company_cards','private.crm_company_card_events',
    'private.crm_sellers','private.crm_assignment_managers','private.crm_capture_events',
    'private.crm_pilot_candidates','public.partners','public.partner_agents','public.leads'] loop
    if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass(rel) and relrowsecurity) then
      raise exception 'New CRM RLS missing: %',rel;
    end if;
    foreach role_name in array array['anon','authenticated'] loop
      if has_table_privilege(role_name,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
         or has_any_column_privilege(role_name,rel,'SELECT,INSERT,UPDATE,REFERENCES') then
        raise exception 'Unexpected new CRM table grant: % %',role_name,rel;
      end if;
    end loop;
  end loop;
  foreach sig in array array['public.crm_capture_verified_cvr(uuid,text,text,jsonb,timestamptz,uuid)',
    'public.crm_capture_sellers(uuid)','public.crm_list_leads(uuid)','public.crm_list_pilot_candidates(uuid)',
    'public.crm_register_pilot_candidate(uuid,text,text,jsonb,timestamptz,uuid)',
    'public.crm_get_company_card(uuid,uuid)','public.crm_save_company_card(uuid,uuid,integer,text,text,text,text,date)',
    'private.crm_company_card_allowed(uuid,uuid)'] loop
    if has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('authenticated',sig,'EXECUTE')
       or not has_function_privilege('service_role',sig,'EXECUTE') then
      raise exception 'Unexpected CRM RPC grant: %',sig;
    end if;
  end loop;
  if has_table_privilege('service_role','public.partners','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','public.partner_agents','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','public.leads','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_company_card_events','SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_company_cards','DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_capture_events','SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_sellers','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_assignment_managers','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_table_privilege('service_role','private.crm_pilot_candidates','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     or has_any_column_privilege('service_role','public.partners','INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','public.partner_agents','INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','public.leads','UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','private.crm_company_cards','REFERENCES')
     or has_any_column_privilege('service_role','private.crm_company_card_events','SELECT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','private.crm_capture_events','SELECT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','private.crm_sellers','INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','private.crm_assignment_managers','INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('service_role','private.crm_pilot_candidates','UPDATE,REFERENCES')
  then raise exception 'Unexpected service role privilege'; end if;
end $$;
commit;

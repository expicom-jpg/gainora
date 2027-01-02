-- Disposable CI only. Verify complete synthetic rows after incremental upgrade.
do $$
begin
  if (select count(*) from crm_upgrade_fixture.baseline)<>7 then
    raise exception 'Missing pre-upgrade fixture rows';
  end if;
  if exists(
    with current_rows as (
      select 'partners' table_name,to_jsonb(x) row_json from public.partners x
      union all select 'partner_agents',to_jsonb(x) from public.partner_agents x
      union all select 'leads',to_jsonb(x) from public.leads x
      union all select 'crm_sellers',to_jsonb(x) from private.crm_sellers x
      union all select 'crm_managers',to_jsonb(x) from private.crm_assignment_managers x
      union all select 'crm_capture_events',to_jsonb(x) from private.crm_capture_events x
      union all select 'crm_pilot_candidates',to_jsonb(x) from private.crm_pilot_candidates x)
    (select * from current_rows except select * from crm_upgrade_fixture.baseline)
    union all
    (select * from crm_upgrade_fixture.baseline except select * from current_rows)
  ) then raise exception 'Pre-upgrade rows changed'; end if;
  if has_table_privilege('service_role','public.partners','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('service_role','public.partner_agents','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('service_role','public.leads','UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('service_role','private.crm_company_card_events','SELECT,UPDATE,DELETE,TRUNCATE')
  then raise exception 'Service credential retains direct excess rights'; end if;
  if exists (
    select 1 from unnest(array['public.partners','public.partner_agents','public.leads',
      'private.crm_sellers','private.crm_assignment_managers','private.crm_capture_events',
      'private.crm_pilot_candidates','private.crm_company_cards','private.crm_company_card_events']) rel
    cross join unnest(array['anon','authenticated','service_role']) role_name
    where has_table_privilege(role_name,rel,'MAINTAIN')
  ) then raise exception 'Unexpected PostgreSQL 17 MAINTAIN privilege after upgrade'; end if;
  raise notice 'PASS PostgreSQL 17 MAINTAIN denied to all three app roles on all nine CRM tables';
  raise notice 'PASS historical CRM upgrade preserves all seven synthetic rows and narrows excessive grants';
end $$;

begin;
set local role service_role;
do $$
declare actor uuid:='00000000-0000-4000-8000-000000000821'; id uuid:='00000000-0000-4000-8000-000000000831'; r record;
begin
  select * into r from public.crm_list_leads(actor);
  if r.lead_id is distinct from id or r.pilot is distinct from true then raise exception 'Existing pilot no longer available'; end if;
  if public.crm_save_company_card(actor,id,0,'Synthetic Contact','fixture@example.invalid','','Synthetic meeting','2027-01-05') is distinct from 'saved' then raise exception 'Existing lead card did not save'; end if;
  select * into r from public.crm_get_company_card(actor,id);
  if r.revision is distinct from 1 or r.notes is distinct from 'Synthetic meeting' then raise exception 'Existing lead card read failed'; end if;
  if exists(select 1 from public.crm_get_company_card('00000000-0000-4000-8000-000000000899',id)) then
    raise exception 'Unmapped actor saw card';
  end if;
  raise notice 'PASS existing pilot can be opened, edited and read only within authorized scope';
end $$;
rollback;

-- Clean only the explicit synthetic fixture IDs in the disposable database,
-- so the existing comprehensive CRM regression can run unchanged.
delete from private.crm_pilot_candidates where lead_id='00000000-0000-4000-8000-000000000831';
delete from private.crm_capture_events where id='00000000-0000-4000-8000-000000000841';
delete from public.leads where id='00000000-0000-4000-8000-000000000831';
delete from private.crm_assignment_managers where user_id='00000000-0000-4000-8000-000000000822';
delete from private.crm_sellers where user_id='00000000-0000-4000-8000-000000000821';
delete from public.partner_agents where id='00000000-0000-4000-8000-000000000811';
delete from public.partners where id='00000000-0000-4000-8000-000000000801';

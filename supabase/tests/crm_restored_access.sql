-- Only the disposable post-upgrade backup target. Existing concurrency fixture is committed.
do $$
begin
  if current_database() <> 'gainora_crm_restore_test' then raise exception 'Wrong restore target'; end if;
end $$;
begin;
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000701';
  b uuid:='00000000-0000-4000-8000-000000000702';
  m uuid:='00000000-0000-4000-8000-000000000703';
  lid uuid; r record;
begin
  select lead_id into strict lid from public.crm_list_pilot_candidates(a) where cvr_number='99000701';
  select * into strict r from public.crm_get_company_card(a,lid);
  if r.revision is distinct from 2 or r.notes is distinct from 'Synthetic committed-before-revocation' then
    raise exception 'Restored revision/notes mismatch'; end if;
  if (select revision from public.crm_get_company_card(m,lid)) is distinct from 2 then
    raise exception 'Restored manager access mismatch'; end if;
  if exists(select 1 from public.crm_get_company_card(b,lid)) or
     public.crm_save_company_card(b,lid,2,'','','','cross',null) is distinct from 'unavailable' then
    raise exception 'Restored cross-seller access'; end if;
  if public.crm_save_company_card(a,lid,1,'','','','stale',null) is distinct from 'conflict' then
    raise exception 'Restored stale revision accepted'; end if;
  if public.crm_save_company_card(a,lid,2,'','','','Restore probe',null) is distinct from 'saved' then
    raise exception 'Restored authorized edit failed'; end if;
  if (select revision from public.crm_get_company_card(a,lid)) is distinct from 3 then
    raise exception 'Restored edit revision failed'; end if;
  if has_table_privilege('private.crm_company_card_events','UPDATE,DELETE,TRUNCATE,MAINTAIN') then
    raise exception 'Restored service can mutate audit'; end if;
end $$;
reset role;
update private.crm_sellers set enabled=false where user_id='00000000-0000-4000-8000-000000000701';
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000701';
  lid uuid;
begin
  -- The server role knows the previously saved synthetic lead ID; authorization must still
  -- reject the revoked actor on every RPC.
  if exists(select 1 from public.crm_list_pilot_candidates(a)) then raise exception 'Restored revoked seller can list'; end if;
  select id into strict lid from public.leads where cvr_number='99000701';
  if exists(select 1 from public.crm_get_company_card(a,lid)) or
     public.crm_save_company_card(a,lid,3,'','','','revoked',null) is distinct from 'unavailable' then
    raise exception 'Restored revoked seller can access card'; end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from private.crm_company_card_events) <> 3 then raise exception 'Restored audit count mismatch'; end if;
  if (select count(*) from private.crm_capture_events) <> 1 then raise exception 'Restored capture audit count mismatch'; end if;
  if not exists(select 1 from private.crm_company_card_events where revision=3 and actor_user_id='00000000-0000-4000-8000-000000000701') then
    raise exception 'Restored new audit attribution missing'; end if;
end $$;
rollback;
select 'PASS restored seller isolation, stale revision, revocation and append-only audit';

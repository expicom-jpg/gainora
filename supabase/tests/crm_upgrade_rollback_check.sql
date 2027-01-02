-- Disposable CI only, after injected failure immediately before the commit.
do $$
begin
  if to_regclass('private.crm_company_cards') is not null or to_regclass('private.crm_company_card_events') is not null
     or to_regprocedure('private.crm_guard_access_change()') is not null
     or not has_table_privilege('service_role','public.partners','UPDATE')
     or not exists(select 1 from public.leads where id='00000000-0000-4000-8000-000000000831')
     or (select count(*) from crm_upgrade_fixture.baseline)<>7
  then raise exception 'Migration did not roll back atomically'; end if;
  raise notice 'PASS injected pre-commit failure rolled back new tables, function and privilege changes; seed remains';
end $$;

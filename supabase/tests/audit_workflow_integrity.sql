-- Run in a transaction after migrations. All fixtures roll back; no real users/data.
begin;
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
set local role authenticated;
select set_config('test.org_a', public.create_organization('Synthetic audit A')::text,true);
select set_config('test.org_b', public.create_organization('Synthetic audit B')::text,true);
select set_config('test.import_a', public.create_demo_import(current_setting('test.org_a')::uuid)::text,true);
select set_config('test.finding', (select id::text from public.persist_profit_audit(
  current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,
  '[{"findingType":"financial_summary","title":"Synthetic baseline","description":"Test"}]',8) limit 1),true);

do $$ begin
  begin
    insert into public.audit_findings(organization_id,import_id,finding_type,title,status) values(
      current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'test','Preapproved','approved');
    raise exception 'TEST FAILED: direct preapproved finding accepted';
  exception when check_violation then null; end;
  begin
    perform public.persist_profit_audit(current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'[]',9);
    raise exception 'TEST FAILED: stale row count accepted';
  exception when check_violation then
    if sqlerrm <> 'audit_rows_changed' then raise; end if;
  end;
  begin
    insert into public.results(organization_id,finding_id,title) values(
      current_setting('test.org_a')::uuid,current_setting('test.finding')::uuid,'Too early');
    raise exception 'TEST FAILED: unapproved result accepted';
  exception when check_violation then
    if sqlerrm <> 'finding_not_approved' then raise; end if;
  end;
  begin
    insert into public.audit_findings(organization_id,import_id,finding_type,title) values(
      current_setting('test.org_b')::uuid,current_setting('test.import_a')::uuid,'test','Cross tenant');
    raise exception 'TEST FAILED: cross-tenant import reference accepted';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.results(organization_id,finding_id,title) values(
      current_setting('test.org_b')::uuid,current_setting('test.finding')::uuid,'Cross tenant');
    raise exception 'TEST FAILED: cross-tenant result accepted';
  exception when check_violation then
    if sqlerrm <> 'finding_not_found' then raise; end if;
  end;
  begin
    update public.audit_findings set status='implemented' where id=current_setting('test.finding')::uuid;
    raise exception 'TEST FAILED: bypassed approval';
  exception when check_violation then null; end;
end $$;

update public.audit_findings set status='approved' where id=current_setting('test.finding')::uuid;
select set_config('test.approved_at',(select approved_at::text from public.audit_findings where id=current_setting('test.finding')::uuid),true);
insert into public.results(organization_id,finding_id,title,baseline_value,result_value,attributed_value,notes)
values(current_setting('test.org_a')::uuid,current_setting('test.finding')::uuid,'Synthetic result',1000,900,100,'Synthetic only');

do $$ declare repeated_id uuid; begin
  select id into repeated_id from public.persist_profit_audit(current_setting('test.org_a')::uuid,
    current_setting('test.import_a')::uuid,'[{"findingType":"changed","title":"Do not replace"}]',8);
  if repeated_id <> current_setting('test.finding')::uuid then raise exception 'TEST FAILED: rerun replaced finding'; end if;
  if not exists(select 1 from public.audit_findings where id=repeated_id and status='implemented'
    and approved_at=current_setting('test.approved_at')::timestamptz and title='Synthetic baseline') then
    raise exception 'TEST FAILED: evidence or approval changed';
  end if;
  if (select count(*) from public.results where finding_id=repeated_id) <> 1 then raise exception 'TEST FAILED: result lost'; end if;
  if (select count(*) from public.audit_events where organization_id=current_setting('test.org_a')::uuid
    and event_type in ('finding_status_changed','result_recorded','profit_audit_created')) <> 4 then
    raise exception 'TEST FAILED: audit events incomplete';
  end if;
  begin
    insert into public.results(organization_id,finding_id,title) values(current_setting('test.org_a')::uuid,repeated_id,'Duplicate');
    raise exception 'TEST FAILED: duplicate result accepted';
  exception when check_violation then null; end;
  begin
    delete from public.audit_findings where id=repeated_id;
    raise exception 'TEST FAILED: evidence deleted';
  exception when insufficient_privilege then null; end;
  begin
    update public.audit_findings set title='Rewritten' where id=repeated_id;
    raise exception 'TEST FAILED: evidence rewritten';
  exception when check_violation then null; end;
  begin
    insert into public.financial_rows(organization_id,import_id,transaction_date,account,amount)
    values(current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'2026-10-02','Late',50);
    raise exception 'TEST FAILED: audited input modified';
  exception when insufficient_privilege then null; end;
end $$;

-- An authenticated outsider must neither see nor operate on the other tenant.
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
do $$ begin
  if exists(select 1 from public.audit_findings where id=current_setting('test.finding')::uuid) then
    raise exception 'TEST FAILED: outsider read findings';
  end if;
  begin
    perform public.persist_profit_audit(current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'[]',1);
    raise exception 'TEST FAILED: outsider audit accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Viewer may read, but cannot approve or record results. No permanent users are created.
insert into public.memberships(organization_id,user_id,role)
values(current_setting('test.org_a')::uuid,auth.uid(),'viewer');
set local role authenticated;
do $$ declare changed integer; begin
  if not exists(select 1 from public.audit_findings where id=current_setting('test.finding')::uuid) then
    raise exception 'TEST FAILED: viewer cannot read';
  end if;
  update public.audit_findings set status='approved' where id=current_setting('test.finding')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'TEST FAILED: viewer changed finding'; end if;
  begin
    insert into public.results(organization_id,finding_id,title) values(
      current_setting('test.org_a')::uuid,current_setting('test.finding')::uuid,'Viewer result');
    raise exception 'TEST FAILED: viewer inserted result';
  exception when insufficient_privilege then null; end;
  begin
    perform public.persist_profit_audit(current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'[]',1);
    raise exception 'TEST FAILED: viewer ran audit';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.persist_profit_audit(current_setting('test.org_a')::uuid,current_setting('test.import_a')::uuid,'[]',1);
    raise exception 'TEST FAILED: anonymous audit accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;

-- 2026-12-28: two independently created tenants; exercise both directions and
-- membership revocation. No actual user, file, network, or hosted database.
begin;
select set_config('test.actor_a',gen_random_uuid()::text,true);
select set_config('test.actor_b',gen_random_uuid()::text,true);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.actor_a'),true);
select set_config('test.tenant_a',public.create_organization('Independent synthetic tenant A')::text,true);
select set_config('test.fixture_a',public.create_demo_import(current_setting('test.tenant_a')::uuid)::text,true);
select set_config('test.audit_a',(select id::text from public.persist_profit_audit(
  current_setting('test.tenant_a')::uuid,current_setting('test.fixture_a')::uuid,
  '[{"findingType":"financial_summary","title":"Synthetic A"}]',8)),true);

select set_config('request.jwt.claim.sub',current_setting('test.actor_b'),true);
select set_config('test.tenant_b',public.create_organization('Independent synthetic tenant B')::text,true);
select set_config('test.fixture_b',public.create_demo_import(current_setting('test.tenant_b')::uuid)::text,true);
select set_config('test.audit_b',(select id::text from public.persist_profit_audit(
  current_setting('test.tenant_b')::uuid,current_setting('test.fixture_b')::uuid,
  '[{"findingType":"financial_summary","title":"Synthetic B"}]',8)),true);

-- Both tenant owners create valid results; then check cross-tenant read/write
-- denial using the same actual RLS policies and RPCs (not mocked).
do $$ declare own uuid; other uuid; own_import uuid; other_import uuid; own_finding uuid; other_finding uuid; changed integer; suffix text; other_suffix text;
begin
  foreach suffix in array array['a','b'] loop
    other_suffix := case when suffix='a' then 'b' else 'a' end;
    perform set_config('request.jwt.claim.sub',current_setting('test.actor_'||suffix),true);
    own:=current_setting('test.tenant_'||suffix)::uuid;
    other:=current_setting('test.tenant_'||other_suffix)::uuid;
    own_import:=current_setting('test.fixture_'||suffix)::uuid;
    other_import:=current_setting('test.fixture_'||other_suffix)::uuid;
    own_finding:=current_setting('test.audit_'||suffix)::uuid;
    other_finding:=current_setting('test.audit_'||other_suffix)::uuid;
    if own=other or own_import=other_import or own_finding=other_finding then
      raise exception 'TEST FAILED: fixture identity collision'; end if;
    update public.audit_findings set status='approved' where id=own_finding;
    insert into public.results(organization_id,finding_id,title,baseline_value,result_value,attributed_value)
      values(own,own_finding,'Synthetic own result',1000,900,100);
    if not exists(select 1 from public.audit_findings where id=own_finding and status='implemented')
      or (select count(*) from public.financial_rows where organization_id=own and import_id=own_import)<>8
      or (select count(*) from public.results where organization_id=own)<>1
      or (select count(*) from public.audit_events where organization_id=own and event_type in ('profit_audit_created','financial_import_committed','finding_status_changed','result_recorded'))<>5 then
      raise exception 'TEST FAILED: own tenant flow incomplete';
    end if;
    if exists(select 1 from public.organizations where id=other)
      or exists(select 1 from public.memberships where organization_id=other)
      or exists(select 1 from public.imports where id=other_import)
      or exists(select 1 from public.financial_rows where import_id=other_import)
      or exists(select 1 from public.audit_findings where id=other_finding)
      or exists(select 1 from public.results where organization_id=other)
      or exists(select 1 from public.audit_events where organization_id=other) then
      raise exception 'TEST FAILED: other tenant is visible'; end if;
    begin
      perform public.create_demo_import(other);
      raise exception 'TEST FAILED: cross tenant demo';
    exception when insufficient_privilege then null; end;
    begin
      perform public.persist_profit_audit(other,other_import,'[]',8);
      raise exception 'TEST FAILED: cross tenant audit';
    exception when insufficient_privilege then null; end;
    begin
      perform public.persist_profit_audit(own,other_import,'[]',8);
      raise exception 'TEST FAILED: swapped import';
    exception when check_violation then
      if sqlerrm<>'import_not_found' then raise; end if;
    end;
    update public.audit_findings set status='approved' where id=other_finding;
    get diagnostics changed=row_count;
    if changed<>0 then raise exception 'TEST FAILED: foreign finding changed'; end if;
    begin
      insert into public.results(organization_id,finding_id,title)
        values(other,other_finding,'Foreign tenant result');
      raise exception 'TEST FAILED: cross tenant result';
    exception when insufficient_privilege then null; end;
    begin
      insert into public.results(organization_id,finding_id,title)
        values(own,other_finding,'Swapped foreign finding');
      raise exception 'TEST FAILED: swapped finding result';
    exception when check_violation then
      if sqlerrm<>'finding_not_found' then raise; end if;
    end;
    begin
      insert into public.audit_events(organization_id,actor_user_id,event_type)
        values(other,auth.uid(),'synthetic_test');
      raise exception 'TEST FAILED: cross tenant audit event';
    exception when insufficient_privilege then null; end;
  end loop;
end $$;

-- Temporary membership for actor B in A, then revoke in an isolated fixture.
-- This is not a product membership management path and must never run hosted.
reset role;
insert into public.memberships(organization_id,user_id,role)
values(current_setting('test.tenant_a')::uuid,current_setting('test.actor_b')::uuid,'member');
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.actor_b'),true);
do $$ begin
  if (select count(*) from public.financial_rows where organization_id=current_setting('test.tenant_a')::uuid)<>8
    or public.create_demo_import(current_setting('test.tenant_a')::uuid)<>current_setting('test.fixture_a')::uuid
    or not exists(select 1 from public.results where organization_id=current_setting('test.tenant_a')::uuid) then
    raise exception 'TEST FAILED: active membership positive control';
  end if;
end $$;
reset role;
delete from public.memberships where organization_id=current_setting('test.tenant_a')::uuid
  and user_id=current_setting('test.actor_b')::uuid;
set local role authenticated;
do $$ declare changed integer; begin
  if exists(select 1 from public.imports where id=current_setting('test.fixture_a')::uuid)
    or exists(select 1 from public.financial_rows where organization_id=current_setting('test.tenant_a')::uuid)
    or exists(select 1 from public.audit_findings where id=current_setting('test.audit_a')::uuid)
    or exists(select 1 from public.results where organization_id=current_setting('test.tenant_a')::uuid)
    or exists(select 1 from public.audit_events where organization_id=current_setting('test.tenant_a')::uuid) then
    raise exception 'TEST FAILED: revoked member sees tenant';
  end if;
  begin
    perform public.create_demo_import(current_setting('test.tenant_a')::uuid);
    raise exception 'TEST FAILED: revoked member demo';
  exception when insufficient_privilege then null; end;
  begin
    perform public.persist_profit_audit(current_setting('test.tenant_a')::uuid,current_setting('test.fixture_a')::uuid,'[]',8);
    raise exception 'TEST FAILED: revoked member audit';
  exception when insufficient_privilege then null; end;
  update public.audit_findings set status='approved' where id=current_setting('test.audit_a')::uuid;
  get diagnostics changed=row_count;
  if changed<>0 then raise exception 'TEST FAILED: revoked member updated finding'; end if;
  if (select count(*) from public.financial_rows where organization_id=current_setting('test.tenant_b')::uuid)<>8
    or not exists(select 1 from public.results where organization_id=current_setting('test.tenant_b')::uuid) then
    raise exception 'TEST FAILED: revocation harmed separate membership'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.imports where organization_id in(current_setting('test.tenant_a')::uuid,current_setting('test.tenant_b')::uuid))<>2
    or (select count(*) from public.results where organization_id in(current_setting('test.tenant_a')::uuid,current_setting('test.tenant_b')::uuid))<>2
    or (select count(*) from public.audit_findings where organization_id in(current_setting('test.tenant_a')::uuid,current_setting('test.tenant_b')::uuid) and status='implemented')<>2 then
    raise exception 'TEST FAILED: cross tenant attempt altered persisted evidence'; end if;
end $$;
rollback;

-- G01 audit provenance: no client can manufacture, edit or remove system history.
begin;
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
set local role authenticated;
select set_config('test.provenance_org',public.create_organization('Synthetic provenance')::text,true);
select set_config('test.provenance_import',public.create_demo_import(current_setting('test.provenance_org')::uuid)::text,true);
select set_config('test.provenance_finding',(select id::text from public.persist_profit_audit(
  current_setting('test.provenance_org')::uuid,current_setting('test.provenance_import')::uuid,
  '[{"findingType":"financial_summary","title":"Synthetic provenance"}]',8)),true);

do $$ declare event_name text; own uuid:=current_setting('test.provenance_org')::uuid;
  import_id uuid:=current_setting('test.provenance_import')::uuid;
  v_finding_id uuid:=current_setting('test.provenance_finding')::uuid;
begin
  foreach event_name in array array['organization_created','financial_import_committed','profit_audit_created','finding_status_changed','result_recorded','arbitrary_event'] loop
    begin
      insert into public.audit_events(organization_id,actor_user_id,event_type,entity_type,entity_id,metadata)
        values(own,auth.uid(),event_name,'import',import_id,'{"forged":true}');
      raise exception 'TEST FAILED: forged event accepted: %',event_name;
    exception when insufficient_privilege then null; end;
  end loop;
  begin
    update public.audit_events set metadata='{"forged":true}' where organization_id=own;
    raise exception 'TEST FAILED: client update privilege';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.audit_events where organization_id=own;
    raise exception 'TEST FAILED: client delete privilege';
  exception when insufficient_privilege then null; end;
  update public.audit_findings set status='approved' where id=v_finding_id;
  insert into public.results(organization_id,finding_id,title)
    values(own,v_finding_id,'Synthetic provenance result');
  if (select count(*) from public.audit_events where organization_id=own)<>6
    or exists(select 1 from public.audit_events where organization_id=own
      and (actor_user_id is distinct from auth.uid() or metadata ? 'forged'))
    or not exists(select 1 from public.audit_events where organization_id=own
      and event_type='profit_audit_created' and entity_id=import_id and metadata->>'finding_count'='1')
    or not exists(select 1 from public.audit_events where organization_id=own
      and event_type='finding_status_changed' and entity_id=v_finding_id and metadata->>'to'='implemented')
    or not exists(select 1 from public.audit_events e join public.results r on r.id=e.entity_id
      where e.organization_id=own and e.event_type='result_recorded' and r.finding_id=v_finding_id) then
    raise exception 'TEST FAILED: legitimate event provenance incomplete'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    insert into public.audit_events(organization_id,event_type)
      values(current_setting('test.provenance_org')::uuid,'profit_audit_created');
    raise exception 'TEST FAILED: anonymous event accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;

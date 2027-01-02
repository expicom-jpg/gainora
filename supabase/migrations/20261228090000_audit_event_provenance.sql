-- G01: system audit events must only be emitted by the authorized workflow.
-- Development migration; no hosted application until separately approved.
-- Preserve historical rows (their provenance must not be retroactively assumed).
revoke insert, update, delete, truncate on public.audit_events from public, anon, authenticated;
drop policy if exists "members can insert audit events" on public.audit_events;

-- Existing organization bootstrap and fixed demo import already log under the
-- narrowly authorized security-definer context. Do not reopen legacy import RPC.
-- Trigger functions are not callable by clients. Preserve their existing
-- transition rules and verify the actor before privileged logging.
create or replace function private.guard_finding_transition()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    if new.status <> 'identified' or new.approved_at is not null or new.approved_by is not null then
      raise exception 'initial_finding_must_be_identified' using errcode='23514';
    end if;
    return new;
  end if;
  if (new.organization_id, new.import_id, new.finding_type, new.title, new.description,
      new.estimated_annual_value, new.id, new.created_at)
     is distinct from
     (old.organization_id, old.import_id, old.finding_type, old.title, old.description,
      old.estimated_annual_value, old.id, old.created_at) then
    raise exception 'finding_evidence_immutable' using errcode='23514';
  end if;
  if new.status = old.status then
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
    return new;
  end if;
  if old.status = 'identified' and new.status in ('approved','rejected') then
    new.approved_at := case when new.status='approved' then now() else null end;
    new.approved_by := case when new.status='approved' then auth.uid() else null end;
  elsif old.status = 'approved' and new.status = 'implemented' and exists (
    select 1 from public.results r where r.finding_id=old.id and r.organization_id=old.organization_id
  ) then
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
  else
    raise exception 'invalid_finding_transition' using errcode='23514';
  end if;
  -- RLS still controls the triggering row; recheck the caller before privileged logging.
  if auth.uid() is null or not private.has_org_role(new.organization_id,array['owner','admin','member']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  insert into public.audit_events(organization_id,actor_user_id,event_type,entity_type,entity_id,metadata)
  values(new.organization_id,auth.uid(),'finding_status_changed','finding',new.id,
    jsonb_build_object('from',old.status,'to',new.status));
  return new;
end;
$$;
revoke all on function private.guard_finding_transition() from public, anon, authenticated;

create or replace function private.complete_result()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_org_role(new.organization_id,array['owner','admin','member']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  update public.audit_findings set status='implemented'
    where id=new.finding_id and organization_id=new.organization_id;
  if not found then raise exception 'finding_not_found' using errcode='23514'; end if;
  insert into public.audit_events(organization_id,actor_user_id,event_type,entity_type,entity_id,metadata)
  values(new.organization_id,auth.uid(),'result_recorded','result',new.id,
    jsonb_build_object('finding_id',new.finding_id));
  return new;
end;
$$;
revoke all on function private.complete_result() from public, anon, authenticated;

-- Existing audit RPC requires owner/admin/member in target_org, validates the
-- tenant-scoped import and persists findings and event in one transaction.
create or replace function public.persist_profit_audit(target_org uuid, target_import uuid, proposed_findings jsonb, input_row_count integer)
returns setof public.audit_findings language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_org_role(target_org,array['owner','admin','member']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform 1 from public.imports where id=target_import and organization_id=target_org for update;
  if not found then raise exception 'import_not_found' using errcode='23514'; end if;
  if input_row_count is null or input_row_count <> (select count(*) from public.financial_rows where import_id=target_import and organization_id=target_org) then
    raise exception 'audit_rows_changed' using errcode='23514';
  end if;
  if not exists(select 1 from public.financial_rows where import_id=target_import and organization_id=target_org) then
    raise exception 'no_rows' using errcode='23514';
  end if;
  if not exists(select 1 from public.audit_findings where import_id=target_import and organization_id=target_org) then
    if jsonb_typeof(proposed_findings) is distinct from 'array' then
      raise exception 'invalid_findings' using errcode='23514';
    end if;
    if jsonb_array_length(proposed_findings) not between 1 and 100 then
      raise exception 'invalid_findings' using errcode='23514';
    end if;
    insert into public.audit_findings(organization_id,import_id,finding_type,title,description,estimated_annual_value)
    select target_org,target_import,f->>'findingType',f->>'title',coalesce(f->>'description',''),
      (f->>'estimatedAnnualValue')::numeric
      from jsonb_array_elements(proposed_findings) f;
    insert into public.audit_events(organization_id,actor_user_id,event_type,entity_type,entity_id,metadata)
    values(target_org,auth.uid(),'profit_audit_created','import',target_import,
      jsonb_build_object('finding_count',jsonb_array_length(proposed_findings)));
  end if;
  -- Existing IDs, approvals and linked results are returned unchanged on rerun.
  return query select * from public.audit_findings
    where organization_id=target_org and import_id=target_import order by created_at,id;
end;
$$;
revoke all on function public.persist_profit_audit(uuid,uuid,jsonb,integer) from public,anon;
grant execute on function public.persist_profit_audit(uuid,uuid,jsonb,integer) to authenticated;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
insert into public.personal_planner_items (title, kind, due_on, priority)
values ('Pilotplan', 'task', date '2026-12-09', true);

do $$
begin
  if (select count(*) from public.personal_planner_items) <> 1 then
    raise exception 'Planner owner cannot see their item';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$
declare affected integer;
begin
  if exists (select 1 from public.personal_planner_items) then
    raise exception 'Planner data leaked to another user';
  end if;

  update public.personal_planner_items set completed = true;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Another user could complete a planner item';
  end if;

  delete from public.personal_planner_items;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Another user could delete a planner item';
  end if;

  begin
    insert into public.personal_planner_items (user_id, title, kind, due_on)
    values ('00000000-0000-4000-8000-000000000001', 'Injected task', 'task', current_date);
    raise exception 'Another user could set the owner of a planner item';
  exception when insufficient_privilege then
    null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
update public.personal_planner_items set completed = true;
do $$
begin
  if not exists (select 1 from public.personal_planner_items where completed) then
    raise exception 'Planner owner could not complete their item';
  end if;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.personal_planner_items;
    raise exception 'Anonymous access to planner items';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;

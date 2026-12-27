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


-- Regression: direct ID access, missing identity, immutable owner and task fields.
-- Only disposable synthetic database; no hosted users or records.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
insert into public.personal_planner_items(title,kind,due_on,priority)
values ('Synthetic A','task',date '2027-01-03',true);
select set_config('test.planner_a',(select id::text from public.personal_planner_items where title='Synthetic A'),true);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
insert into public.personal_planner_items(title,kind,due_on)
values ('Synthetic B','task',date '2027-01-03');
do $$
declare affected integer; target uuid:=current_setting('test.planner_a')::uuid;
begin
  if (select count(*) from public.personal_planner_items) <> 1
     or not exists(select 1 from public.personal_planner_items where title='Synthetic B') then
    raise exception 'Second identity did not see only its own task';
  end if;
  if exists(select 1 from public.personal_planner_items where id=target) then
    raise exception 'Direct ID read leaked another user task';
  end if;
  update public.personal_planner_items set completed=true where id=target;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Direct ID update crossed user boundary'; end if;
  delete from public.personal_planner_items where id=target;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Direct ID delete crossed user boundary'; end if;
  begin
    update public.personal_planner_items set user_id='00000000-0000-4000-8000-000000000011' where title='Synthetic B';
    raise exception 'Task ownership was mutable';
  exception when insufficient_privilege then null; end;
  begin
    update public.personal_planner_items set title='Injected title' where title='Synthetic B';
    raise exception 'Unapproved task field was mutable';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','',true);
do $$
declare affected integer;
begin
  if exists(select 1 from public.personal_planner_items) then raise exception 'Missing identity could read tasks'; end if;
  update public.personal_planner_items set completed=true;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Missing identity could update tasks'; end if;
  delete from public.personal_planner_items;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Missing identity could delete tasks'; end if;
  begin
    insert into public.personal_planner_items(title,kind,due_on) values ('Missing identity','task',current_date);
    raise exception 'Missing identity could insert task';
  exception when insufficient_privilege or not_null_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  if (select count(*) from public.personal_planner_items)<>1 or
     not exists(select 1 from public.personal_planner_items where id=current_setting('test.planner_a')::uuid and not completed and title='Synthetic A') then
    raise exception 'Original task was modified or lost';
  end if;
end $$;
reset role;
set local role anon;
do $$
begin
  if has_table_privilege('public.personal_planner_items','SELECT,INSERT,UPDATE,DELETE') or
     has_any_column_privilege('public.personal_planner_items','SELECT,INSERT,UPDATE') then
    raise exception 'Anonymous direct task privilege';
  end if;
end $$;
rollback;

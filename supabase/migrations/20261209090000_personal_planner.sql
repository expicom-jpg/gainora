create table public.personal_planner_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  kind text not null check (kind in ('task', 'appointment')),
  due_on date not null,
  starts_at time,
  priority boolean not null default false,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  check (kind = 'appointment' or starts_at is null)
);

create index personal_planner_items_user_date_idx
  on public.personal_planner_items (user_id, due_on, starts_at);

alter table public.personal_planner_items enable row level security;
revoke all on public.personal_planner_items from public, anon, authenticated;
grant select, delete on public.personal_planner_items to authenticated;
grant insert (title, kind, due_on, starts_at, priority)
  on public.personal_planner_items to authenticated;
grant update (completed) on public.personal_planner_items to authenticated;

create policy personal_planner_own_items
  on public.personal_planner_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

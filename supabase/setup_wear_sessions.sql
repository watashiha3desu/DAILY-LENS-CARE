-- Supabase DashboardのSQL Editorで1回実行してください。
-- 1行につき1回の連続装着を保存し、Web側で日付ごとに分割してグラフ化します。
create table if not exists public.wear_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_ms bigint not null check (duration_ms >= 0),
  primary key (user_id, started_at)
);

alter table public.wear_sessions enable row level security;

revoke all on table public.wear_sessions from anon, authenticated;
grant select, insert, update on table public.wear_sessions to authenticated;

drop policy if exists "Users can read their own wear sessions" on public.wear_sessions;
create policy "Users can read their own wear sessions"
on public.wear_sessions
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own wear sessions" on public.wear_sessions;
create policy "Users can create their own wear sessions"
on public.wear_sessions
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own wear sessions" on public.wear_sessions;
create policy "Users can update their own wear sessions"
on public.wear_sessions
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

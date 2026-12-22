-- Performance Dashboard — tabela da sincronização OPCIONAL.
-- Execute no SQL Editor do seu projeto Supabase. Pode ser executado de novo: não apaga dados.
-- Não altera nem apaga as tabelas do app anterior (runs, workout_logs etc.).

create table if not exists public.pp_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  client_updated_at bigint not null,            -- horário da alteração no aparelho (ms)
  updated_at timestamptz not null default now(), -- horário do servidor (usado para buscar novidades)
  primary key (user_id, store, id)
);
-- Tipos de registro aceitos (atualiza também bancos criados antes de 'measures' e 'layers').
alter table public.pp_records drop constraint if exists pp_records_store_check;
alter table public.pp_records add constraint pp_records_store_check check (store in ('kv', 'days', 'runs', 'strength', 'measures', 'layers'));
create index if not exists pp_records_user_updated on public.pp_records (user_id, updated_at);

create or replace function public.pp_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists pp_touch on public.pp_records;
create trigger pp_touch before insert or update on public.pp_records for each row execute function public.pp_touch();

alter table public.pp_records enable row level security;
drop policy if exists pp_select on public.pp_records;
drop policy if exists pp_insert on public.pp_records;
drop policy if exists pp_update on public.pp_records;
drop policy if exists pp_delete on public.pp_records;
create policy pp_select on public.pp_records for select using (auth.uid() = user_id);
create policy pp_insert on public.pp_records for insert with check (auth.uid() = user_id);
create policy pp_update on public.pp_records for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy pp_delete on public.pp_records for delete using (auth.uid() = user_id);

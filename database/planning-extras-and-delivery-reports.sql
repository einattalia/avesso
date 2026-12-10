-- Registra somente novos cards externos ao planejamento, sem alterar o indicador financeiro is_extra.
begin;
alter table public.demands add column if not exists planning_extra_month date;
create index if not exists demands_planning_extras_month
  on public.demands (organization_id, client_id, planning_extra_month)
  where planning_extra_month is not null and archived_at is null;
create or replace function public.avesso_classify_planning_extra()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.planning_item_id is null then
    new.planning_extra_month := date_trunc('month', coalesce(new.created_at, now()) at time zone 'America/Sao_Paulo')::date;
  else
    new.planning_extra_month := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.avesso_classify_planning_extra() from public, anon, authenticated;
grant execute on function public.avesso_classify_planning_extra() to service_role;
drop trigger if exists avesso_classify_planning_extra on public.demands;
create trigger avesso_classify_planning_extra before insert on public.demands
for each row execute function public.avesso_classify_planning_extra();
commit;

-- Relatório de fechamento separado do relatório de métricas de Instagram.
begin;
create table if not exists public.client_monthly_delivery_reports (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 client_id uuid not null references public.clients(id) on delete cascade,
 period date not null check (extract(day from period)=1),
 snapshot jsonb not null,
 published_at timestamptz not null default now(),
 primary key (organization_id,client_id,period)
);
alter table public.client_monthly_delivery_reports enable row level security;
revoke all on public.client_monthly_delivery_reports from public,anon,authenticated;
grant select,insert,update,delete on public.client_monthly_delivery_reports to service_role;
commit;

begin;
alter table public.client_monthly_plans
 add column if not exists period_start date,
 add column if not exists period_end date;
update public.client_monthly_plans set period_start=coalesce(period_start,plan_month), period_end=coalesce(period_end,(plan_month+interval '1 month - 1 day')::date)
where period_start is null or period_end is null;
alter table public.client_monthly_plans drop constraint if exists client_monthly_plans_period_valid;
alter table public.client_monthly_plans add constraint client_monthly_plans_period_valid
check (period_start is null or period_end is null or (period_end>=period_start and date_trunc('month',period_start::timestamp)::date=plan_month));
commit;

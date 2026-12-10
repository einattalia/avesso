-- Avesso: ideias aprovadas pelo cliente entram na Produção.
-- Aplicar no SQL Editor do projeto Avesso após a instalação do planejamento mensal.
-- Não cria cards retroativos nem altera os cards existentes.
begin;

alter table public.demands
  add column if not exists planning_item_id uuid references public.client_monthly_plan_items(id) on delete set null;
create unique index if not exists demands_planning_item_unique
  on public.demands (planning_item_id);

create or replace function public.avesso_create_demand_from_approved_plan_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  demand_type text;
  preferred_member uuid;
  member_name text;
  other_member_name text;
  suggestion text;
  production_notes text;
begin
  -- Only a new client approval of an active item in a shared plan creates work.
  if new.status <> 'approved' or old.status not in ('pending','changes_requested')
     or new.removed_at is not null then
    return new;
  end if;
  if not exists (
    select 1 from public.client_monthly_plans p
    where p.id = new.plan_id and p.client_id = new.client_id
      and p.organization_id = new.organization_id and p.status = 'shared'
  ) then
    return new;
  end if;

  -- Match the formats already used by the production board.
  demand_type := case new.format
    when 'Carrossel' then 'Carrossel'
    when 'Estático' then 'Criativo estático'
    when 'Storie' then 'Stories'
    when 'Vídeo' then 'Vídeo / Reel'
    else 'Outro'
  end;

  preferred_member := case when demand_type = 'Vídeo / Reel'
    then coalesce(new.videomaker_id, new.designer_id)
    else coalesce(new.designer_id, new.videomaker_id)
  end;
  select t.name into member_name from public.agency_team_members t
    where t.id = preferred_member and t.organization_id = new.organization_id;
  if member_name is null then preferred_member := null; end if;

  -- Production currently has one primary assignee; keep the second in notes.
  select t.name into other_member_name from public.agency_team_members t
    where t.id = case when preferred_member = new.designer_id
      then new.videomaker_id else new.designer_id end
      and t.id is distinct from preferred_member
      and t.organization_id = new.organization_id;

  select e.snapshot->>'agency_suggestion' into suggestion
    from public.client_monthly_plan_item_events e
    where e.item_id = new.id and e.plan_id = new.plan_id
      and e.organization_id = new.organization_id and e.client_id = new.client_id
      and e.actor_type = 'agency'
    order by e.created_at desc limit 1;

  production_notes := nullif(concat_ws(E'\n\n',
    case when nullif(trim(suggestion),'') is not null then 'Sugestões da Avesso: ' || suggestion end,
    case when other_member_name is not null then 'Responsável adicional: ' || other_member_name end
  ), '');

  insert into public.demands (
    organization_id, client_id, title, type, briefing, notes, responsible_member_id,
    responsible_name, publish_date, status, planning_item_id
  ) values (
    new.organization_id, new.client_id, new.title, demand_type, nullif(new.description,''),
    production_notes, preferred_member, member_name, new.scheduled_date, 'in_production', new.id
  )
  -- Reapproving a planning item must not duplicate or reset an existing art,
  -- overwrite production edits, or resurrect an archived card.
  on conflict (planning_item_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.avesso_create_demand_from_approved_plan_item() from public, anon, authenticated;
grant execute on function public.avesso_create_demand_from_approved_plan_item() to service_role;

drop trigger if exists avesso_plan_item_to_production on public.client_monthly_plan_items;
create trigger avesso_plan_item_to_production
after update of status on public.client_monthly_plan_items
for each row
when (new.status = 'approved' and old.status is distinct from new.status)
execute function public.avesso_create_demand_from_approved_plan_item();

commit;

alter table public.production_projects add column if not exists planning_plan_id uuid references public.client_monthly_plans(id) on delete set null;
create unique index if not exists production_projects_planning_plan_unique on public.production_projects(planning_plan_id);

create or replace function public.avesso_monthly_production_project(p_plan_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.client_monthly_plans%rowtype; project uuid; creator uuid; label text;
begin
 select * into p from public.client_monthly_plans where id=p_plan_id and status='shared' for no key update;
 if not found then return null; end if;
 select id into project from public.production_projects where planning_plan_id=p.id and organization_id=p.organization_id and client_id=p.client_id;
 if project is not null then return project; end if;
 label := 'Planejamento ' || (array['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'])[extract(month from p.plan_month)::int] || '/' || extract(year from p.plan_month)::int;
 select id into project from public.production_projects where organization_id=p.organization_id and client_id=p.client_id and planning_plan_id is null and archived_at is null and lower(trim(title))=lower(label) order by created_at,id limit 1;
 if project is not null then
  update public.production_projects set planning_plan_id=p.id where id=project;
  return project;
 end if;
 select user_id into creator from public.organization_members where organization_id=p.organization_id and is_active and role='agency_owner' order by created_at,id limit 1;
 if creator is null then raise exception 'Organização sem proprietário ativo para o projeto de produção'; end if;
 insert into public.production_projects(organization_id,client_id,title,description,created_by,planning_plan_id)
 values(p.organization_id,p.client_id,label,'Projeto originado do planejamento mensal aprovado pelo cliente.',creator,p.id) returning id into project;
 return project;
end; $$;
revoke execute on function public.avesso_monthly_production_project(uuid) from public,anon,authenticated;
grant execute on function public.avesso_monthly_production_project(uuid) to service_role;

create or replace function public.avesso_sync_approved_plan_item(new public.client_monthly_plan_items)
returns void language plpgsql security invoker set search_path='' as $$
declare
  project uuid;
  existing uuid;
  demand_type text;
  preferred_member uuid;
  member_name text;
  other_member_name text;
  suggestion text;
  production_notes text;
begin
  if new.status <> 'approved' or new.removed_at is not null then return; end if;
  if not exists (select 1 from public.client_monthly_plans p where p.id=new.plan_id and p.client_id=new.client_id and p.organization_id=new.organization_id and p.status='shared') then return; end if;
  project := public.avesso_monthly_production_project(new.plan_id);
  if project is null then return; end if;
  if exists(select 1 from public.demands where planning_item_id=new.id) then
    update public.demands set project_id=project, planning_extra_month=null, is_extra=false where planning_item_id=new.id and organization_id=new.organization_id and client_id=new.client_id and project_id is distinct from project;
    return;
  end if;
  -- Reuse an unlinked card with an exact title in this monthly project.
  select id into existing from public.demands where organization_id=new.organization_id and client_id=new.client_id and project_id=project and archived_at is null and planning_item_id is null and not is_extra and lower(trim(title))=lower(trim(new.title)) order by created_at,id limit 1;
  if existing is not null then
    update public.demands set planning_item_id=new.id,planning_extra_month=null,is_extra=false where id=existing;
    return;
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
    responsible_name, publish_date, status, planning_item_id, project_id
  ) values (
    new.organization_id, new.client_id, new.title, demand_type, nullif(new.description,''),
    production_notes, preferred_member, member_name, new.scheduled_date, 'in_production', new.id, project
  )
  -- Reapproving a planning item must not duplicate or reset an existing art,
  -- overwrite production edits, or resurrect an archived card.
  on conflict (planning_item_id) do nothing;
  return;
end;
$$;
revoke execute on function public.avesso_sync_approved_plan_item(public.client_monthly_plan_items) from public,anon,authenticated;
grant execute on function public.avesso_sync_approved_plan_item(public.client_monthly_plan_items) to service_role;

create or replace function public.avesso_create_demand_from_approved_plan_item()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status in ('pending','changes_requested') and new.status='approved' then
   perform public.avesso_sync_approved_plan_item(new);
 end if;
 return new;
end; $$;
revoke execute on function public.avesso_create_demand_from_approved_plan_item() from public,anon,authenticated;
grant execute on function public.avesso_create_demand_from_approved_plan_item() to service_role;

-- Explicit extras or new unlinked cards in the monthly production project.
-- Existing manually recovered cards remain normal unless explicitly marked extra.
create or replace function public.avesso_classify_planning_extra()
returns trigger language plpgsql security invoker set search_path='' as $$
declare month date;
begin
 if new.planning_item_id is not null then
   new.planning_extra_month:=null;
   new.is_extra:=false;
   return new;
 end if;
 select p.plan_month into month from public.production_projects pr join public.client_monthly_plans p on p.id=pr.planning_plan_id
 where pr.id=new.project_id and pr.organization_id=new.organization_id and pr.client_id=new.client_id and p.organization_id=new.organization_id and p.client_id=new.client_id;
 if tg_op='INSERT' and month is not null then new.is_extra:=true; end if;
 if new.is_extra then
   new.planning_extra_month:=coalesce(month,(select p.plan_month from public.client_monthly_plans p where p.organization_id=new.organization_id and p.client_id=new.client_id and (coalesce(new.created_at,now()) at time zone 'America/Sao_Paulo')::date between p.period_start and p.period_end order by p.plan_month desc limit 1),date_trunc('month',coalesce(new.created_at,now()) at time zone 'America/Sao_Paulo')::date);
 else
   new.planning_extra_month:=null;
 end if;
 return new;
end; $$;
drop trigger if exists avesso_classify_planning_extra on public.demands;
create trigger avesso_classify_planning_extra before insert or update of is_extra,planning_item_id on public.demands for each row execute function public.avesso_classify_planning_extra();

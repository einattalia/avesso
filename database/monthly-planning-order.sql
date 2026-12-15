-- Reorder a complete active planning list atomically, retaining all other item fields.
create or replace function public.avesso_reorder_monthly_plan_items(
  p_plan_id uuid, p_client_id uuid, p_organization_id uuid,
  p_previous_ids uuid[], p_item_ids uuid[]
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare current_ids uuid[];
begin
  if p_item_ids is null or p_previous_ids is null or cardinality(p_item_ids)=0 or cardinality(p_item_ids)>1000 then
    return false;
  end if;
  perform 1 from public.client_monthly_plans p
   where p.id=p_plan_id and p.client_id=p_client_id and p.organization_id=p_organization_id
   for update;
  if not found then return false; end if;
  perform 1 from public.client_monthly_plan_items i
   where i.plan_id=p_plan_id and i.client_id=p_client_id and i.organization_id=p_organization_id and i.removed_at is null
   order by i.id for update;
  select coalesce(array_agg(i.id order by i.position,i.created_at,i.id),'{}'::uuid[])
    into current_ids
    from public.client_monthly_plan_items i
    where i.plan_id=p_plan_id and i.client_id=p_client_id and i.organization_id=p_organization_id and i.removed_at is null;
  if current_ids is distinct from p_previous_ids
    or cardinality(current_ids)<>cardinality(p_item_ids)
    or not (current_ids @> p_item_ids and p_item_ids @> current_ids)
    or (select count(distinct id) from unnest(p_item_ids) as ordered(id))<>cardinality(current_ids)
  then return false; end if;
  update public.client_monthly_plan_items i
    set position=(ordered.ordinality-1)::integer
    from unnest(p_item_ids) with ordinality as ordered(id,ordinality)
    where i.id=ordered.id and i.plan_id=p_plan_id and i.client_id=p_client_id
      and i.organization_id=p_organization_id and i.removed_at is null
      and i.position is distinct from (ordered.ordinality-1)::integer;
  return true;
end;
$$;
revoke all on function public.avesso_reorder_monthly_plan_items(uuid,uuid,uuid,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.avesso_reorder_monthly_plan_items(uuid,uuid,uuid,uuid[],uuid[]) to service_role;

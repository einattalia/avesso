alter table public.approval_option_sets add column version_order uuid[];
create function public.avesso_send_ordered_client_portal(target_demand uuid, target_versions uuid[], actor_id uuid, review_mode text)
returns text language plpgsql set search_path = '' as $$
declare result text;
begin
  result := public.avesso_send_client_portal(target_demand,target_versions,actor_id,review_mode);
  update public.approval_option_sets set version_order = target_versions
    where demand_id = target_demand and state = 'pending';
  return result;
end;
$$;
revoke all on function public.avesso_send_ordered_client_portal(uuid,uuid[],uuid,text) from public, anon, authenticated;
grant execute on function public.avesso_send_ordered_client_portal(uuid,uuid[],uuid,text) to service_role;

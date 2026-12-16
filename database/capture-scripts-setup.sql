-- Internal audiovisual production. No access through the public/client portal.
create table if not exists public.capture_scripts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  demand_id uuid references public.demands(id) on delete set null,
  planning_item_id uuid references public.client_monthly_plan_items(id) on delete set null,
  project_id uuid references public.production_projects(id) on delete set null,
  is_template boolean not null default false,
  title text not null check (length(trim(title)) between 1 and 200),
  format text not null default '',
  shoot_date date,
  shoot_time time,
  location text not null default '',
  responsible text not null default '',
  objective text not null default '',
  creative_direction text not null default '',
  references_text text not null default '',
  notes text not null default '',
  scenes jsonb not null default '[]'::jsonb check (jsonb_typeof(scenes) = 'array'),
  checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  completed_at timestamptz,
  archived_at timestamptz,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((is_template and client_id is null and demand_id is null and planning_item_id is null and project_id is null and completed_at is null) or (not is_template and client_id is not null))
);
create index if not exists capture_scripts_org_date_idx on public.capture_scripts(organization_id, shoot_date);
create index if not exists capture_scripts_client_idx on public.capture_scripts(client_id);
create index if not exists capture_scripts_project_idx on public.capture_scripts(project_id);
create unique index if not exists capture_scripts_demand_active_idx on public.capture_scripts(demand_id) where demand_id is not null and archived_at is null;
create unique index if not exists capture_scripts_planning_active_idx on public.capture_scripts(planning_item_id) where planning_item_id is not null and archived_at is null;
-- These full indexes support FK actions even for archived rows.
create index if not exists capture_scripts_demand_idx on public.capture_scripts(demand_id);
create index if not exists capture_scripts_planning_idx on public.capture_scripts(planning_item_id);
alter table public.capture_scripts enable row level security;
revoke all on public.capture_scripts from public, anon, authenticated;
grant select, insert, update, delete on public.capture_scripts to service_role;
-- All access goes through /api/capture-scripts, which checks auth and agency membership.

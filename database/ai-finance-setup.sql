-- Avesso AI: monthly financial guard, service-only ledger. Values in millionths of BRL.
create table if not exists public.ai_budget_settings (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 enabled boolean not null default false,
 limit_micros bigint not null default 50000000 check(limit_micros between 0 and 1000000000000),
 effective_fx numeric(10,4) not null default 6.5000 check(effective_fx between 1 and 100),
 client_limits jsonb not null default '{}'::jsonb check(jsonb_typeof(client_limits)='object'),
 agent_limits jsonb not null default '{}'::jsonb check(jsonb_typeof(agent_limits)='object'),
 updated_at timestamptz not null default now()
);
create table if not exists public.ai_usage_ledger (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 client_id uuid not null, client_name text not null, actor_id uuid not null,
 activity text not null, provider text not null, model text not null,
 month date not null, created_at timestamptz not null default now(),
 state text not null default 'reserved' check(state in ('reserved','uncertain','settled')),
 reserved_micros bigint not null check(reserved_micros>0),
 cost_micros bigint check(cost_micros>=0),
 input_tokens integer check(input_tokens>=0), output_tokens integer check(output_tokens>=0),
 input_rate numeric not null, output_rate numeric not null, effective_fx numeric not null,
 settled_at timestamptz, reconciled_by uuid, reconciliation_note text
);
alter table public.ai_budget_settings enable row level security;
alter table public.ai_usage_ledger enable row level security;
revoke all on public.ai_budget_settings,public.ai_usage_ledger from public,anon,authenticated;
grant select,insert,update on public.ai_budget_settings,public.ai_usage_ledger to service_role;
create index if not exists ai_usage_org_month on public.ai_usage_ledger(organization_id,month);
create index if not exists ai_usage_unresolved on public.ai_usage_ledger(organization_id) where state in ('reserved','uncertain');

create or replace function public.avesso_ai_reserve(p_org uuid,p_client uuid,p_name text,p_actor uuid,p_activity text,p_provider text,p_model text,p_input_bound integer,p_output_bound integer,p_input_rate numeric,p_output_rate numeric)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg public.ai_budget_settings%rowtype; m date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
 needed bigint; used bigint; client_used bigint; agent_used bigint; rid uuid;
begin
 if p_input_bound<=0 or p_output_bound<=0 or p_input_rate<=0 or p_output_rate<=0 then raise exception 'invalid reservation'; end if;
 if not exists(select 1 from public.clients where id=p_client and organization_id=p_org) then return jsonb_build_object('ok',false,'reason','Cliente inválido.'); end if;
 insert into public.ai_budget_settings(organization_id) values(p_org) on conflict do nothing;
 select * into cfg from public.ai_budget_settings where organization_id=p_org for update;
 if not cfg.enabled then return jsonb_build_object('ok',false,'reason','Consumo de IA pausado. Ative no Financeiro > Consumo de IA.'); end if;
 needed:=ceil((p_input_bound*p_input_rate+p_output_bound*p_output_rate)*cfg.effective_fx);
 select coalesce(sum(coalesce(cost_micros,reserved_micros)),0),
 coalesce(sum(coalesce(cost_micros,reserved_micros)) filter(where client_id=p_client),0),
 coalesce(sum(coalesce(cost_micros,reserved_micros)) filter(where activity=p_activity),0)
 into used,client_used,agent_used from public.ai_usage_ledger
 where organization_id=p_org and (month=m or state in ('reserved','uncertain'));
 if used+needed>cfg.limit_micros then return jsonb_build_object('ok',false,'reason','Limite mensal da agência insuficiente para esta execução.'); end if;
 if cfg.client_limits ? p_client::text and client_used+needed>(cfg.client_limits->>p_client::text)::bigint then return jsonb_build_object('ok',false,'reason','Limite mensal do cliente insuficiente.'); end if;
 if cfg.agent_limits ? p_activity and agent_used+needed>(cfg.agent_limits->>p_activity)::bigint then return jsonb_build_object('ok',false,'reason','Limite mensal da atividade ou agente insuficiente.'); end if;
 insert into public.ai_usage_ledger(organization_id,client_id,client_name,actor_id,activity,provider,model,month,reserved_micros,input_rate,output_rate,effective_fx)
 values(p_org,p_client,p_name,p_actor,p_activity,p_provider,p_model,m,needed,p_input_rate,p_output_rate,cfg.effective_fx) returning id into rid;
 return jsonb_build_object('ok',true,'id',rid,'reserved_micros',needed);
end $$;

create or replace function public.avesso_ai_settle(p_id uuid,p_input integer,p_output integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare entry public.ai_usage_ledger%rowtype;
begin
 select * into entry from public.ai_usage_ledger where id=p_id for update;
 if not found then raise exception 'unknown reservation'; end if;
 if entry.state='settled' then return jsonb_build_object('cost_micros',entry.cost_micros,'state',entry.state); end if;
 if p_input is null or p_output is null or p_input<0 or p_output<0 then
 update public.ai_usage_ledger set state='uncertain' where id=p_id;
 return jsonb_build_object('state','uncertain','reserved_micros',entry.reserved_micros);
 end if;
 update public.ai_usage_ledger set state='settled',input_tokens=p_input,output_tokens=p_output,
 cost_micros=ceil((p_input*input_rate+p_output*output_rate)*effective_fx),settled_at=now() where id=p_id returning * into entry;
 return jsonb_build_object('cost_micros',entry.cost_micros,'state',entry.state);
end $$;

create or replace function public.avesso_ai_summary(p_org uuid)
returns jsonb language sql security invoker set search_path='' as $$
with cfg as (select * from public.ai_budget_settings where organization_id=p_org),
 ledger as (select * from public.ai_usage_ledger where organization_id=p_org and (month=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date or state in ('reserved','uncertain'))),
 grouped_client as (select client_id,max(client_name) as name,sum(coalesce(cost_micros,0)) as cost_micros,sum(case when state<>'settled' then reserved_micros else 0 end) as reserved_micros,count(*) as calls from ledger group by client_id),
 grouped_agent as (select activity,sum(coalesce(cost_micros,0)) as cost_micros,sum(case when state<>'settled' then reserved_micros else 0 end) as reserved_micros,count(*) as calls from ledger group by activity),
 recent as (select id,created_at,client_name,activity,provider,model,state,cost_micros,reserved_micros,input_tokens,output_tokens,reconciled_by,reconciliation_note from ledger order by created_at desc limit 100)
select jsonb_build_object('settings',coalesce((select to_jsonb(cfg) from cfg),jsonb_build_object('enabled',false,'limit_micros',50000000,'effective_fx',6.5,'client_limits','{}'::jsonb,'agent_limits','{}'::jsonb)),
'month',to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),
'cost_micros',coalesce((select sum(cost_micros) from ledger),0),
'reserved_micros',coalesce((select sum(reserved_micros) from ledger where state<>'settled'),0),
'by_client',coalesce((select jsonb_agg(to_jsonb(grouped_client) order by cost_micros desc) from grouped_client),'[]'::jsonb),
'by_agent',coalesce((select jsonb_agg(to_jsonb(grouped_agent) order by cost_micros desc) from grouped_agent),'[]'::jsonb),
'recent',coalesce((select jsonb_agg(to_jsonb(recent) order by created_at desc) from recent),'[]'::jsonb)); $$;

revoke all on function public.avesso_ai_reserve(uuid,uuid,text,uuid,text,text,text,integer,integer,numeric,numeric) from public,anon,authenticated;
revoke all on function public.avesso_ai_settle(uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.avesso_ai_summary(uuid) from public,anon,authenticated;
grant execute on function public.avesso_ai_reserve(uuid,uuid,text,uuid,text,text,text,integer,integer,numeric,numeric),public.avesso_ai_settle(uuid,integer,integer),public.avesso_ai_summary(uuid) to service_role;

create or replace function public.avesso_ai_reconcile(p_org uuid,p_id uuid,p_actor uuid,p_input integer,p_output integer,p_note text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_ledger%rowtype; result jsonb;
begin
 if p_input is null or p_output is null or p_input<0 or p_output<0 or p_input>240000 or p_output>4000 or length(trim(coalesce(p_note,'')))<10 then raise exception 'Invalid reconciliation'; end if;
 select * into r from public.ai_usage_ledger where id=p_id and organization_id=p_org for update;
 if not found or r.state='settled' or (r.state='reserved' and r.created_at>now()-interval '10 minutes') then
 return jsonb_build_object('ok',false,'reason','Reserva indisponível para conciliação.'); end if;
 result:=public.avesso_ai_settle(p_id,p_input,p_output);
 update public.ai_usage_ledger set reconciled_by=p_actor,reconciliation_note=trim(p_note) where id=p_id;
 return result||jsonb_build_object('ok',true);
end $$;
revoke all on function public.avesso_ai_reconcile(uuid,uuid,uuid,integer,integer,text) from public,anon,authenticated;
grant execute on function public.avesso_ai_reconcile(uuid,uuid,uuid,integer,integer,text) to service_role;


-- Per-agency operating procedures. No direct access for browser roles.
create table if not exists public.ai_agent_settings (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 profiles jsonb not null check(jsonb_typeof(profiles)='object' and octet_length(profiles::text)<=64000),
 revision uuid not null default gen_random_uuid(),
 updated_at timestamptz not null default now(),
 updated_by uuid not null
);
alter table public.ai_agent_settings enable row level security;
revoke all on public.ai_agent_settings from public,anon,authenticated;
grant select,insert,update on public.ai_agent_settings to service_role;

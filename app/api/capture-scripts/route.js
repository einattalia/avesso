import {authenticate,adminDb} from '../../../lib/r2-server';
import {fail} from '../../../lib/upload-policy.mjs';
import {normalizeScript,normalizeId,canFinish,isVideo} from '../../../lib/capture-scripts.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const checked=r=>{if(r.error)throw r.error;return r.data};
const uid=(value,required=false)=>{try{return normalizeId(value,required)}catch(e){fail(e.message,400)}};
const roles=['agency_owner','agency_admin','team_member','super_admin'];
async function access(request,organizationId){
  const {db,user}=await authenticate(request);
  const members=checked(await db.from('organization_members').select('role').eq('organization_id',organizationId).eq('user_id',user.id).eq('is_active',true));
  if(!members?.some(m=>roles.includes(m.role)))fail('Roteiros são exclusivos da equipe desta agência.',403);
  return adminDb();
}
async function getClient(admin,org,id){
  const c=checked(await admin.from('clients').select('id,name,status').eq('id',id).eq('organization_id',org).maybeSingle());
  if(!c)fail('Cliente indisponível.',404);
  return c;
}
async function demandFor(admin,org,client,id){
  const d=checked(await admin.from('demands').select('id,title,type,planning_item_id,project_id,briefing,responsible_name').eq('id',id).eq('organization_id',org).eq('client_id',client).is('archived_at',null).maybeSingle());
  if(!d||!isVideo(d.type))fail('Card de vídeo indisponível.',404);
  return d;
}
async function validateLinks(admin,org,s){
  if(s.is_template)return s;
  await getClient(admin,org,s.client_id);
  if(s.demand_id){
    const d=await demandFor(admin,org,s.client_id,s.demand_id);
    if(s.planning_item_id&&d.planning_item_id!==s.planning_item_id)fail('O card não corresponde ao item do planejamento.',409);
    s.planning_item_id=d.planning_item_id||null;s.project_id=d.project_id||null;
  }
  if(s.planning_item_id){
    const p=checked(await admin.from('client_monthly_plan_items').select('id,format,removed_at').eq('id',s.planning_item_id).eq('organization_id',org).eq('client_id',s.client_id).maybeSingle());
    if(!p||p.removed_at||!isVideo(p.format))fail('Item de vídeo indisponível no planejamento.',409);
  }
  if(s.project_id){
    const p=checked(await admin.from('production_projects').select('id').eq('id',s.project_id).eq('organization_id',org).eq('client_id',s.client_id).is('archived_at',null).maybeSingle());
    if(!p)fail('Projeto indisponível.',409);
  }
  return s;
}
export async function POST(request){
  try{
    const raw=await request.text();if(raw.length>450000)fail('Roteiro muito extenso.',413);
    let b;try{b=JSON.parse(raw)}catch{fail('Solicitação inválida.',400)}
    const org=uid(b?.organizationId,true),admin=await access(request,org);
    const base=()=>admin.from('capture_scripts').select('*').eq('organization_id',org).is('archived_at',null);
    if(b.action==='list'){
      const client=uid(b.clientId),demand=uid(b.demandId);
      if(client)await getClient(admin,org,client);
      let query=base().eq('is_template',false),linkedDemand=null;
      if(client)query=query.eq('client_id',client);
      if(demand){
        if(!client)fail('Selecione o cliente.',400);
        linkedDemand=await demandFor(admin,org,client,demand);
        query=linkedDemand.planning_item_id?query.or('demand_id.eq.'+demand+',planning_item_id.eq.'+linkedDemand.planning_item_id):query.eq('demand_id',demand);
      }
      const [scripts,templates,clients]=await Promise.all([
        query.order('shoot_date',{ascending:true,nullsFirst:false}).order('updated_at',{ascending:false}).limit(1000),
        base().eq('is_template',true).order('title').limit(300),
        admin.from('clients').select('id,name,status').eq('organization_id',org).order('name').limit(1000)
      ]);
      return reply({scripts:checked(scripts),templates:checked(templates),clients:checked(clients),demand:linkedDemand});
    }
    if(b.action==='options'){
      const client=uid(b.clientId,true);await getClient(admin,org,client);
      const [demands,plans,projects]=await Promise.all([
        admin.from('demands').select('id,title,type,planning_item_id,project_id').eq('organization_id',org).eq('client_id',client).is('archived_at',null).order('created_at',{ascending:false}).limit(500),
        admin.from('client_monthly_plan_items').select('id,title,format,scheduled_date,plan_id').eq('organization_id',org).eq('client_id',client).is('removed_at',null).order('created_at',{ascending:false}).limit(500),
        admin.from('production_projects').select('id,title').eq('organization_id',org).eq('client_id',client).is('archived_at',null).order('created_at',{ascending:false}).limit(300)
      ]);
      return reply({demands:checked(demands).filter(x=>isVideo(x.type)),plans:checked(plans).filter(x=>isVideo(x.format)),projects:checked(projects)});
    }
    if(!['save','finish','reopen','archive','mark'].includes(b.action))fail('Operação inválida.',400);
    const id=uid(b.id),old=id?checked(await base().eq('id',id).maybeSingle()):null;
    if(id&&!old)fail('Roteiro indisponível.',404);
    if(old&&old.revision!==b.revision)fail('Outra pessoa atualizou este roteiro. Reabra para carregar a versão atual.',409);
    if(!id&&b.action!=='save')fail('Salve o roteiro primeiro.',400);
    let patch={};
    if(b.action==='save'){
      try{patch=normalizeScript(b.script)}catch(e){fail(e.message,400)}
      if(old&&old.is_template!==patch.is_template)fail('Tipo de roteiro inválido.',400);
      patch=await validateLinks(admin,org,patch);
      patch.completed_at=old?.completed_at&&canFinish(patch)?old.completed_at:null;
    }else if(b.action==='archive'){
      patch.archived_at=new Date().toISOString();
    }else{
      if(old.is_template)fail('Edite o modelo antes de utilizar.',400);
      if(b.action==='finish'){
        if(!canFinish(old))fail('Conclua todos os itens antes de finalizar a captação.',409);
        patch.completed_at=new Date().toISOString();
      }
      if(b.action==='reopen')patch.completed_at=null;
      if(b.action==='mark'){
        if(!['scenes','checklist'].includes(b.group)||!['pending','done','retake'].includes(b.status))fail('Item inválido.',400);
        const itemId=uid(b.itemId,true),items=old[b.group];
        if(!items.some(x=>x.id===itemId))fail('Item indisponível.',404);
        patch[b.group]=items.map(x=>x.id===itemId?{...x,status:b.status}:x);
        if(b.status!=='done')patch.completed_at=null;
      }
    }
    patch.updated_at=new Date().toISOString();
    if(!old){
      const result=await admin.from('capture_scripts').insert({...patch,organization_id:org}).select('*').single();
      if(result.error?.code==='23505')fail('Já existe um roteiro para esse conteúdo. Abra o roteiro existente.',409);
      return reply({script:checked(result)});
    }
    const result=await admin.from('capture_scripts').update({...patch,revision:old.revision+1}).eq('id',id).eq('organization_id',org).eq('revision',b.revision).is('archived_at',null).select('*').maybeSingle();
    if(result.error?.code==='23505')fail('Já existe um roteiro para esse conteúdo.',409);
    const script=checked(result);if(!script)fail('O roteiro foi atualizado por outra pessoa. Reabra e tente novamente.',409);
    return reply({script});
  }catch(e){
    if(e.status)return reply({error:e.message},e.status);
    console.error('AVESSO capture scripts',{code:e.code||'unknown'});
    return reply({error:'Não foi possível acessar os roteiros. Tente novamente.'},500);
  }
}

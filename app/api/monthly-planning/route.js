import {authenticate,adminDb} from '../../../lib/r2-server';
import {fail} from '../../../lib/upload-policy.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0'};
const reply=(body,status=200)=>Response.json(body,{status,headers});
const checked=result=>{if(result.error)throw result.error;return result.data};
const cleanText=(value,max,label,required=false)=>{
  if(typeof value!=='string')fail(`${label} inválido.`);
  const clean=value.trim();
  if(clean.length>max||(required&&!clean))fail(`${label} deve conter até ${max} caracteres.`);
  return clean;
};
const validMonth=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}$/.test(value))fail('Mês inválido.');
  const [year,month]=value.split('-').map(Number);
  if(month<1||month>12||year<2000||year>2100)fail('Mês inválido.');
  return `${value}-01`;
};
const monthFromDate=value=>String(value||'').slice(0,7);
const snapshotOf=item=>({title:item.title,description:item.description,format:item.format||null,designer_id:item.designer_id||null,videomaker_id:item.videomaker_id||null,agency_suggestion:item.agency_suggestion||null});

async function agencyForClient(request,clientId){
  if(typeof clientId!=='string')fail('Cliente inválido.');
  const {db,user}=await authenticate(request),admin=adminDb();
  const client=checked(await admin.from('clients').select('id,name,organization_id').eq('id',clientId).maybeSingle());
  if(!client)fail('Cliente indisponível.',404);
  const members=checked(await db.from('organization_members').select('role').eq('organization_id',client.organization_id).eq('user_id',user.id).eq('is_active',true));
  if(!members?.some(member=>member.role&&member.role!=='client_user'))fail('Sem acesso a este cliente.',403);
  return {db,user,admin,client};
}
async function getPlan(admin,client,planId){
  const q=admin.from('client_monthly_plans').select('*').eq('client_id',client.id).eq('organization_id',client.organization_id);
  const plan=checked(await q.eq('id',planId).maybeSingle());
  if(!plan)fail('Planejamento indisponível.',404);
  return plan;
}
const productionFields='id,title,type,status,responsible_name,created_at,publish_date,delivered_at,planning_item_id,planning_extra_month';
function calendarPeriod(month){
  const [year,number]=month.split('-').map(Number);
  return {period_start:month,period_end:new Date(Date.UTC(year,number,0)).toISOString().slice(0,10)};
}
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)fail('Informe uma data válida.');
  return value;
}
function localDate(value){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
  const part=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return part.year+'-'+part.month+'-'+part.day;
}
async function validatePeriod(admin,client,planId,start,end){
  if(end<start)fail('A data final deve ser igual ou posterior à inicial.');
  const plans=checked(await admin.from('client_monthly_plans').select('id,plan_month,period_start,period_end').eq('organization_id',client.organization_id).eq('client_id',client.id));
  for(const p of plans){if(p.id===planId)continue;const other={...calendarPeriod(p.plan_month),...Object.fromEntries(Object.entries(p).filter(([,v])=>v!=null))};if(p.plan_month===start.slice(0,7)+'-01')fail('Já existe um planejamento iniciado neste mês.',409);if(start<=other.period_end&&end>=other.period_start)fail('Este período se sobrepõe a outro planejamento do cliente. Ajuste as datas para evitar dupla contagem.',409)}
}
function productionQuery(admin,client){
  return admin.from('demands').select(productionFields).eq('organization_id',client.organization_id).eq('client_id',client.id).is('archived_at',null);
}
async function getExtras(admin,client,month=null){
  const plans=checked(await admin.from('client_monthly_plans').select('plan_month,period_start,period_end').eq('organization_id',client.organization_id).eq('client_id',client.id).order('plan_month',{ascending:false}));
  const ranges=plans.map(p=>({plan_month:p.plan_month,period_start:p.period_start||p.plan_month,period_end:p.period_end||calendarPeriod(p.plan_month).period_end}));
  const rows=[];
  for(let offset=0;;offset+=500){
    let q=productionQuery(admin,client).not('planning_extra_month','is',null);
    const batch=checked(await q.order('created_at',{ascending:false}).order('id').range(offset,offset+499))||[];
    for(const card of batch){const period=card.planning_extra_month;if(!month||period===month)rows.push({...card,planning_extra_month:period})}
    if(batch.length<500)return rows;
  }
}
async function getLinkedProduction(admin,client,items,plan){
  const ids=items.map(item=>item.id),rows=[];
  for(let i=0;i<ids.length;i+=100){
    rows.push(...(checked(await productionQuery(admin,client).in('planning_item_id',ids.slice(i,i+100)))||[]));
  }
  if(plan){
    const project=checked(await admin.from('production_projects').select('id').eq('organization_id',client.organization_id).eq('client_id',client.id).eq('planning_plan_id',plan.id).maybeSingle());
    if(project){for(let offset=0;;offset+=500){const batch=checked(await productionQuery(admin,client).eq('project_id',project.id).is('planning_item_id',null).is('planning_extra_month',null).order('id').range(offset,offset+499))||[];rows.push(...batch);if(batch.length<500)break}}
  }
  return rows;
}
async function getDeliveryReport(admin,client,period){
  return checked(await admin.from('client_monthly_delivery_reports').select('period,snapshot,published_at').eq('organization_id',client.organization_id).eq('client_id',client.id).eq('period',period).maybeSingle());
}
const delivered=card=>['posted','delivered'].includes(card.status);
function makeDeliverySnapshot(items,extras,production){
  const byItem=new Map(production.map(card=>[card.planning_item_id,card]));
  const fields=card=>card?{productionTitle:card.title,productionType:card.type,productionStatus:card.status,publishDate:card.publish_date,deliveredAt:card.delivered_at}:null;
  const rows=[...items.map(item=>({kind:'planned',title:item.title,format:item.format,planStatus:item.status,production:fields(byItem.get(item.id))})),...production.filter(card=>!card.planning_item_id).map(card=>({kind:'manual',title:card.title,format:card.type,production:fields(card)})),...extras.map(card=>({kind:'extra',title:card.title,format:card.type,production:fields(card)}))];
  const countDelivered=[...production,...extras].filter(delivered).length;
  return {planned:items.length,extras:extras.length,manual:production.filter(card=>!card.planning_item_id).length,produced:production.length+extras.length,delivered:countDelivered,pending:rows.length-countDelivered,rows};
}
async function logEvents(admin,plan,items,event,actorName,note=''){
  if(!items.length)return;
  const rows=items.map(item=>({plan_id:plan.id,item_id:item.id,organization_id:plan.organization_id,client_id:plan.client_id,actor_type:'agency',event,actor_name:actorName,note,snapshot:snapshotOf(item)}));
  checked(await admin.from('client_monthly_plan_item_events').insert(rows));
}

export async function POST(request){
  try{
    const raw=await request.text();
    if(raw.length>120000)fail('Solicitação muito grande.',413);
    let body;try{body=JSON.parse(raw)}catch{fail('Solicitação inválida.')}
    const {admin,user,client}=await agencyForClient(request,body.clientId);
    const actorName=(user.email||'Equipe Avesso').slice(0,160);
    if(body.action==='listPlans'){
      const plans=checked(await admin.from('client_monthly_plans').select('id,plan_month,period_start,period_end,approval_deadline,status,updated_at,shared_at').eq('client_id',client.id).eq('organization_id',client.organization_id).order('plan_month',{ascending:false}));
      const ids=plans.map(plan=>plan.id);
      const items=ids.length?checked(await admin.from('client_monthly_plan_items').select('plan_id,status').in('plan_id',ids).is('removed_at',null)):[];
      const counts=new Map();
      for(const item of items){const count=counts.get(item.plan_id)||{total:0,pending:0,approved:0,changes:0};count.total++;if(item.status==='pending')count.pending++;if(item.status==='approved')count.approved++;if(item.status==='changes_requested')count.changes++;counts.set(item.plan_id,count)}
      const extras=await getExtras(admin,client),extraCounts=new Map();
      for(const row of extras){const key=row.planning_extra_month;extraCounts.set(key,(extraCounts.get(key)||0)+1)}
      const byMonth=new Map(plans.map(plan=>[plan.plan_month,{...plan,ideaCounts:counts.get(plan.id)||{total:0,pending:0,approved:0,changes:0},extraCount:extraCounts.get(plan.plan_month)||0}]));
      for(const [month,count] of extraCounts){if(!byMonth.has(month))byMonth.set(month,{id:null,plan_month:month,status:'extras_only',ideaCounts:{total:0},extraCount:count})}
      const reports=checked(await admin.from('client_monthly_delivery_reports').select('period').eq('organization_id',client.organization_id).eq('client_id',client.id));
      for(const report of reports){if(!byMonth.has(report.period))byMonth.set(report.period,{id:null,plan_month:report.period,status:'extras_only',ideaCounts:{total:0},extraCount:0})}
      return reply({plans:[...byMonth.values()].sort((a,b)=>b.plan_month.localeCompare(a.plan_month))});
    }
    if(body.action==='load'){
      const targetMonth=validMonth(body.month);
      const [plan,extras,deliveryReport]=await Promise.all([
        admin.from('client_monthly_plans').select('*').eq('client_id',client.id).eq('organization_id',client.organization_id).eq('plan_month',targetMonth).maybeSingle().then(checked),
        getExtras(admin,client,targetMonth),getDeliveryReport(admin,client,targetMonth)
      ]);
      if(!plan)return reply({plan:null,items:[],events:[],extras,production:[],deliveryReport});
      const items=checked(await admin.from('client_monthly_plan_items').select('*').eq('plan_id',plan.id).is('removed_at',null).order('position',{ascending:true}).order('created_at',{ascending:true}).order('id',{ascending:true}));
      const events=checked(await admin.from('client_monthly_plan_item_events').select('id,item_id,event,actor_type,actor_name,note,snapshot,created_at').eq('plan_id',plan.id).order('created_at',{ascending:false}).limit(250));
      const suggestions=new Map();for(const event of events){if(event.actor_type==='agency'&&!suggestions.has(event.item_id))suggestions.set(event.item_id,event.snapshot?.agency_suggestion||'')}
      const production=await getLinkedProduction(admin,client,items,plan);
      return reply({plan,items:items.map(item=>({...item,agency_suggestion:suggestions.get(item.id)||''})),events,extras,production,deliveryReport});
    }
    if(body.action==='publishDeliveryReport'){
      const period=validMonth(body.month);
      const plan=checked(await admin.from('client_monthly_plans').select('id,status,period_start,period_end').eq('organization_id',client.organization_id).eq('client_id',client.id).eq('plan_month',period).maybeSingle());
      if(plan&&plan.status!=='shared')fail('Compartilhe o planejamento antes de publicar o relatório de fechamento.',409);
      const items=plan?checked(await admin.from('client_monthly_plan_items').select('id,title,format,status').eq('plan_id',plan.id).eq('organization_id',client.organization_id).eq('client_id',client.id).is('removed_at',null).order('position')):[];
      const [extras,production]=await Promise.all([getExtras(admin,client,period),getLinkedProduction(admin,client,items,plan)]);
      const cards=[...production,...extras];
      if(!cards.length||!cards.every(delivered))fail('Conclua todos os cards vinculados e extras antes de publicar o fechamento.',409);
      const snapshot={...makeDeliverySnapshot(items,extras,production),periodStart:plan?.period_start||period,periodEnd:plan?.period_end||calendarPeriod(period).period_end};
      const deliveryReport=checked(await admin.from('client_monthly_delivery_reports').upsert({organization_id:client.organization_id,client_id:client.id,period,snapshot,published_at:new Date().toISOString()},{onConflict:'organization_id,client_id,period'}).select('period,snapshot,published_at').single());
      return reply({deliveryReport});
    }
    if(body.action==='create'){
      const planMonth=validMonth(body.month);
      const existing=checked(await admin.from('client_monthly_plans').select('*').eq('client_id',client.id).eq('plan_month',planMonth).maybeSingle());
      if(existing)return reply({plan:existing,created:false});
      const dates=body.startDate&&body.endDate?{period_start:validDate(body.startDate),period_end:validDate(body.endDate)}:calendarPeriod(planMonth);
      if(dates.period_start.slice(0,7)!==body.month)fail('O mês de início não corresponde ao período.');
      await validatePeriod(admin,client,null,dates.period_start,dates.period_end);
      const plan=checked(await admin.from('client_monthly_plans').insert({client_id:client.id,organization_id:client.organization_id,plan_month:planMonth,...dates,status:'draft'}).select('*').single());
      return reply({plan,created:true});
    }
    const plan=await getPlan(admin,client,body.planId);
    if(body.action==='savePeriod'){
      const start=validDate(body.startDate),end=validDate(body.endDate),newMonth=validMonth(start.slice(0,7));
      await validatePeriod(admin,client,plan.id,start,end);
      if(newMonth!==plan.plan_month&&await getDeliveryReport(admin,client,plan.plan_month))fail('Este mês já tem relatório publicado. Não é possível mudar o mês de início.',409);
      const saved=checked(await admin.from('client_monthly_plans').update({plan_month:newMonth,period_start:start,period_end:end,updated_at:new Date().toISOString()}).eq('id',plan.id).eq('organization_id',client.organization_id).eq('client_id',client.id).select('*').single());
      return reply({plan:saved});
    }
    if(body.action==='deletePlan'){
      checked(await admin.from('client_monthly_plans').delete().eq('id',plan.id).eq('client_id',client.id).eq('organization_id',client.organization_id));
      return reply({deleted:true});
    }
    if(body.action==='saveApprovalDeadline'){
       const deadline=body.approvalDeadline;
       if(deadline!==null&&deadline!==undefined&&(typeof deadline!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(deadline)||!Number.isFinite(Date.parse(deadline+'T00:00:00.000Z'))||new Date(deadline+'T00:00:00.000Z').toISOString().slice(0,10)!==deadline))fail('Data prevista para aprovação inválida.');
       const updated=checked(await admin.from('client_monthly_plans').update({approval_deadline:deadline||null,updated_at:new Date().toISOString()}).eq('id',plan.id).eq('client_id',client.id).eq('organization_id',client.organization_id).select('*').single());
       return reply({plan:updated});
     }
     if(body.action==='updateMonth'){
      const newMonth=validMonth(body.newMonth);
      if(monthFromDate(newMonth)===monthFromDate(plan.plan_month))return reply({plan,changed:false});
      const conflict=checked(await admin.from('client_monthly_plans').select('id').eq('client_id',client.id).eq('plan_month',newMonth).neq('id',plan.id).maybeSingle());
      if(conflict)fail('Já existe um planejamento para o mês escolhido.',409);
      const dates=calendarPeriod(newMonth);await validatePeriod(admin,client,plan.id,dates.period_start,dates.period_end);
      if(await getDeliveryReport(admin,client,plan.plan_month))fail('Este mês já tem relatório publicado. Não é possível mudar o mês de início.',409);
      const updated=checked(await admin.from('client_monthly_plans').update({plan_month:newMonth,...dates,updated_at:new Date().toISOString()}).eq('id',plan.id).eq('client_id',client.id).eq('organization_id',client.organization_id).select('*').single());
      return reply({plan:updated,changed:true});
    }
    if(body.action==='reorderItems'){
      const validIds=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=1000&&ids.every(id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))&&new Set(ids).size===ids.length;
      if(!validIds(body.itemIds)||!validIds(body.previousIds))fail('Ordem inválida.');
      const changed=checked(await admin.rpc('avesso_reorder_monthly_plan_items',{p_plan_id:plan.id,p_client_id:client.id,p_organization_id:client.organization_id,p_previous_ids:body.previousIds,p_item_ids:body.itemIds}));
      if(!changed)fail('O planejamento foi alterado por outra pessoa. Atualize a página e tente novamente.',409);
      return reply({reordered:true});
    }
    if(body.action==='saveItem'){
      if(body.itemId&&typeof body.itemId!=='string')fail('Item inválido.');
      const title=cleanText(body.title,200,'O título',true),description=cleanText(body.description||'',20000,'A descrição');
      const format=body.format?cleanText(body.format,80,'O formato'):null;
      const agencySuggestion=cleanText(body.agencySuggestion||'',5000,'A sugestão da agência');
      const designerId=body.designerId||null,videomakerId=body.videomakerId||null;
      if(designerId!==null&&typeof designerId!=='string')fail('Designer inválido.');
      if(videomakerId!==null&&typeof videomakerId!=='string')fail('Videomaker inválido.');
      const assignments=[];if(designerId)assignments.push({id:designerId,role:'designer',label:'Designer'});if(videomakerId)assignments.push({id:videomakerId,role:'videomaker',label:'Videomaker'});
      if(assignments.length){const ids=assignments.map(person=>person.id);const team=checked(await admin.from('agency_team_members').select('id,role').eq('organization_id',client.organization_id).in('id',ids));for(const person of assignments)if(!team.some(member=>member.id===person.id&&member.role===person.role))fail(`${person.label} indisponível nesta organização.`,403)}
      const scheduledDate=null;
      if(scheduledDate&&!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate))fail('Data inválida.');
      let old=null,oldSuggestion='';
      if(body.itemId){old=checked(await admin.from('client_monthly_plan_items').select('*').eq('id',body.itemId).eq('plan_id',plan.id).eq('client_id',client.id).is('removed_at',null).maybeSingle());if(!old)fail('Arte indisponível.',404);const priorEvents=checked(await admin.from('client_monthly_plan_item_events').select('snapshot').eq('item_id',old.id).eq('actor_type','agency').order('created_at',{ascending:false}).limit(1));oldSuggestion=priorEvents[0]?.snapshot?.agency_suggestion||''}
      const changed=!old||old.title!==title||old.description!==description||old.format!==(format||null)||old.designer_id!==(designerId||null)||old.videomaker_id!==(videomakerId||null)||oldSuggestion!==agencySuggestion;
      const status=!old?(plan.status==='shared'?'pending':'draft'):changed&&plan.status==='shared'?'pending':old.status;
      const reviewNote=changed&&plan.status==='shared'?null:old?.review_note||null;
      let position=old?.position;
      if(!old){const last=checked(await admin.from('client_monthly_plan_items').select('position').eq('plan_id',plan.id).is('removed_at',null).order('position',{ascending:false}).limit(1));position=(last?.[0]?.position??-1)+1}
      const row={plan_id:plan.id,organization_id:client.organization_id,client_id:client.id,title,description,format,scheduled_date:scheduledDate,designer_id:designerId,videomaker_id:videomakerId,position,status,review_note:reviewNote,responded_at:changed&&plan.status==='shared'?null:old?.responded_at||null,updated_at:new Date().toISOString()};
      const saved=checked(old?await admin.from('client_monthly_plan_items').update(row).eq('id',old.id).select('*').single():await admin.from('client_monthly_plan_items').insert(row).select('*').single());
      await logEvents(admin,plan,[{...saved,agency_suggestion:agencySuggestion}],old?'edited':'created',actorName,old&&changed&&old.status==='changes_requested'?'A equipe atualizou a arte após o pedido de ajuste.':'');
      return reply({item:saved});
    }
    if(body.action==='removeItem'){
      if(typeof body.itemId!=='string')fail('Arte inválida.');
      const old=checked(await admin.from('client_monthly_plan_items').select('*').eq('id',body.itemId).eq('plan_id',plan.id).eq('client_id',client.id).is('removed_at',null).maybeSingle());
      if(!old)fail('Arte indisponível.',404);
      const removed=checked(await admin.from('client_monthly_plan_items').update({removed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',old.id).select('*').single());
      await logEvents(admin,plan,[removed],'removed',actorName);
      return reply({removed:true});
    }
    if(body.action==='share'){
      if(plan.status==='shared')fail('Este planejamento já foi compartilhado.',409);
      const items=checked(await admin.from('client_monthly_plan_items').select('*').eq('plan_id',plan.id).is('removed_at',null).order('position',{ascending:true}));
      if(!items.length)fail('Adicione pelo menos uma arte antes de compartilhar.');
       if(!plan.approval_deadline)fail('Defina a data prevista para aprovação antes de compartilhar o planejamento.');
      const updatedPlan=checked(await admin.from('client_monthly_plans').update({status:'shared',shared_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',plan.id).eq('status','draft').select('*').single());
      const updatedItems=checked(await admin.from('client_monthly_plan_items').update({status:'pending',review_note:null,responded_at:null,updated_at:new Date().toISOString()}).eq('plan_id',plan.id).eq('status','draft').is('removed_at',null).select('*'));
      await logEvents(admin,updatedPlan,updatedItems,'shared',actorName);
      return reply({plan:updatedPlan,items:updatedItems});
    }
    if(body.action==='resend'){
      if(plan.status!=='shared')fail('Compartilhe o planejamento antes de reenviar.',409);
      const items=checked(await admin.from('client_monthly_plan_items').select('*').eq('plan_id',plan.id).eq('status','changes_requested').is('removed_at',null));
      if(!items.length)fail('Não há artes com ajustes solicitados para reenviar.');
      const updated=checked(await admin.from('client_monthly_plan_items').update({status:'pending',review_note:null,responded_at:null,updated_at:new Date().toISOString()}).in('id',items.map(item=>item.id)).select('*'));
      await logEvents(admin,plan,updated,'resent',actorName,'Nova versão enviada para avaliação.');
      return reply({items:updated});
    }
    fail('Operação inválida.');
  }catch(error){
    if(!error.status)console.error('AVESSO monthly planning update failed',{code:error.code||error.name});
    return reply({error:error.status?error.message:'Não foi possível atualizar o planejamento.'},error.status||400);
  }
}

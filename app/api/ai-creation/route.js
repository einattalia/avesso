import {authenticate,briefingAccess,adminDb} from '../../../lib/r2-server';
import {fail} from '../../../lib/upload-policy.mjs';
import {creationPrompt,responseText,claudeResponseText,creationTools,agentTeam,defaultAgentProfiles,validateAgentProfiles} from '../../../lib/ai-creation.mjs';

import {reservationParameters,billableUsage,asMicros,validatedLimits} from '../../../lib/ai-finance.mjs';
import {randomUUID} from 'node:crypto';
const financialRoles=['super_admin','agency_owner','agency_admin'];
async function agentConfig(admin,org){
 const row=checked(await admin.from('ai_agent_settings').select('profiles,revision,updated_at').eq('organization_id',org).maybeSingle());
 return {profiles:row?validateAgentProfiles(row.profiles):defaultAgentProfiles,revision:row?.revision||'default',updatedAt:row?.updated_at||null};
}
async function agents(db,user,b){
 if(typeof b.organizationId!=='string')fail('Selecione uma agência.');
 const members=checked(await db.from('organization_members').select('role').eq('organization_id',b.organizationId).eq('user_id',user.id).eq('is_active',true));
 if(!members?.some(m=>m.role&&m.role!=='client_user'))fail('Somente a equipe da agência pode consultar os agentes.',403);
 const canEdit=members.some(m=>financialRoles.includes(m.role)),admin=adminDb();
 if(b.action==='agents_save'){
  if(!canEdit)fail('Somente administradores podem configurar agentes.',403);
  const profiles=validateAgentProfiles(b.profiles);
  if(typeof b.revision!=='string')fail('Atualize as configurações antes de salvar.');
  const current=await agentConfig(admin,b.organizationId);
  if(current.revision!==b.revision)fail('A configuração dos agentes mudou. Atualize e tente novamente.',409);
  const revision=randomUUID(),updatedAt=new Date().toISOString();
  const payload={profiles,revision,updated_at:updatedAt,updated_by:user.id};
  if(current.revision==='default'){
   const result=await admin.from('ai_agent_settings').insert({...payload,organization_id:b.organizationId});
   if(result.error?.code==='23505')fail('A configuração mudou. Atualize e tente novamente.',409);
   checked(result);
  }else{
   const result=checked(await admin.from('ai_agent_settings').update(payload).eq('organization_id',b.organizationId).eq('revision',b.revision).select('revision').maybeSingle());
   if(!result)fail('A configuração mudou. Atualize e tente novamente.',409);
  }
  return Response.json({profiles,revision,updatedAt,canEdit},{headers});
 }
 return Response.json({...await agentConfig(admin,b.organizationId),canEdit},{headers});
}
async function finance(db,user,b){
 if(typeof b.organizationId!=='string')fail('Selecione uma agência.');
 const m=checked(await db.from('organization_members').select('role').eq('organization_id',b.organizationId).eq('user_id',user.id).eq('is_active',true));
 if(!m?.some(x=>financialRoles.includes(x.role)))fail('Somente administradores podem consultar e configurar o orçamento de IA.',403);
 const admin=adminDb();
 const clients=checked(await db.from('clients').select('id,name').eq('organization_id',b.organizationId).order('name'));
 if(b.action==='finance_reconcile'){
  if(typeof b.reservationId!=='string'||!Number.isInteger(b.inputTokens)||!Number.isInteger(b.outputTokens)||b.inputTokens<0||b.outputTokens<0||b.inputTokens>240000||b.outputTokens>4000||typeof b.note!=='string'||b.note.trim().length<10||b.note.length>1000||b.confirmed!==true)fail('Confirme os tokens da fatura e preencha uma justificativa.');
  const result=checked(await admin.rpc('avesso_ai_reconcile',{p_org:b.organizationId,p_id:b.reservationId,p_actor:user.id,p_input:b.inputTokens,p_output:b.outputTokens,p_note:b.note}));if(!result?.ok)fail(result?.reason||'Não foi possível conciliar.',409);
 }
 if(b.action==='finance_save'){
  if(typeof b.enabled!=='boolean'||typeof b.effectiveFx!=='number'||!Number.isFinite(b.effectiveFx)||b.effectiveFx<1||b.effectiveFx>100)fail('Configuração financeira inválida.');
  const settings={organization_id:b.organizationId,enabled:b.enabled,limit_micros:asMicros(b.limitBRL),effective_fx:b.effectiveFx,
    client_limits:validatedLimits(b.clientLimits,clients.map(c=>c.id)),agent_limits:validatedLimits(b.agentLimits,[...creationTools,...agentTeam].map(a=>a.id)),updated_at:new Date().toISOString()};
  checked(await admin.from('ai_budget_settings').upsert(settings,{onConflict:'organization_id'}));
 }
 return Response.json({...checked(await admin.rpc('avesso_ai_summary',{p_org:b.organizationId})),clients,activities:[...creationTools,...agentTeam].map(a=>({id:a.id,name:a.name}))},{headers});
}

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store'};
const checked=r=>{if(r.error)throw r.error;return r.data};
const active=new Map();
export async function POST(request){
 let lock,reservation,admin;
 try{
  const {db,user}=await authenticate(request);
  const raw=await request.text();if(raw.length>32000)fail('O briefing ultrapassou o limite.',413);
  let b;try{b=JSON.parse(raw)}catch{fail('Pedido inválido.')}
  if(b&&['agents','agents_save'].includes(b.action))return await agents(db,user,b);
  if(b&&['finance','finance_save','finance_reconcile'].includes(b.action))return await finance(db,user,b);
  if(!b||typeof b.clientId!=='string')fail('Selecione um cliente.');
  const {d}=await briefingAccess(db,user,b.clientId);
  const providers=[{id:'openai',name:'ChatGPT (OpenAI)',configured:!!process.env.OPENAI_API_KEY},{id:'anthropic',name:'Claude (Anthropic)',configured:!!process.env.ANTHROPIC_API_KEY}];
  if(b.action==='status')return Response.json({configured:providers.some(p=>p.configured),providers},{headers});
  if(b.action!=='generate')fail('Operação inválida.');
  const provider=b.provider===undefined?'openai':b.provider;
  if(!providers.some(p=>p.id===provider))fail('Selecione uma IA válida.');
  const connection=providers.find(p=>p.id===provider);
  if(!connection.configured)fail(`A geração com ${connection.name} ainda não foi ativada. Configure a chave desta IA para gerar conteúdos.`,503);
  const fields={};for(const [key,max] of Object.entries({tool:20,topic:12000,objective:1000,audience:1000,tone:500,quantity:500,month:30,previous:12000})){if(b[key]!=null&&typeof b[key]!=='string')fail('Briefing inválido.');fields[key]=(b[key]||'').trim();if(fields[key].length>max)fail('Um dos campos ultrapassou o limite.');}
  if(!fields.topic)fail('Descreva o que deseja criar.');
  // Bound concurrent requests per user in this server instance; provider limits remain separate.
  if(active.has(user.id))fail('Uma criação está em andamento. Aguarde antes de gerar novamente.',429);lock=user.id;active.set(lock,true);
  const client=checked(await db.from('clients').select('name').eq('id',d.client_id).single());
  const materials=checked(await db.from('client_materials').select('title,body,category').eq('client_id',d.client_id).eq('section','branding').order('updated_at',{ascending:false}).limit(12));
  const context=(materials||[]).map(m=>`${m.title}\n${m.body||''}`).join('\n\n').slice(0,12000);
  let agentProfile;
  if(agentTeam.some(a=>a.id===fields.tool)){
   const config=await agentConfig(adminDb(),d.organization_id);
   if(b.agentRevision!==undefined&&b.agentRevision!==config.revision)fail('A configuração dos agentes foi alterada. Atualize e reinicie a missão.',409);
   agentProfile=config.profiles[fields.tool];
  }
  const input=creationPrompt({...fields,clientName:client.name,context,agentProfile});
  const claude=provider==='anthropic';
  const model=claude?(process.env.ANTHROPIC_TEXT_MODEL||'claude-sonnet-5-5'):(process.env.OPENAI_TEXT_MODEL||'gpt-6-luna');
  const params=reservationParameters(provider,model,input);
  admin=adminDb();
  const reserved=checked(await admin.rpc('avesso_ai_reserve',{p_org:d.organization_id,p_client:d.client_id,p_name:client.name,p_actor:user.id,p_activity:fields.tool,p_provider:provider,p_model:model,...params}));
  if(!reserved?.ok||!reserved.id)fail(reserved?.reason||'Não foi possível reservar o orçamento de IA.',402);
  reservation=reserved.id;
  const response=await fetch(claude?'https://api.anthropic.com/v1/messages':'https://api.openai.com/v1/responses',{
   method:'POST',headers:claude?{Authorization:`Bearer ${process.env.ANTHROPIC_API_KEY}`,'anthropic-version':'2026-10-21','Content-Type':'application/json'}:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},
   body:JSON.stringify(claude?{model,max_tokens:4000,messages:[{role:'user',content:input}]}:{model,input,store:false,max_output_tokens:4000}),signal:AbortSignal.timeout(50000)
  });
  if(!response.ok){
   if(response.status===429)fail(`O limite ou saldo de ${connection.name} foi atingido. Confira a conta da API antes de tentar novamente.`,429);
   if([401,403].includes(response.status))fail(`A chave de ${connection.name} não foi aceita. Confira as credenciais e permissões na configuração do servidor.`,502);
   fail(`Não foi possível gerar com ${connection.name} agora. Confira a configuração e tente novamente.`,502);
  }
  const data=await response.json();
  const [inputTokens,outputTokens]=billableUsage(data,provider);
  const financial=checked(await admin.rpc('avesso_ai_settle',{p_id:reservation,p_input:inputTokens,p_output:outputTokens}));
  reservation=null;
  let text;try{text=claude?claudeResponseText(data):responseText(data)}catch(e){fail(e.message,502)}
  return Response.json({text,provider,model,financial,usage:data.usage?{input_tokens:data.usage.input_tokens,output_tokens:data.usage.output_tokens}:null},{headers});
 }catch(e){return Response.json({error:e.status?e.message:e.name==='TimeoutError'?'A geração demorou mais do que o esperado. Tente um pedido menor.':'Não foi possível concluir a criação.'},{status:e.status||500,headers});}
 finally{if(reservation&&admin){try{await admin.rpc('avesso_ai_settle',{p_id:reservation,p_input:null,p_output:null})}catch{/* Persistent reservation remains counted. */}}if(lock)active.delete(lock)}
}

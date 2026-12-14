import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/api-fixture.mjs';
import {defaultAgentProfiles,validateAgentProfiles,creationPrompt} from '../lib/ai-creation.mjs';
const modified=()=>({...structuredClone(defaultAgentProfiles),agent_gaia:{...defaultAgentProfiles.agent_gaia,mission:'Priorizar conversão sem alterar briefing.'}});
test('four complete default procedures, with fixed guards preserved',()=>{
 assert.equal(Object.keys(validateAgentProfiles(defaultAgentProfiles)).length,4);
 const prompt=creationPrompt({tool:'agent_gaia',clientName:'Marca',agentProfile:modified().agent_gaia});
 assert.match(prompt,/Priorizar conversão/); assert.match(prompt,/restrições fixas do agente prevalecem/);
 assert.throws(()=>validateAgentProfiles({...defaultAgentProfiles,foreign:{}}));assert.throws(()=>validateAgentProfiles({...defaultAgentProfiles,agent_atlas:{...defaultAgentProfiles.agent_atlas,mission:' '}}));
});
test('team can read but only administrators can modify; client and foreign org blocked',async()=>{
 for(const opts of [{client:true},{member:false}]){
  const f=await fixture({routeName:'ai-creation',...opts});
  assert.equal((await f.request({action:'agents',organizationId:'org'})).status,403);
 }
 const f=await fixture({routeName:'ai-creation',memberRole:'team_member'});
 assert.equal((await f.request({action:'agents',organizationId:'other'})).status,403);
 const r=await f.request({action:'agents',organizationId:'org'});assert.equal(r.status,200);assert.equal(r.body.canEdit,false);
 assert.equal((await f.request({action:'agents_save',organizationId:'org',revision:'default',profiles:modified()})).status,403);
});
test('admin saves procedure, correct org is used on generation, stale revisions rejected before provider',async()=>{
 let payload,calls=0;const f=await fixture({routeName:'ai-creation',memberRole:'agency_admin',aiKey:'private',aiFetch:async(_url,opts)=>{calls++;payload=JSON.parse(opts.body);return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Rascunho'}]}],usage:{input_tokens:100,output_tokens:100}})}});
 const save=await f.request({action:'agents_save',organizationId:'org',revision:'default',profiles:modified()});
 assert.equal(save.status,200);assert.notEqual(save.body.revision,'default');
 assert.equal((await f.request({action:'agents_save',organizationId:'org',revision:'default',profiles:modified()})).status,409);
 assert.equal((await f.request({action:'generate',clientId:'client',tool:'agent_gaia',topic:'Planejamento',agentRevision:'default'})).status,409);assert.equal(calls,0);
 const res=await f.request({action:'generate',clientId:'client',tool:'agent_gaia',topic:'Planejamento',agentRevision:save.body.revision,agentProfile:{mission:'injetado pelo navegador'}});
 assert.equal(res.status,200);assert.equal(calls,1);assert.match(payload.input,/Priorizar conversão/);assert.doesNotMatch(payload.input,/injetado pelo navegador/);
 assert.equal(f.tables.ai_usage_ledger[0].p_activity,'agent_gaia');
});

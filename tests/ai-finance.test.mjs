import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/api-fixture.mjs';
import {reservationParameters,billableUsage,asMicros,validatedLimits} from '../lib/ai-finance.mjs';
test('budget rejection and unavailable ledger stop calls before provider',async()=>{
 for(const opts of [{budgetBlocked:true},{budgetDbError:true}]){
 let calls=0;const f=await fixture({routeName:'ai-creation',aiKey:'private',aiFetch:async()=>{calls++;throw Error('unexpected')},...opts});
 const r=await f.request({action:'generate',clientId:'client',tool:'post',topic:'Tema'});
 assert.ok([402,500].includes(r.status));assert.equal(calls,0);
 }
});
test('provider usage is recorded even if response text could not be generated',async()=>{
 const f=await fixture({routeName:'ai-creation',aiKey:'private',aiFetch:async()=>Response.json({status:'incomplete',output:[],usage:{input_tokens:120,output_tokens:4000}})});
 const r=await f.request({action:'generate',clientId:'client',tool:'post',topic:'Tema'});
 assert.equal(r.status,502);assert.equal(f.tables.ai_usage_ledger[0].p_input,120);assert.equal(f.tables.ai_usage_ledger[0].p_output,4000);
});
test('network failure or missing usage retains reservation as uncertain',async()=>{
 const f=await fixture({routeName:'ai-creation',aiKey:'private',aiFetch:async()=>{throw Error('network')}});
 await f.request({action:'generate',clientId:'client',tool:'post',topic:'Tema'});
 assert.equal(f.tables.ai_usage_ledger[0].p_input,null);
});
test('financial details and changes require agency administration',async()=>{
 for(const opts of [{memberRole:'team_member'},{client:true},{member:false}]){
 const f=await fixture({routeName:'ai-creation',...opts});
 assert.equal((await f.request({action:'finance',organizationId:'org'})).status,403);
 assert.equal((await f.request({action:'finance_save',organizationId:'org',enabled:true,limitBRL:1000})).status,403);
 }
});
test('unpriced models fail closed; rates and currency conversions are bounded',()=>{
 assert.throws(()=>reservationParameters('openai','unknown','hello'),/tarifa/);
 const r=reservationParameters('openai','gpt-6-luna','Olá');
 assert.ok(r.p_input_bound>=Buffer.byteLength('Olá')&&r.p_output_bound===4000);
 assert.deepEqual(billableUsage({usage:{input_tokens:5,output_tokens:10,cache_read_input_tokens:20}},'anthropic'),[25,10]);
 assert.deepEqual(billableUsage({},'openai'),[null,null]);
 assert.equal(asMicros(50),50000000); assert.throws(()=>asMicros(-1));
 assert.throws(()=>validatedLimits({foreign:5},['own']));
 assert.deepEqual(validatedLimits({own:0},['own']),{own:0});
});

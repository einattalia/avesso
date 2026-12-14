import test from 'node:test';
import assert from 'node:assert/strict';
import {agentTeam,creationPrompt,runAgentTeam} from '../lib/ai-creation.mjs';

test('agent collaboration uses four ordered stages, original mission and previous delivery',async()=>{
 const calls=[],events=[];
 const result=await runAgentTeam({briefing:{topic:'Planejar janeiro',month:'2027-01'},generate:async fields=>{calls.push(fields);return {text:'Entrega '+fields.tool}},onStage:(agent,status)=>events.push([agent.id,status])});
 assert.deepEqual(calls.map(c=>c.tool),agentTeam.map(a=>a.id));
 assert.ok(calls.every(c=>c.topic==='Planejar janeiro'&&c.month==='2027-01'));
 assert.deepEqual(calls.map(c=>c.previous),['','Entrega agent_atlas','Entrega agent_gaia','Entrega agent_luna']);
 assert.equal(events.length,8);assert.equal(result.text,'Entrega agent_steve');
});
test('pipeline stops immediately when an agent fails, and never claims success',async()=>{
 const calls=[],events=[];
 await assert.rejects(runAgentTeam({briefing:{topic:'Missão'},generate:async f=>{calls.push(f.tool);if(f.tool==='agent_gaia')throw Error('sem saldo');return {text:'ok'}},onStage:(agent,status)=>events.push([agent.id,status])}),/sem saldo/);
 assert.deepEqual(calls,['agent_atlas','agent_gaia']);assert.deepEqual(events.at(-1),['agent_gaia','error']);
});
test('stale client selection stops subsequent stages',async()=>{
 let current=true,calls=0;
 assert.equal(await runAgentTeam({briefing:{topic:'Missão'},isCurrent:()=>current,generate:async()=>{calls++;current=false;return {text:'resultado'}}}),null);
 assert.equal(calls,1);
});
test('Atlas does not claim external research, previous deliverable remains context',()=>{
 const prompt=creationPrompt({tool:'agent_atlas',clientName:'Marca',topic:'Missão',previous:'Texto anterior'});
 assert.match(prompt,/Não afirme ter pesquisado a internet/);assert.match(prompt,/entregaAnterior.*Texto anterior/);
 assert.doesNotMatch(creationPrompt({tool:'post',clientName:'Marca',previous:'Texto anterior'}),/Texto anterior/);
});
test('rejects empty or oversized missions before calls and invalid output',async()=>{
 let calls=0;const generate=async()=>{calls++;return {text:''}};
 await assert.rejects(runAgentTeam({briefing:{topic:''},generate}),/missão/);
 await assert.rejects(runAgentTeam({briefing:{topic:'x'.repeat(6001)},generate}),/6.000/);
 assert.equal(calls,0);
 await assert.rejects(runAgentTeam({briefing:{topic:'Missão'},generate}),/entrega válida/);assert.equal(calls,1);
});

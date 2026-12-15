import test from 'node:test';
import assert from 'node:assert/strict';
import {groupPlanningItems,movePlanningItem} from '../lib/monthly-plan-order.mjs';
import {buildMonthlyPlanPdf,buildMonthlyDeliveryPdf} from '../lib/monthly-plan-pdf.mjs';
const items=[{id:'a',title:'STORY FIRST',format:'Storie',status:'approved'},{id:'b',title:'POST FIRST',format:'Estático',status:'approved'},{id:'c',title:'VIDEO FIRST',format:'Vídeo'},{id:'d',title:'POST SECOND',format:'Carrossel',review_note:'ok'},{id:'e',title:'UNCLASSIFIED',format:null}];
test('groups by format and preserves order and item identity',()=>{
 const groups=groupPlanningItems(items);
 assert.deepEqual(groups.map(g=>g.key),['posts','stories','videos','other']);
 assert.deepEqual(groups[0].items.map(i=>i.id),['b','d']);
 assert.equal(groups[0].items[0],items[1]);
});
test('reorders only within groups without modifying status or original items',()=>{
 const reordered=movePlanningItem(items,'d','b');
 assert.deepEqual(reordered.map(i=>i.id),['d','b','a','c','e']);
 assert.equal(reordered[0].review_note,'ok');
 assert.equal(reordered[1].status,'approved');
 assert.equal(movePlanningItem(items,'d','a'),null);
 assert.equal(movePlanningItem(items,'a','a'),null);
 assert.deepEqual(items.map(i=>i.id),['a','b','c','d','e']);
});
const hex=s=>'<'+Buffer.from(s,'latin1').toString('hex')+'>';
test('PDF groups and numbers content in requested order',()=>{
 const pdf=buildMonthlyPlanPdf({clientName:'Teste',month:'2026-12',items:movePlanningItem(items,'d','b')});
 const expected=['POSTS (FEED)','POST SECOND','POST FIRST','STORIES','STORY FIRST','VÍDEOS','VIDEO FIRST','SEM FORMATO / OUTROS','UNCLASSIFIED'].map(x=>pdf.indexOf(hex(x)));
 assert.ok(expected.every(x=>x>=0));assert.deepEqual(expected,[...expected].sort((a,b)=>a-b));
 assert.ok(pdf.startsWith('%PDF-1.4'));assert.ok(pdf.endsWith('%%EOF'));
});
test('long descriptions paginate and keep category visible without runaway pages',()=>{
 const pdf=buildMonthlyPlanPdf({clientName:'Teste',month:'2026-12',items:[{...items[0],description:'Descrição detalhada '.repeat(900)}]});
 assert.ok(pdf.includes(hex('STORIES · CONTINUAÇÃO')));
 assert.ok(Number(pdf.match(/\/Count (\d+)/)[1])>1);
});
test('delivery report retains extras and manual work in dedicated sections',()=>{
 const pdf=buildMonthlyDeliveryPdf({clientName:'Teste',report:{period:'2026-12-01',snapshot:{rows:[{kind:'extra',title:'ADICIONAL',format:'Vídeo'},{kind:'manual',title:'MANUAL',format:'Estático'},{kind:'planned',title:'PLANEJADO',format:'Estático'}]}}});
 assert.ok(pdf.indexOf(hex('POSTS (FEED)'))<pdf.indexOf(hex('PRODUÇÃO MANUAL')));
 assert.ok(pdf.indexOf(hex('PRODUÇÃO MANUAL'))<pdf.indexOf(hex('EXTRAS')));
});

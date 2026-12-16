import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {blankScript,normalizeScript,copyTemplate,progress,captureStatus,canFinish,reorder,isVideo,newScene,newCheck,shotGroups} from '../lib/capture-scripts.mjs';
const draft=()=>{const d=blankScript(randomUUID);d.client_id=randomUUID();d.title='Gravação';d.scenes[0].title='Fachada';return d};
test('progresso considera roteiro e checklist, regravação não conclui',()=>{const d=draft();assert.equal(progress(d).percent,0);assert.equal(captureStatus(d),'planned');d.scenes[0].status='done';assert.equal(captureStatus(d),'recording');d.checklist[0].status='retake';assert.equal(captureStatus(d),'retake');assert.equal(canFinish(d),false);for(const x of [...d.scenes,...d.checklist])x.status='done';assert.equal(progress(d).percent,100);assert.equal(canFinish(d),true);d.completed_at='2026-12-16';assert.equal(captureStatus(d),'ready')});
test('modelos não carregam vínculos, nem status de itens',()=>{const d=draft();d.scenes[0].status='done';d.is_template=true;d.demand_id=randomUUID();d.project_id=randomUUID();const t=normalizeScript(d);assert.equal(t.client_id,null);assert.equal(t.demand_id,null);assert.equal(t.project_id,null);assert.equal(t.scenes[0].status,'pending');const copy=copyTemplate(t,randomUUID);assert.notEqual(copy.scenes[0].id,t.scenes[0].id);assert.equal(copy.scenes[0].status,'pending')});
test('validação recusa título vazio, data inválida, status e IDs duplicados',()=>{const d=draft();assert.doesNotThrow(()=>normalizeScript(d));assert.throws(()=>normalizeScript({...d,title:''}));assert.throws(()=>normalizeScript({...d,shoot_date:'2026-02-30'}));assert.throws(()=>normalizeScript({...d,scenes:[d.scenes[0],d.scenes[0]]}));assert.throws(()=>normalizeScript({...d,scenes:[{...d.scenes[0],status:'bad'}]}));assert.throws(()=>normalizeScript({...d,client_id:'foreign'}))});
test('reordenar preserva IDs e itens',()=>{const a=[newScene(randomUUID()),newScene(randomUUID())];assert.deepEqual(reorder(a,0,1),[a[1],a[0]]);assert.equal(reorder(a,0,4),a)});
test('identifica vídeos e stories sem confundir estático',()=>{assert.equal(isVideo('Vídeo / Reel'),true);assert.equal(isVideo('Storie'),true);assert.equal(isVideo('Carrossel'),false);assert.equal(isVideo('Estático'),false)});

test('A-roll é categoria padrão, editável e contabilizada no progresso',()=>{
 const d=draft(),a=d.checklist.find(x=>x.group==='A-roll');
 assert.ok(a);assert.ok(shotGroups.indexOf('A-roll')<shotGroups.indexOf('B-roll'));
 a.title='Entrevista principal';a.status='done';
 d.checklist.push(newCheck(randomUUID(),'A-roll','Depoimento'));
 const normalized=normalizeScript(d);
 assert.equal(normalized.checklist.find(x=>x.id===a.id).status,'done');
 assert.equal(normalized.checklist.filter(x=>x.group==='A-roll').length,2);
 assert.equal(progress(normalized).done,1);
 const copy=copyTemplate(normalized,randomUUID);
 assert.equal(copy.checklist.filter(x=>x.group==='A-roll').length,2);
 assert.ok(copy.checklist.every(x=>x.status==='pending'));
 const old={...d,checklist:d.checklist.filter(x=>x.group!=='A-roll')};
 assert.doesNotThrow(()=>normalizeScript(old));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCapturePdf} from '../lib/capture-pdf.mjs';
const decode=pdf=>[...pdf.matchAll(/<([a-f0-9]+)> Tj/g)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join('\n');
const opts={clientName:'Estúdio São Carlos',generatedAt:new Date('2026-12-16T12:00:00Z')};
function script(){
 return {title:'Vídeo institucional',format:'Institucional',shoot_date:'2026-12-18',shoot_time:'09:00',location:'São Carlos',responsible:'Equipe audiovisual',objective:'Apresentação da empresa',creative_direction:'Visual acolhedor',notes:'SEGREDO-GERAL',references_text:'LINK-INTERNO',scenes:[{title:'Fachada',description:'Plano de abertura',framing:'Plano aberto',movement:'Travelling',dialogue:'Bem-vindos!',takes:2,status:'done',notes:'SEGREDO-CENA',reference:'LINK-CENA'},{title:'Entrevista',status:'retake',takes:1}],checklist:[{group:'B-roll',title:'Equipe trabalhando',status:'pending',notes:'SEGREDO-CHECKLIST'}]};
}
test('exportação inclui roteiro, cliente, logística, estados e progresso; omite notas e links internos',()=>{
 const pdf=buildCapturePdf({...opts,script:script()}),t=decode(pdf);
 for(const value of ['Estúdio São Carlos','Vídeo institucional','18/12/2026','09:00','Fachada','Entrevista','GRAVADO / CONCLUÍDO','REGRAVAÇÃO','PENDENTE','33%','1/3 concluídos','1 pendentes','1 para regravar','Equipe trabalhando','Bem-vindos!','Objetivo','Direção criativa'])assert.ok(t.includes(value),value);
 for(const value of ['SEGREDO-GERAL','SEGREDO-CENA','SEGREDO-CHECKLIST','LINK-INTERNO','LINK-CENA'])assert.ok(!t.includes(value),value);
 assert.ok(pdf.startsWith('%PDF-1.4'));
 assert.ok(/^[\x00-\x7f]*$/.test(pdf),'ASCII streams keep byte offsets valid');
 const xref=Number(pdf.match(/startxref\n(\d+)\n/)[1]);assert.equal(pdf.slice(xref,xref+4),'xref');
});
test('roteiro extenso é paginado sem perder texto ou ordem',()=>{
 const row=script();row.scenes[0].description='Uma descrição detalhada. '.repeat(220)+' FINAL DA DESCRIÇÃO';
 row.scenes[0].dialogue='Narração detalhada. '.repeat(220)+' FINAL DA NARRAÇÃO';
 const pdf=buildCapturePdf({...opts,script:row}),t=decode(pdf);
 assert.ok(Number(pdf.match(/\/Count (\d+)/)[1])>=3);
 assert.ok(t.replace(/\s+/g,' ').includes('FINAL DA DESCRIÇÃO'));
 const flat=t.replace(/\s+/g,' ');assert.ok(flat.includes('FINAL DA NARRAÇÃO'));
 assert.ok(flat.indexOf('FINAL DA NARRAÇÃO')<flat.lastIndexOf('Entrevista'));
});
test('modelos não podem ser exportados como roteiro do cliente',()=>assert.throws(()=>buildCapturePdf({...opts,script:{is_template:true}})));

test('exportação inclui A-roll antes de B-roll com seu próprio estado',()=>{
 const row=script();
 row.checklist.push({group:'A-roll',title:'Depoimento principal',status:'done'});
 const t=decode(buildCapturePdf({...opts,script:row}));
 assert.ok(t.includes('A-roll'));
 assert.ok(t.indexOf('A-roll')<t.indexOf('B-roll'));
 assert.ok(t.includes('Depoimento principal\nGRAVADO / CONCLUÍDO'));
});

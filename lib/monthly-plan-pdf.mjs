import {groupPlanningItems} from './monthly-plan-order.mjs';
const winAnsi = new Map([
  ['€',0x80],['‚',0x82],['ƒ',0x83],['„',0x84],['…',0x85],['†',0x86],['‡',0x87],['ˆ',0x88],['‰',0x89],['Š',0x8a],['‹',0x8b],['Œ',0x8c],['Ž',0x8e],['‘',0x91],['’',0x92],['“',0x93],['”',0x94],['•',0x95],['–',0x96],['—',0x97],['™',0x99],['š',0x9a],['›',0x9b],['œ',0x9c],['ž',0x9e],['Ÿ',0x9f]
]);
function pdfHex(value){
  return '<'+Array.from(String(value||'')).map(char=>{
    const code=winAnsi.has(char)?winAnsi.get(char):char.codePointAt(0);
    const byte=code>=32&&code<=255?code:63;
    return byte.toString(16).padStart(2,'0');
  }).join('')+'>';
}
function wrapParagraph(value,max=86){
  const words=String(value||'').split(/\s+/).filter(Boolean),lines=[];let line='';
  for(const word of words){
    if(!line){line=word;continue;}
    if((line+' '+word).length>max){lines.push(line);line=word}else line+=' '+word;
  }
  if(line)lines.push(line);
  return lines;
}
function safeFilename(value){return String(value||'cliente').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'cliente'}
function formatMonth(month){
  const [year,number]=String(month||'').split('-');
  const date=new Date(Number(year),Number(number)-1,1,12);
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(date).toLocaleUpperCase('pt-BR'):String(month||'').toLocaleUpperCase('pt-BR');
}
function statusLabel(status){return ({draft:'Rascunho',pending:'Aguardando opinião do cliente',approved:'Ideia aprovada',changes_requested:'Sugestão de ajuste'})[status]||'Planejado'}
function pdfText(x,y,size,value,bold=false,color='0.10 0.10 0.10'){
 return `BT /${bold?'F2':'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x} ${y} Tm ${pdfHex(value)} Tj ET\n`;
}
function newPage(client,month,total,pageNumber,options={}){
 let s='q 0.06 0.06 0.06 rg 0 738 595 104 re f Q\nq 1 0.91 0 rg 0 738 9 104 re f Q\n';
 s+=pdfText(44,802,21,'AVESSO',true,'1 1 1');
 s+=pdfText(44,779,10,options.delivery?'RELATÓRIO DE PLANEJAMENTO E ENTREGAS':'PLANEJAMENTO MENSAL',false,'0.88 0.88 0.88');
 s+=pdfText(44,756,12,`${client} · ${month}`,true,'1 1 1');
 s+=pdfText(44,710,10,options.summary||`Total: ${total} ${total===1?'ideia proposta':'ideias propostas'}`,true,'0.32 0.32 0.32');
 if(options.period)s+=pdfText(44,724,9,options.period,false,'0.32 0.32 0.32');
 s+=`0.85 0.84 0.80 RG 44 695 m 551 695 l S\n`;
 return s;
}
export function buildMonthlyPlanPdf({clientName,month,items=[],periodStart,periodEnd,delivery=false,summary}){
  const groups=groupPlanningItems(items),total=items.length,pages=[],counts=groups.map(group=>({posts:'Posts',stories:'Stories',videos:'Vídeos',other:'Outros',manual:'Manuais',extra:'Extras'}[group.key]+': '+group.items.length)).join(' | '),options={delivery,summary:summary||('Total: '+total+(counts?' | '+counts:'')),period:periodStart&&periodEnd?'Período: '+formatDate(periodStart)+' a '+formatDate(periodEnd):''};
  let stream=newPage(clientName||'Cliente',formatMonth(month),total,1,options),y=674;
  const finish=()=>{stream+=`0.82 0.81 0.77 RG 44 34 m 551 34 l S\n`;stream+=pdfText(44,18,8,delivery?'AVESSO · FECHAMENTO DO MÊS':'AVESSO · PLANEJAMENTO DO CLIENTE',false,'0.48 0.47 0.44');pages.push(stream)};
  const start=()=>{stream=newPage(clientName||'Cliente',formatMonth(month),total,pages.length+1,options);y=674};
  const groupHeader=(group,continued=false)=>{
    stream+=`q 0.12 0.12 0.12 rg 44 ${y-26} 507 26 re f Q\n`;
    stream+=pdfText(56,y-17,11,group.label.toLocaleUpperCase('pt-BR')+(continued?' · CONTINUAÇÃO':''),true,'1 1 1');
    stream+=pdfText(460,y-17,9,group.items.length+' '+(group.items.length===1?'conteúdo':'conteúdos'),false,'1 1 1');
    y-=36;
  };
  for(const group of groups){
   if(y<240){finish();start()}
   groupHeader(group);
   for(let index=0;index<group.items.length;index++){
    const item=group.items[index],fullDescription=[item.description,item.agency_suggestion?(`Sugestões da Avesso para o cliente:\n${item.agency_suggestion}`):''].filter(Boolean).join('\n\n'),bodyLines=String(fullDescription||'').split(/\r?\n/).flatMap(line=>wrapParagraph(line,86));
    if(!bodyLines.length)bodyLines.push('Sem descrição.');
    const details=[item.format||'Conteúdo',item.designerName?`Designer: ${item.designerName}`:'',item.videomakerName?`Videomaker: ${item.videomakerName}`:''].filter(Boolean);
    let offset=0,first=true;
    while(offset<bodyLines.length){
      const heading=first?item.title||'Sem título':`${item.title||'Sem título'} (continuação)`;
      const titleLines=wrapParagraph(heading,72),detailLines=first?details:[];
      const bodyStartOffset=56+15*(titleLines.length-1)+12*detailLines.length;
      const baseHeight=bodyStartOffset+14;
      const maxCount=Math.floor((y-58-baseHeight)/13)+1;
      if(maxCount<1){finish();start();groupHeader(group,true);continue}
      const count=Math.min(bodyLines.length-offset,maxCount,40);
      const chunk=bodyLines.slice(offset,offset+count);
      const cardHeight=baseHeight+13*(count-1);
      const top=y,bottom=y-cardHeight;
      stream+=`q 0.985 0.981 0.965 rg 44 ${bottom} 507 ${cardHeight} re f Q\n`;
      stream+=`q 0.87 0.82 0.35 RG 44 ${bottom} m 44 ${top} l S Q\n`;
      stream+=pdfText(58,top-18,11,`${item.kind==='extra'?'EXTRA':item.kind==='manual'?'PRODUÇÃO MANUAL':delivery?'PLANEJADO':'IDEIA'} ${String(index+1).padStart(2,'0')}`,true,'0.46 0.40 0.14');
      let titleY=top-35;
      for(const line of titleLines){stream+=pdfText(58,titleY,12,line,true);titleY-=15}
      let lineY=top-56-15*(titleLines.length-1);
      for(const detail of detailLines){stream+=pdfText(58,lineY,9,detail,false,'0.42 0.42 0.40');lineY-=12}
      for(const line of chunk){stream+=pdfText(58,lineY,9,line,false,'0.25 0.25 0.24');lineY-=13}
      stream+=pdfText(380,top-18,8,item.reportStatus||statusLabel(item.status),false,'0.42 0.42 0.40');
      y=bottom-14;offset+=count;first=false;
    }
   }
  }
  if(!items.length)stream+=pdfText(58,660,12,'Nenhuma ideia foi adicionada a este planejamento.');
  finish();
  const objects=[];
  objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
  const kids=[];
  let next=5;
  for(let i=0;i<pages.length;i++){kids.push(`${next} 0 R`);next+=2}
  objects[2]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  objects[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  for(let i=0;i<pages.length;i++){
    const pageId=5+i*2,contentId=pageId+1,content=pages[i];
    objects[pageId]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId]=`<< /Length ${content.length} >>\nstream\n${content}endstream`;
  }
  let output='%PDF-1.4\n',offsets=[0];
  for(let id=1;id<objects.length;id++){offsets[id]=output.length;output+=`${id} 0 obj\n${objects[id]}\nendobj\n`}
  const xref=output.length;output+=`xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for(let id=1;id<objects.length;id++)output+=String(offsets[id]).padStart(10,'0')+' 00000 n \n';
  output+=`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return output;
}
function formatDate(value){return String(value||'').slice(0,10).split('-').reverse().join('/')}
export function downloadMonthlyPlanPdf(plan){
  const contents=buildMonthlyPlanPdf(plan),url=URL.createObjectURL(new Blob([contents],{type:'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=`planejamento-${safeFilename(plan.clientName)}-${plan.month}.pdf`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

const productionStatus=status=>({briefing:'Briefing',awaiting_material:'Aguardando material',in_production:'Em produção',internal_review:'Revisão interna',with_client:'Aguardando aprovação',adjustments:'Ajustes solicitados',approved:'Arte aprovada',awaiting_scheduling:'Aguardando agendamento',scheduled:'Agendado',posted:'Postado',delivered:'Entregue'})[status]||'Sem card vinculado';
export function buildMonthlyDeliveryPdf({clientName,report}){
 const snapshot=report.snapshot||{},items=(snapshot.rows||[]).map(row=>{
   const card=row.production;
   const lines=[row.kind==='planned'?'Planejamento: '+statusLabel(row.planStatus):row.kind==='manual'?'Arte manual preservada no projeto, sem vínculo com uma ideia.':'Incluído além do planejamento.',card?'Produção: '+productionStatus(card.productionStatus):'Produção: sem card vinculado.'];
   if(card?.productionTitle&&card.productionTitle!==row.title)lines.push('Título na produção: '+card.productionTitle);
   if(card?.publishDate)lines.push('Publicação: '+formatDate(card.publishDate));
   if(card?.deliveredAt&&['posted','delivered'].includes(card.productionStatus))lines.push('Entrega: '+formatDate(card.deliveredAt));
   return {title:row.title,kind:row.kind,format:card?.productionType||row.format,description:lines.join('\n'),reportStatus:card?productionStatus(card.productionStatus):'Sem vínculo'};
 });
 const summary='Planejados: '+(snapshot.planned||0)+' | Extras: '+(snapshot.extras||0)+' | Manuais: '+(snapshot.manual||0)+' | Entregues: '+(snapshot.delivered||0)+' | Pendências: '+(snapshot.pending||0);
 return buildMonthlyPlanPdf({clientName,month:String(report.period).slice(0,7),periodStart:snapshot.periodStart,periodEnd:snapshot.periodEnd,delivery:true,summary,items});
}
export function downloadMonthlyDeliveryPdf({clientName,report}){
 const contents=buildMonthlyDeliveryPdf({clientName,report}),url=URL.createObjectURL(new Blob([contents],{type:'application/pdf'}));
 const a=document.createElement('a');a.href=url;a.download=`relatorio-entregas-${safeFilename(clientName)}-${String(report.period).slice(0,7)}.pdf`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

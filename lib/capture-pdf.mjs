import {progress,captureStatus,scriptStatuses,shotGroups} from './capture-scripts.mjs';

// A4, Helvetica / WinAnsi: no new dependencies or requests to external PDF services.
const W=595,H=842,L=44,R=551,BOTTOM=57;
const ink='0.10 0.10 0.10',muted='0.33 0.33 0.32',line='0.87 0.86 0.82',yellow='1 0.91 0';
const winAnsi=new Map([['€',128],['‚',130],['ƒ',131],['„',132],['…',133],['†',134],['‡',135],['ˆ',136],['‰',137],['Š',138],['‹',139],['Œ',140],['Ž',142],['‘',145],['’',146],['“',147],['”',148],['•',149],['–',150],['—',151],['™',153],['š',154],['›',155],['œ',156],['ž',158],['Ÿ',159]]);
const hex=s=>'<'+Array.from(String(s??'')).map(c=>{
  const n=winAnsi.get(c)??c.codePointAt(0);
  return (n>=32&&n<=255?n:63).toString(16).padStart(2,'0');
}).join('')+'>';
const text=(x,y,size,value,bold=false,color=ink)=>'BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+y+' Tm '+hex(value)+' Tj ET\n';
const rect=(x,y,w,h,color)=>'q '+color+' rg '+x+' '+y+' '+w+' '+h+' re f Q\n';
const rule=y=>line+' RG '+L+' '+y+' m '+R+' '+y+' l S\n';
const clean=v=>String(v??'').replace(/\r\n?/g,'\n').trim();

// Conservative font width estimates; accented Latin characters use their base widths.
// Long words and unbroken URLs are split, so no user field can overflow the page.
function width(s,size,bold=false){
  let units=0;
  for(const c of String(s)){
    const b=c.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    let f=0.62;
    if(b===' ')f=.29;
    else if("ilI.,:;!'|".includes(b))f=.33;
    else if('fjrt()[]'.includes(b))f=.42;
    else if('mwMW@%&'.includes(b))f=.94;
    else if(/[A-Z]/.test(b))f=.78;
    else if(/[0-9]/.test(b))f=.59;
    units+=f;
  }
  return units*size*(bold?1.08:1.04);
}
function wrap(value,max,size,bold=false){
  const lines=[];
  for(const paragraph of clean(value).split('\n')){
    if(!paragraph.trim()){lines.push('');continue}
    let row='';
    for(const word of paragraph.trim().split(/\s+/)){
      if(width(row+(row?' ':'')+word,size,bold)<=max){row+=(row?' ':'')+word;continue}
      if(row){lines.push(row);row=''}
      for(const char of word){
        if(row&&width(row+char,size,bold)>max){lines.push(row);row=''}
        row+=char;
      }
    }
    if(row)lines.push(row);
  }
  return lines.length?lines:[''];
}
const itemLabels={done:'Gravado / concluído',pending:'Pendente',retake:'Regravação'};
const itemColors={done:'0.10 0.38 0.21',pending:'0.38 0.34 0.15',retake:'0.67 0.22 0.15'};
function dateLabel(v){
  const value=String(v||'').slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('/'):'A definir';
}
function outputPdf(pages){
  const objects=[];
  objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
  objects[2]='<< /Type /Pages /Kids ['+pages.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] /Count '+pages.length+' >>';
  objects[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((content,i)=>{
    const page=5+i*2,stream=page+1;
    objects[page]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+stream+' 0 R >>';
    objects[stream]='<< /Length '+content.length+' >>\nstream\n'+content+'endstream';
  });
  let pdf='%PDF-1.4\n',offsets=[0];
  for(let n=1;n<objects.length;n++){offsets[n]=pdf.length;pdf+=n+' 0 obj\n'+objects[n]+'\nendobj\n'}
  const xref=pdf.length;
  pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
  for(let n=1;n<objects.length;n++)pdf+=String(offsets[n]).padStart(10,'0')+' 00000 n \n';
  return pdf+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}

/** Client-facing snapshot. Explicit field whitelist; internal notes, links and IDs are never exported. */
export function buildCapturePdf({script,clientName,generatedAt=new Date()}){
  if(!script||script.is_template)throw new Error('Salve um roteiro de cliente antes de gerar o PDF.');
  const pages=[],p=progress(script),state=scriptStatuses[captureStatus(script)]||'Planejado';
  const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(generatedAt);
  let stream='',y=0;
  function start(){
    stream=rect(0,760,W,82,ink)+rect(0,760,9,82,yellow);
    stream+=text(L,802,22,'AVESSO.',true,'1 1 1');
    stream+=text(L,780,11,'ROTEIRO E CAPTAÇÃO',true,'0.90 0.90 0.87');
    y=728;
  }
  function finish(){pages.push(stream)}
  function ensure(height){if(y-height<BOTTOM){finish();start()}}
  function section(title,reserve=150){
    ensure(reserve);
    stream+=rect(L,y-24,R-L,24,ink)+text(L+10,y-16,10,title,true,'1 1 1');
    y-=36;
  }
  function linesFor(label,value){
    if(!clean(value))return [];
    return wrap(label+': '+clean(value),R-L-22,11).map(s=>({value:s,size:11,leading:15,color:muted}));
  }
  function paragraph(label,value){
    if(!clean(value))return;
    const body=wrap(value,R-L,11);
    let i=0;
    while(i<body.length){
      ensure(44);
      stream+=text(L,y,10,label+(i?' (continuação)':''),true);
      y-=18;
      while(i<body.length&&y-15>=BOTTOM){stream+=text(L,y,11,body[i++],false,muted);y-=15}
      y-=10;
      if(i<body.length){finish();start()}
    }
  }
  // Scene/checklist block, repeated heading on page continuations.
  function block(title,status,body=[]){
    const label=itemLabels[status]||itemLabels.pending, color=itemColors[status]||itemColors.pending;
    let index=0,first=true;
    do{
      const heads=wrap(title+(first?'':' (continuação)'),R-L-22,12,true);
      const headingHeight=21+heads.length*16+18;
      ensure(headingHeight+(body.length>index?18:0));
      stream+=rect(L,y-3,4,3,yellow);
      for(const heading of heads){stream+=text(L+10,y,12,heading,true);y-=16}
      stream+=text(L+10,y,9,label.toUpperCase(),true,color);y-=20;
      while(index<body.length&&y-body[index].leading>=BOTTOM+7){
        const row=body[index++];stream+=text(L+10,y,row.size,row.value,false,row.color);y-=row.leading;
      }
      y-=6;stream+=rule(y);y-=17;
      first=false;
      if(index<body.length){finish();start()}
    }while(index<body.length);
  }

  start();
  const title=wrap(script.title||'Roteiro',R-L,23,true);
  for(const row of title){ensure(32);stream+=text(L,y,23,row,true);y-=30}
  y-=4;
  for(const row of wrap('Cliente: '+(clientName||'Cliente'),R-L,12,true)){ensure(18);stream+=text(L,y,12,row,true);y-=17}
  for(const row of wrap([script.format,dateLabel(script.shoot_date),script.shoot_time?.slice(0,5)].filter(Boolean).join(' | '),R-L,11)){ensure(18);stream+=text(L,y,11,row,false,muted);y-=16}
  y-=9;
  paragraph('Local da gravação',script.location);
  paragraph('Responsáveis',script.responsible);
  ensure(92);
  stream+=rect(L,y-72,R-L,85,'0.965 0.958 0.935');
  stream+=text(L+12,y-3,11,'ANDAMENTO DA CAPTAÇÃO',true);
  stream+=text(L+411,y-3,15,p.percent+'%',true);
  stream+=rect(L+12,y-19,R-L-24,7,'0.86 0.85 0.81');
  if(p.percent)stream+=rect(L+12,y-19,(R-L-24)*p.percent/100,7,'0.16 0.47 0.29');
  stream+=text(L+12,y-34,10,state,true,muted);
  stream+=text(L+12,y-50,10,p.done+'/'+p.total+' concluídos  |  '+p.pending+' pendentes  |  '+p.retake+' para regravar',false,muted);
  y-=88;
  if(clean(script.objective)||clean(script.creative_direction)){
    section('DIREÇÃO DO VÍDEO');
    paragraph('Objetivo',script.objective);
    paragraph('Direção criativa',script.creative_direction);
  }
  section('ROTEIRO POR CENAS');
  if(!(script.scenes||[]).length)paragraph('Cenas','Nenhuma cena cadastrada.');
  for(const [i,s] of (script.scenes||[]).entries()){
    const title='Cena '+String(i+1).padStart(2,'0')+' - '+(s.title||'Sem título');
    const body=[...linesFor('Descrição',s.description),...linesFor('Enquadramento',s.framing),...linesFor('Movimento de câmera',s.movement),...linesFor('Takes planejados',s.takes),...linesFor('Fala / narração',s.dialogue)];
    block(title,s.status,body);
  }
  section('CHECKLIST DE CAPTAÇÃO',190);
  const checklist=script.checklist||[];
  if(!checklist.length)paragraph('Checklist','Nenhum item cadastrado.');
  for(const group of [...new Set([...shotGroups,...checklist.map(s=>s.group)])]){
    const rows=checklist.filter(s=>s.group===group);
    if(!rows.length)continue;
    ensure(100);
    stream+=text(L,y,12,group||'Outros',true);y-=22;
    for(const s of rows)block(s.title||'Item',s.status);
  }
  finish();
  const total=pages.length;
  return outputPdf(pages.map((page,i)=>page+text(L,44,8,'Documento gerado em '+date+' (horário de Brasília).',false,muted)+rule(36)+text(L,20,8,'AVESSO | ACOMPANHAMENTO DO CLIENTE',false,muted)+text(R-76,20,8,'Página '+(i+1)+' de '+total,false,muted)));
}
const filename=v=>String(v||'roteiro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||'roteiro';
export function downloadCapturePdf({script,clientName}){
  const content=buildCapturePdf({script,clientName}),url=URL.createObjectURL(new Blob([content],{type:'application/pdf'}));
  const a=document.createElement('a');
  a.href=url;
  a.download='roteiro-'+filename(clientName)+'-'+filename(script.title)+'.pdf';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

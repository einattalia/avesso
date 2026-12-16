'use client';
import {useEffect,useRef,useState} from 'react';
import {Clapperboard,Plus,ChevronLeft,CalendarDays,Check,RefreshCw,ArrowUp,ArrowDown,Trash2,Save,MapPin,Search,GripVertical,FileText,Copy,Video} from 'lucide-react';
import {blankScript,newScene,newCheck,copyTemplate,captureFormats,shotGroups,progress,captureStatus,scriptStatuses,canFinish,reorder} from '../../lib/capture-scripts.mjs';
import {downloadCapturePdf} from '../../lib/capture-pdf.mjs';
import './capture-scripts.css';

const makeId=()=>crypto.randomUUID();
const dateLabel=date=>date?new Date(date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'short',year:'numeric'}):'Sem data definida';
const emptyOptions={demands:[],plans:[],projects:[]};
const msgFor=e=>e.message||'Não foi possível salvar. Tente novamente.';
function validLink(s){try{const u=new URL(s);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
async function request(supabase,organizationId,body){
  const {data:{session}}=await supabase.auth.getSession();
  if(!session?.access_token)throw new Error('Sua sessão expirou. Entre novamente.');
  const r=await fetch('/api/capture-scripts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({organizationId,...body}),cache:'no-store'});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Falha ao carregar roteiros.');return data;
}
function Progress({script}){
  const p=progress(script),status=captureStatus(script);
  return <div className="captureProgress"><div className="captureProgressTop"><span className={'captureStatus '+status}>{scriptStatuses[status]}</span><strong>{p.percent}%</strong></div><div className="captureTrack" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da captação"><span style={{width:p.percent+'%'}}/></div><small>{p.done}/{p.total} concluídos · {p.pending} pendentes{p.retake?' · '+p.retake+' para regravar':''}</small></div>;
}
function Field({label,value,onChange,type='text',maxLength=300,required=false,placeholder='',disabled=false,textarea=false}){
  return <label className={textarea?'captureWide':''}>{label}{textarea?<textarea rows={3} maxLength={maxLength} value={value||''} onChange={e=>onChange(e.target.value)} placeholder={placeholder} disabled={disabled}/>:<input type={type} maxLength={maxLength} value={type==='time'?(value||'').slice(0,5):value||''} onChange={e=>onChange(e.target.value)} required={required} placeholder={placeholder} disabled={disabled}/>}</label>;
}
export default function CaptureScripts({supabase,ctx,client,demand,onBack}){
  const org=ctx?.organization?.id||client?.organization_id||demand?.organization_id,clientId=client?.id||demand?.client_id;
  const [data,setData]=useState({scripts:[],templates:[],clients:[]}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[view,setView]=useState('agenda'),[filter,setFilter]=useState(''),[search,setSearch]=useState(''),[customer,setCustomer]=useState(''),[month,setMonth]=useState(''),[selected,setSelected]=useState(null),[options,setOptions]=useState(emptyOptions),[optionsLoading,setOptionsLoading]=useState(false),[optionsError,setOptionsError]=useState(''),[draft,setDraft]=useState(null),[mode,setMode]=useState('capture'),[onlyPending,setOnlyPending]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const drag=useRef(null),busyRef=useRef(false);
  const api=b=>request(supabase,org,b);
  async function load(){
    setLoading(true);setError('');
    try{const result=await api({action:'list',clientId,demandId:demand?.id});setData(result);if(demand&&result.scripts.length===1){setSelected(result.scripts[0]);setMode('capture')}}
    catch(e){setError(msgFor(e))}
    finally{setLoading(false)}
  }
  useEffect(()=>{setSelected(null);setDraft(null);load()},[org,clientId,demand?.id]);
  const optionClient=draft?.client_id;
  useEffect(()=>{
    let alive=true;setOptions(emptyOptions);setOptionsError('');
    if(!optionClient){setOptionsLoading(false);return}
    setOptionsLoading(true);
    api({action:'options',clientId:optionClient}).then(r=>{if(alive)setOptions(r)}).catch(e=>{if(alive)setOptionsError(msgFor(e))}).finally(()=>{if(alive)setOptionsLoading(false)});
    return()=>{alive=false};
  },[org,optionClient]);
  function start(template=null,isTemplate=false){
    const d=data.demand||demand;
    const row={...blankScript(makeId),...(template?copyTemplate(template,makeId):{}),is_template:isTemplate,client_id:isTemplate?'':clientId||customer||'',title:isTemplate?'':d?.title||'',demand_id:isTemplate?'':d?.id||'',planning_item_id:isTemplate?'':d?.planning_item_id||'',project_id:isTemplate?'':d?.project_id||'',objective:template?template.objective:d?.briefing||'',responsible:d?.responsible_name||''};
    setSelected(null);setDraft(row);setMode('edit');setError('');setNotice('');
  }
  function open(script){setSelected(script);setDraft(null);setMode(script.is_template?'edit':'capture');if(script.is_template)setDraft(structuredClone(script));setOnlyPending(false);setError('');setNotice('')}
  function edit(){setDraft(structuredClone(selected));setMode('edit');setError('');setNotice('')}
  function up(k,v){setDraft(x=>({...x,[k]:v}))}
  function changeItem(group,id,key,value){setDraft(x=>({...x,[group]:x[group].map(i=>i.id===id?{...i,[key]:value}:i)}))}
  function move(group,from,to){setDraft(x=>({...x,[group]:reorder(x[group],from,to)}))}
  function closeDetail(){
    if(busyRef.current)return;
    if(draft&&!window.confirm('Descartar as alterações não salvas?'))return;
    setDraft(null);setSelected(null);setError('');setNotice('');if(demand&&onBack)onBack();
  }
  async function run(action,payload={},row=selected){
    if(busyRef.current)return null;
    busyRef.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await api({action,...(row?.id?{id:row.id,revision:row.revision}:{}),...payload});
      const updated=result.script;
      setData(x=>{const k=updated.is_template?'templates':'scripts';return {...x,[k]:updated.archived_at?x[k].filter(s=>s.id!==updated.id):x[k].some(s=>s.id===updated.id)?x[k].map(s=>s.id===updated.id?updated:s):[updated,...x[k]]}});
      if(action==='archive'){setDraft(null);setSelected(null);setNotice('Arquivado.');return updated}
      setSelected(updated);setDraft(null);setMode(updated.is_template?'edit':'capture');if(updated.is_template)setDraft(structuredClone(updated));
      setNotice(action==='finish'?'Captação finalizada. Pronto para edição.':action==='reopen'?'Captação reaberta.':'Salvo automaticamente.');
      return updated;
    }catch(e){setError(msgFor(e));return null}
    finally{busyRef.current=false;setBusy(false)}
  }
  async function save(e){e.preventDefault();if(draft)await run('save',{script:draft},draft)}
  async function saveAsTemplate(){
    if(busyRef.current)return;
    const title=window.prompt('Nome do modelo',selected.title+' — modelo');if(!title?.trim())return;
    const row={...copyTemplate(selected,makeId),title,is_template:true,client_id:null};
    busyRef.current=true;setBusy(true);setError('');
    try{const {script}=await api({action:'save',script:row});setData(x=>({...x,templates:[script,...x.templates]}));setNotice('Modelo salvo.')}
    catch(e){setError(msgFor(e))}finally{busyRef.current=false;setBusy(false)}
  }
  const customerName=id=>data.clients.find(c=>c.id===id)?.name||client?.name||'Cliente';
  const filtered=data.scripts.filter(s=>(!customer||s.client_id===customer)&&(!month||s.shoot_date?.startsWith(month))&&(!filter||captureStatus(s)===filter)&&(!search||[s.title,s.location,s.responsible,customerName(s.client_id)].join(' ').toLowerCase().includes(search.toLowerCase())));
  const ordered=[...filtered].sort((a,b)=>(a.shoot_date||'9999').localeCompare(b.shoot_date||'9999')||(a.shoot_time||'99').localeCompare(b.shoot_time||'99')||a.title.localeCompare(b.title));
  const groups=Object.entries(ordered.reduce((m,s)=>{const key=s.shoot_date||'sem-data';(m[key]||=[]).push(s);return m},{}));
  const visibleRow=(s,group)=>!onlyPending||s.status!=='done';
  const notices=<>{error&&<div className="loginError" role="alert">{error} <button type="button" className="secondary" disabled={busy} onClick={()=>{if(!draft||window.confirm('Recarregar e descartar as alterações locais?')){setSelected(null);setDraft(null);load()}}}>Recarregar</button></div>}{notice&&<p className="captureSaved" role="status"><Check size={15}/> {notice}</p>}</>;
  if(loading)return <p role="status">Carregando roteiros e captações…</p>;
  if(draft&&mode==='edit'){
    const template=draft.is_template,linked=Boolean(demand);
    return <section className="captureModule">
      <button className="back" onClick={closeDetail}><ChevronLeft size={16}/> Voltar</button>
      <div className="captureHeading"><div><small>{template?'MODELO REUTILIZÁVEL':'ROTEIRO DE CAPTAÇÃO'}</small><h2>{draft.id?'Editar roteiro':template?'Novo modelo':'Novo roteiro'}</h2></div></div>
      {notices}
      <form className="captureEditor" onSubmit={save}>
      <div className="capturePanel"><h3>Informações {template?'do modelo':'da gravação'}</h3><div className="captureFormGrid">
        {!template&&!clientId&&<label>Cliente *<select required value={draft.client_id||''} onChange={e=>setDraft(x=>({...x,client_id:e.target.value,demand_id:'',planning_item_id:'',project_id:''}))}><option value="">Selecione o cliente</option>{data.clients.filter(c=>c.status!=='archived'||c.id===draft.client_id).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>}
        <Field label="Título *" required value={draft.title} onChange={v=>up('title',v)} maxLength={200} placeholder="Ex.: Vídeo institucional"/>
        <label>Formato<select value={draft.format} onChange={e=>up('format',e.target.value)}>{!captureFormats.includes(draft.format)&&<option>{draft.format}</option>}{captureFormats.map(f=><option key={f}>{f}</option>)}</select></label>
        {!template&&<>
          {linked?<div className="captureLinkInfo"><Video size={16}/> Vinculado ao card: {demand.title}</div>:<>
          <label>Card de produção<select disabled={optionsLoading||!draft.client_id} value={draft.demand_id||''} onChange={e=>{const d=options.demands.find(x=>x.id===e.target.value);setDraft(x=>({...x,demand_id:e.target.value,planning_item_id:d?.planning_item_id||'',project_id:d?.project_id||'',title:x.title||d?.title||''}))}}><option value="">Sem vínculo</option>{draft.demand_id&&!options.demands.some(x=>x.id===draft.demand_id)&&<option value={draft.demand_id}>Card vinculado</option>}{options.demands.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
          <label>Item do planejamento<select disabled={optionsLoading||!draft.client_id||Boolean(draft.demand_id)} value={draft.planning_item_id||''} onChange={e=>{const p=options.plans.find(x=>x.id===e.target.value);setDraft(x=>({...x,planning_item_id:e.target.value,title:x.title||p?.title||''}))}}><option value="">Sem vínculo</option>{draft.planning_item_id&&!options.plans.some(x=>x.id===draft.planning_item_id)&&<option value={draft.planning_item_id}>Item vinculado</option>}{options.plans.map(p=><option key={p.id} value={p.id}>{p.title}{p.scheduled_date?' · '+p.scheduled_date:''}</option>)}</select></label>
          <label>Projeto<select disabled={optionsLoading||!draft.client_id||Boolean(draft.demand_id)} value={draft.project_id||''} onChange={e=>up('project_id',e.target.value)}><option value="">Sem projeto</option>{draft.project_id&&!options.projects.some(x=>x.id===draft.project_id)&&<option value={draft.project_id}>Projeto vinculado</option>}{options.projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
          </>}
          {optionsLoading&&<small>Carregando vínculos…</small>}{optionsError&&<small role="alert">{optionsError}</small>}
          <Field label="Data" type="date" value={draft.shoot_date} onChange={v=>up('shoot_date',v)}/><Field label="Horário" type="time" value={draft.shoot_time} onChange={v=>up('shoot_time',v)}/>
          <Field label="Local" value={draft.location} onChange={v=>up('location',v)}/><Field label="Responsáveis" value={draft.responsible} onChange={v=>up('responsible',v)}/>
        </>}
        <Field textarea label="Objetivo" value={draft.objective} onChange={v=>up('objective',v)} maxLength={4000}/>
        <Field textarea label="Direção criativa" value={draft.creative_direction} onChange={v=>up('creative_direction',v)} maxLength={5000}/>
        <Field textarea label="Referências (links e orientações)" value={draft.references_text} onChange={v=>up('references_text',v)} maxLength={5000}/>
        <Field textarea label="Observações gerais" value={draft.notes} onChange={v=>up('notes',v)} maxLength={4000}/>
      </div></div>
      <div className="capturePanel"><div className="captureSectionTop"><h3>Cenas do roteiro</h3><button type="button" className="secondary" disabled={draft.scenes.length>=100} onClick={()=>up('scenes',[...draft.scenes,newScene(makeId())])}><Plus size={16}/> Cena</button></div>
        {draft.scenes.map((s,i)=><article key={s.id} className="captureSceneEditor" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(drag.current!==null)move('scenes',drag.current,i);drag.current=null}}>
          <div className="captureSceneTop"><span draggable onDragStart={e=>{drag.current=i;e.dataTransfer.effectAllowed='move'}} onDragEnd={()=>{drag.current=null}} title="Arrastar cena"><GripVertical size={18}/></span><strong>Cena {String(i+1).padStart(2,'0')}</strong><span className="captureSpacer"/><button type="button" className="captureIconButton" aria-label="Mover cena para cima" disabled={i===0} onClick={()=>move('scenes',i,i-1)}><ArrowUp size={16}/></button><button type="button" className="captureIconButton" aria-label="Mover cena para baixo" disabled={i===draft.scenes.length-1} onClick={()=>move('scenes',i,i+1)}><ArrowDown size={16}/></button><button type="button" className="captureIconButton" aria-label="Excluir cena" onClick={()=>up('scenes',draft.scenes.filter(x=>x.id!==s.id))}><Trash2 size={16}/></button></div>
          <div className="captureFormGrid">
          {Object.entries({title:['O que gravar *',240],framing:['Enquadramento',250],movement:['Movimento de câmera',250],reference:['Link de referência',2000]}).map(([k,[label,maxLength]])=><Field key={k} label={label} required={k==='title'} value={s[k]} maxLength={maxLength} onChange={v=>changeItem('scenes',s.id,k,v)}/>)}
          <label>Quantidade de takes<input type="number" min="1" max="99" required value={s.takes} onChange={e=>changeItem('scenes',s.id,'takes',Number(e.target.value))}/></label>
          {Object.entries({description:['Descrição da cena',4000],dialogue:['Fala / narração',6000],notes:['Observações',4000]}).map(([k,[label,maxLength]])=><Field key={k} textarea label={label} value={s[k]} maxLength={maxLength} onChange={v=>changeItem('scenes',s.id,k,v)}/>)}
          </div>
        </article>)}
      </div>
      <div className="capturePanel"><div className="captureSectionTop"><h3>Checklist de captação</h3><button type="button" className="secondary" disabled={draft.checklist.length>=100} onClick={()=>up('checklist',[...draft.checklist,newCheck(makeId())])}><Plus size={16}/> Item</button></div>
      {draft.checklist.map((s,i)=><div className="captureCheckEditor" key={s.id}><label>Categoria<select value={s.group} onChange={e=>changeItem('checklist',s.id,'group',e.target.value)}>{shotGroups.map(g=><option key={g}>{g}</option>)}</select></label><Field label="O que conferir *" required value={s.title} maxLength={240} onChange={v=>changeItem('checklist',s.id,'title',v)}/><Field label="Observação" value={s.notes} maxLength={4000} onChange={v=>changeItem('checklist',s.id,'notes',v)}/><button type="button" className="captureIconButton" aria-label={'Excluir item '+(i+1)} onClick={()=>up('checklist',draft.checklist.filter(x=>x.id!==s.id))}><Trash2 size={16}/></button></div>)}
      </div>
      <div className="captureFooter"><button type="button" className="secondary" disabled={busy} onClick={closeDetail}>Cancelar</button><button className="primary" disabled={busy}><Save size={16}/> {busy?'Salvando…':template?'Salvar modelo':'Salvar roteiro'}</button></div>
      </form>
    </section>;
  }
  if(selected&&!selected.is_template){
    const p=progress(selected),rows=(group,items)=>items.filter(s=>visibleRow(s,group)).map(s=>{
      const i=selected[group].findIndex(x=>x.id===s.id);
      return <article className={'captureShot '+s.status} key={s.id}><div className="captureShotLine"><label className="captureTick"><input type="checkbox" checked={s.status==='done'} disabled={busy} onChange={e=>run('mark',{group,itemId:s.id,status:e.target.checked?'done':'pending'})}/><span><small>{group==='scenes'?'CENA '+String(i+1).padStart(2,'0'):s.group}</small><strong>{s.title}</strong></span></label><button type="button" className={'secondary captureRetake '+(s.status==='retake'?'selected':'')} disabled={busy} onClick={()=>run('mark',{group,itemId:s.id,status:s.status==='retake'?'pending':'retake'})}><RefreshCw size={15}/> {s.status==='retake'?'Regravar':'Regravação'}</button></div>
      {group==='scenes'&&<div className="captureShotDetails">{s.description&&<p>{s.description}</p>}{(s.framing||s.movement||s.takes)&&<small>{[s.framing,s.movement,s.takes+' take(s)'].filter(Boolean).join(' · ')}</small>}{s.dialogue&&<blockquote><b>Fala / narração</b><p>{s.dialogue}</p></blockquote>}{s.reference&&(validLink(s.reference)?<a href={validLink(s.reference)} target="_blank" rel="noopener noreferrer">Abrir referência</a>:<p>{s.reference}</p>)}</div>}{s.notes&&<p className="captureShotNote">{s.notes}</p>}</article>
    });
    return <section className="captureModule">
      <button className="back" onClick={closeDetail}><ChevronLeft size={16}/> {demand?'Voltar à produção':'Todos os roteiros'}</button>
      <div className="captureHeading"><div><small>{customerName(selected.client_id)} · {selected.format}</small><h2>{selected.title}</h2><p>{dateLabel(selected.shoot_date)} {selected.shoot_time?.slice(0,5)} {selected.location?'· '+selected.location:''}</p></div><div className="captureActions"><button type="button" className="primary" disabled={busy} title="Exportar para o cliente sem as observações internas" onClick={()=>{setError('');setNotice('');try{downloadCapturePdf({script:selected,clientName:customerName(selected.client_id)});setNotice('PDF preparado para download.')}catch(e){setError(msgFor(e))}}}><FileText size={16}/> Salvar em PDF</button><button className="secondary" disabled={busy} onClick={edit}>Editar roteiro</button><button className="secondary" disabled={busy} onClick={saveAsTemplate}><Copy size={16}/> Salvar modelo</button></div></div>
      {notices}
      <div className="capturePanel captureSticky"><Progress script={selected}/><div className="captureSectionTop"><label className="capturePending"><input type="checkbox" checked={onlyPending} onChange={e=>setOnlyPending(e.target.checked)}/> Mostrar só pendentes</label><span>{busy?'Salvando…':'Modo gravação'}</span></div></div>
      {(selected.objective||selected.creative_direction||selected.notes||selected.references_text||selected.responsible)&&<details className="capturePanel"><summary>Direção e informações da gravação</summary>{[['Responsáveis',selected.responsible],['Objetivo',selected.objective],['Direção criativa',selected.creative_direction],['Referências',selected.references_text],['Observações',selected.notes]].filter(([,v])=>v).map(([label,value])=><div className="captureInfo" key={label}><b>{label}</b><p>{value}</p></div>)}</details>}
      <div className="capturePanel"><div className="captureSectionTop"><h3>Roteiro</h3><button className="secondary" disabled={busy} onClick={()=>{setDraft({...structuredClone(selected),scenes:[...selected.scenes,newScene(makeId())]});setMode('edit')}}><Plus size={16}/> Adicionar cena</button></div>{rows('scenes',selected.scenes)}{!selected.scenes.some(s=>visibleRow(s,'scenes'))&&<p className="captureMuted">Nenhuma cena pendente.</p>}</div>
      <div className="capturePanel"><h3>Checklist</h3>{shotGroups.map(g=>{const items=selected.checklist.filter(s=>s.group===g&&visibleRow(s,'checklist'));return items.length?<section key={g} className="captureChecklistGroup"><h4>{g}</h4>{rows('checklist',items)}</section>:null})}{!selected.checklist.some(s=>visibleRow(s,'checklist'))&&<p className="captureMuted">Nenhum item pendente.</p>}</div>
      <div className="captureFooter"><button className="secondary dangerText" disabled={busy} onClick={()=>{if(window.confirm('Arquivar este roteiro? O histórico será preservado.'))run('archive')}}>Arquivar roteiro</button>{selected.completed_at?<button className="secondary" disabled={busy} onClick={()=>run('reopen')}>Reabrir captação</button>:<><small>{canFinish(selected)?'Tudo pronto!':p.pending+p.retake+' item(ns) ainda precisam ser concluídos.'}</small><button className="primary" disabled={busy||!canFinish(selected)} onClick={()=>run('finish')}><Check size={16}/> Finalizar captação</button></>}</div>
    </section>;
  }
  return <section className="captureModule">
    {onBack&&<button className="back" onClick={onBack}><ChevronLeft size={16}/> Voltar à produção</button>}
    <div className="captureHeading"><div><small>PRODUÇÃO AUDIOVISUAL</small><h2>Roteiros e Captação</h2><p>{demand?demand.title:client?client.name:'Organize suas gravações, cenas e checklists.'}</p></div><button className="primary" onClick={()=>start(null,view==='templates')}><Plus size={18}/> {view==='templates'?'Novo modelo':'Novo roteiro'}</button></div>
    {notices}
    {!demand&&<div className="captureTabs">{[['agenda','Agenda'],['all','Todos os roteiros'],['templates','Modelos'],['history','Histórico']].map(([v,l])=><button key={v} className={view===v?'active':''} onClick={()=>{setView(v);setFilter(v==='history'?'ready':'')}}>{l}</button>)}</div>}
    {view==='templates'&&!demand?<div className="captureList">{data.templates.map(t=><article className="captureListCard" key={t.id}><FileText size={22}/><div><h3>{t.title}</h3><small>{t.scenes.length} cenas · {t.checklist.length} itens</small></div><div className="captureActions"><button className="secondary" onClick={()=>open(t)}>Editar</button><button className="primary" onClick={()=>start(t)}>Usar modelo</button><button className="secondary dangerText" onClick={()=>{if(window.confirm('Arquivar este modelo?'))run('archive',{},t)}}>Arquivar</button></div></article>)}{!data.templates.length&&<div className="captureEmpty"><FileText size={30}/><h3>Nenhum modelo salvo</h3><p>Crie um modelo ou salve um roteiro existente como modelo.</p></div>}</div>:<>
      {!demand&&<><div className="captureMetrics">{[['planned','Planejados'],['recording','Em captação'],['retake','Regravação'],['ready','Prontos para edição']].map(([s,l])=><button className={filter===s?'active':''} key={s} onClick={()=>{setView('all');setFilter(x=>x===s?'':s)}}><small>{l}</small><strong>{data.scripts.filter(x=>captureStatus(x)===s).length}</strong></button>)}</div><div className="captureFilters"><label className="captureSearch"><Search size={17}/><input aria-label="Buscar roteiro" placeholder="Buscar roteiro, cliente ou local" value={search} onChange={e=>setSearch(e.target.value)}/></label>{!clientId&&<select aria-label="Filtrar cliente" value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">Todos os clientes</option>{data.clients.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>}<select aria-label="Filtrar status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos os status</option>{Object.entries(scriptStatuses).map(([s,l])=><option key={s} value={s}>{l}</option>)}</select><input type="month" aria-label="Filtrar mês" value={month} onChange={e=>setMonth(e.target.value)}/>{month&&<button className="secondary" onClick={()=>setMonth('')}>Limpar mês</button>}</div></>}
      <div className="captureList">{(view==='agenda'&&!demand?groups:[['all',ordered]]).map(([day,scripts])=>scripts.length>0&&<div className="captureDay" key={day}>{day!=='all'&&<h3><CalendarDays size={17}/> {dateLabel(day==='sem-data'?null:day)}</h3>}{scripts.map(s=><button key={s.id} type="button" className="captureListCard captureClickable" onClick={()=>open(s)}><div className="captureCardIcon"><Clapperboard size={22}/></div><div className="captureCardText"><small>{customerName(s.client_id)} · {s.format}</small><h3>{s.title}</h3><p>{s.shoot_time?.slice(0,5)||''} {s.location&&<><MapPin size={13}/> {s.location}</>}</p></div><Progress script={s}/><span aria-hidden="true">›</span></button>)}</div>)}{!ordered.length&&<div className="captureEmpty"><Clapperboard size={35}/><h3>Nenhum roteiro encontrado</h3><p>{data.scripts.length?'Ajuste os filtros.':'Crie um roteiro para começar a organizar sua captação.'}</p><button className="primary" onClick={()=>start()}><Plus size={16}/> Criar roteiro</button></div>}</div>
      {data.templates.length>0&&<div className="capturePanel captureQuickTemplates"><h3>Criar a partir de um modelo</h3><div>{data.templates.map(t=><button className="secondary" key={t.id} onClick={()=>start(t)}><FileText size={16}/> {t.title}</button>)}</div></div>}
    </>}
  </section>;
}

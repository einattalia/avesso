'use client';
import {useEffect,useRef,useState} from 'react';
import {Sparkles,CalendarDays,FileText,Layers,Clapperboard,Palette,CheckCheck,ArrowRight,Copy,Save} from 'lucide-react';
import AgentConfiguration from './AgentConfiguration';
import {fileApi} from '../../lib/r2-client';
import {creationTools,creationPrompt,agentTeam,runAgentTeam} from '../../lib/ai-creation.mjs';

const icons=[CalendarDays,FileText,Layers,Clapperboard,Palette,CheckCheck];
const providerOptions=[{id:'openai',name:'ChatGPT (OpenAI)'},{id:'anthropic',name:'Claude (Anthropic)'}];
const empty={topic:'',objective:'',audience:'',tone:'',quantity:'',month:''};
export default function AICreation({supabase,ctx,client:fixedClient,onClientChange,onProduction}){
 const [clients,setClients]=useState([]),[clientId,setClientId]=useState(fixedClient?.id||''),[tool,setTool]=useState('post'),[form,setForm]=useState(empty),[result,setResult]=useState(''),[title,setTitle]=useState(''),[profile,setProfile]=useState(''),[profileItem,setProfileItem]=useState(null),[context,setContext]=useState(''),[history,setHistory]=useState([]),[selected,setSelected]=useState(null),[connections,setConnections]=useState(null),[provider,setProvider]=useState('openai'),[resultSource,setResultSource]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [agentStages,setAgentStages]=useState({}),[teamMode,setTeamMode]=useState(false);
 const [agentRevision,setAgentRevision]=useState(null);
 const epoch=useRef(0),mounted=useRef(true);
 const client=fixedClient||clients.find(c=>c.id===clientId),selectedTool=creationTools.find(t=>t.id===tool);
 const currentProvider=providerOptions.find(p=>p.id===provider),configured=connections===null?null:!!connections.find(p=>p.id===provider)?.configured;
 const request=(body,endpoint='/api/workspace')=>fileApi(supabase,{...body,clientId},endpoint);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++}},[]);
 useEffect(()=>{let active=true;supabase.from('clients').select('id,name,organization_id').eq('organization_id',fixedClient?.organization_id||ctx.organization.id).order('name').then(({data,error:e})=>{if(active){if(e)setError('Não foi possível carregar os clientes.');else setClients(data||[])}});return()=>{active=false}},[fixedClient,ctx?.organization?.id,supabase]);
 useEffect(()=>{
  const version=++epoch.current;setResult('');setTitle('');setAgentStages({});setTeamMode(false);setSelected(null);setForm(empty);setHistory([]);setProfile('');setProfileItem(null);setContext('');setConnections(null);setResultSource('');setError('');setMessage('');
  if(!clientId)return;setLoading(true);
  Promise.all([request({action:'list',section:'branding'}),request({action:'list',section:'references'}),request({action:'status'},'/api/ai-creation')]).then(([brand,refs,status])=>{
   if(version!==epoch.current)return;
   const p=brand.items.find(i=>i.category==='Perfil IA');setProfileItem(p||null);setProfile(p?.body||'');setContext(brand.items.filter(i=>i.category!=='Perfil IA').slice(0,12).map(i=>`${i.title}\n${i.body||''}`).join('\n\n').slice(0,12000));
   setHistory(refs.items.filter(i=>i.category==='Criação com IA'));setConnections(status.providers||[]);setProvider(current=>status.providers?.find(p=>p.id===current)?.configured?current:status.providers?.find(p=>p.configured)?.id||current);
  }).catch(e=>{if(version===epoch.current)setError(e.message)}).finally(()=>{if(version===epoch.current)setLoading(false)});
 },[clientId]);
 function update(key,value){setForm(f=>({...f,[key]:value}))}
 async function run(fn){setBusy(true);setError('');setMessage('');const version=epoch.current;try{await fn(version)}catch(e){if(version===epoch.current)setError(e.message)}finally{if(mounted.current)setBusy(false)}}
 function prompt(){return creationPrompt({...form,tool,clientName:client?.name||'',profile,context})}
 async function saveProfile(){await run(async()=>{const r=await request({action:'save',section:'branding',id:profileItem?.id,updatedAt:profileItem?.updated_at,title:'Orientações da marca para IA',body:profile,category:'Perfil IA',shared:false,state:'Selecionada'});setProfileItem(r.item);setMessage('Orientações da marca salvas.')})}
 async function generate(){setTeamMode(false);setAgentStages({});await run(async(version)=>{
  const r=await request({action:'generate',provider,tool,...form},'/api/ai-creation');if(version!==epoch.current)return;
  setResult(r.text);setResultSource(`${providerOptions.find(p=>p.id===r.provider)?.name||currentProvider.name} · ${r.model||''}`);setTitle(`${selectedTool.name} — ${form.topic.slice(0,120)}`);setSelected(null);setMessage(`Conteúdo gerado com ${currentProvider.name}. Revise e salve a versão que deseja manter.`);
 })}
 async function generateTeam(){setTeamMode(true);setAgentStages({});setResult('');setTitle('');setSelected(null);setResultSource('');
  await run(async(version)=>{
   const r=await runAgentTeam({briefing:form,isCurrent:()=>mounted.current&&version===epoch.current,
    generate:fields=>request({action:'generate',provider,...fields,agentRevision},'/api/ai-creation'),
    onStage:(agent,status,text)=>setAgentStages(s=>({...s,[agent.id]:{status,text}}))
   });
   if(!r||version!==epoch.current)return;
   setResult(r.text);setResultSource('Avesso AI · '+currentProvider.name);setTitle('Avesso AI — '+form.topic.slice(0,120));setMessage('Equipe concluiu a missão. Revise o planejamento antes de salvar.');
  });
 }
 async function saveDraft(){const r=await request({action:'save',section:'references',title,body:result,category:'Criação com IA',shared:false,state:'Para avaliar'});setSelected(r.item);setHistory(h=>[r.item,...h]);return r.item}
 async function save(){await run(async()=>{await saveDraft();setMessage('Nova versão salva no histórico do cliente.')})}
 async function send(){await run(async()=>{let item=selected;if(!item||item.title!==title||item.body!==result)item=await saveDraft();await request({action:'convert',id:item.id});setMessage('Card criado em Produção. A equipe pode finalizar a arte e enviá-la para aprovação.');})}
 async function copy(text){try{await navigator.clipboard.writeText(text);setMessage('Texto copiado.')}catch{setError('Não foi possível copiar. Selecione o texto e copie manualmente.')}}
 function chooseTool(id){setTool(id);setTeamMode(false);setMessage('')}
 return <section className="aiCreation">
  <div className="aiHeading"><div><span className="aiKicker"><Sparkles size={16}/> ESTÚDIO AVESSO</span><h2>Laboratório IA<span>.</span></h2><p>Criação individual e equipe de agentes para planejar conteúdos.</p></div><span className="aiHuman">IA como apoio. Criação com a equipe.</span></div>
  <AgentConfiguration supabase={supabase} organizationId={ctx?.organization?.id} disabled={busy} onRevision={setAgentRevision}/>
  {<label className="aiClient">Cliente do laboratório<select value={clientId} disabled={busy} onChange={e=>{const id=e.target.value;setClientId(id);if(fixedClient&&id)onClientChange?.(clients.find(c=>c.id===id))}}><option value="" disabled={!!fixedClient}>Selecione um cliente</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
  <div className="aiToolGrid" role="group" aria-label="Ferramentas de criação">{creationTools.map((t,i)=>{const Icon=icons[i];return <button type="button" key={t.id} disabled={busy} className={tool===t.id?'aiTool selected':'aiTool'} aria-pressed={tool===t.id} onClick={()=>chooseTool(t.id)}><Icon size={22}/><strong>{t.name}</strong><span>{t.description}</span></button>})}</div>
  {error&&<p className="loginError" role="alert">{error}</p>}{message&&<p className="saveMsg" role="status">{message}</p>}
  {!clientId?<div className="aiEmpty"><Sparkles size={32}/><h3>Uma marca, muitas possibilidades.</h3><p>Selecione um cliente para começar com as informações e o histórico dele.</p></div>:loading?<p role="status">Carregando contexto da marca…</p>:<>
   <label className="aiProvider">IA para esta criação<select value={provider} disabled={busy} onChange={e=>{setProvider(e.target.value);setMessage('');setError('')}}>{providerOptions.map(p=><option key={p.id} value={p.id}>{p.name}{connections?.find(c=>c.id===p.id)?.configured?' — Chave cadastrada':' — Aguardando chave'}</option>)}</select><small>Somente a IA selecionada recebe o briefing. Cada serviço tem seu próprio consumo.</small></label>
   {configured===false&&<div className="aiConnection"><strong>{currentProvider.name}: aguardando ativação</strong><p>A chave desta IA ainda precisa ser configurada. Você já pode preparar e copiar o briefing, escrever conteúdos e salvar rascunhos.</p></div>}
   <details className="aiProfile"><summary>Contexto da marca · {client?.name}</summary><p>O texto de Branding é usado como contexto. Anexos e links não são lidos automaticamente.</p><label>Orientações para a criação<textarea maxLength={6000} rows={5} disabled={busy} value={profile} onChange={e=>setProfile(e.target.value)} placeholder="Público da marca, posicionamento, tom de voz, diferenciais e o que evitar…"/></label><button className="secondary" type="button" disabled={busy||!profile.trim()} onClick={saveProfile}>Salvar orientações da marca</button><small>Salve as orientações antes de gerar. Elas ficam disponíveis para a equipe em Branding.</small></details>
   <section className="aiProfile">
    <h3>Avesso AI · Equipe de agentes</h3>
    <p>Atlas, Gaia, Luna e Steve trabalham em sequência no briefing abaixo. O resultado fica para revisão da agência. Nesta fase, Atlas analisa o contexto da marca, sem pesquisa externa.</p>
    <div className="aiHistoryGrid">{agentTeam.map(agent=>{const step=agentStages[agent.id];return <div key={agent.id} className="aiHistoryItem"><strong>{agent.name} · {agent.role}</strong><span>{({running:'Trabalhando…',done:'Concluído',error:'Falhou'})[step?.status]||'Aguardando'}</span>{step?.text&&<details><summary>Ver entrega</summary><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{step.text}</p></details>}</div>})}</div>
    <button className="primary" type="button" disabled={busy||!agentRevision||configured!==true||!form.topic.trim()||form.topic.length>6000} onClick={generateTeam}><Sparkles size={16}/>{busy&&teamMode?'Equipe trabalhando…':'Executar equipe'}</button>
    <small>Até 4 chamadas à IA selecionada por execução. Missão de até 6.000 caracteres. Nenhum conteúdo é publicado automaticamente.</small>
   </section>
   <div className="aiWorkspace"><form className="aiBrief" onSubmit={e=>{e.preventDefault();generate()}}><small>01 / SEU PEDIDO</small><h3>{selectedTool.name}</h3><label>{tool==='review'?'Conteúdo para revisar':'O que vamos criar?'}<textarea required maxLength={12000} rows={6} disabled={busy} value={form.topic} onChange={e=>update('topic',e.target.value)} placeholder={tool==='month'?'Campanha do mês, assuntos importantes e entregas previstas…':'Descreva o tema, a ideia ou o conteúdo que precisa desenvolver…'}/></label><div className="aiFields"><label>Objetivo<input maxLength={1000} disabled={busy} value={form.objective} onChange={e=>update('objective',e.target.value)} placeholder="Ex.: apresentar um lançamento"/></label><label>Público<input maxLength={1000} disabled={busy} value={form.audience} onChange={e=>update('audience',e.target.value)} placeholder="Para quem é este conteúdo?"/></label><label>Tom de voz<input maxLength={500} disabled={busy} value={form.tone} onChange={e=>update('tone',e.target.value)} placeholder="Ex.: próximo, direto e acolhedor"/></label><label>Quantidade / duração<input maxLength={500} disabled={busy} value={form.quantity} onChange={e=>update('quantity',e.target.value)} placeholder="Ex.: 5 slides ou vídeo de 30s"/></label>{<label>Mês<input type="month" disabled={busy} value={form.month} onChange={e=>update('month',e.target.value)}/></label>}</div><div className="aiActions"><button className="primary" disabled={busy||configured!==true||!form.topic.trim()}><Sparkles size={16}/>{busy?'Processando…':'Gerar conteúdo'}</button><button className="secondary" type="button" disabled={busy||!form.topic.trim()} onClick={()=>copy(prompt())}><Copy size={15}/> Copiar briefing</button></div><small>Para executar a equipe, informe a missão no campo acima e use o botão Executar equipe. O resultado será um rascunho para revisão. O designer mantém a direção de arte e o acabamento.</small></form>
   <section className="aiResult"><small>02 / REVISÃO DA EQUIPE</small><h3>Seu espaço de criação</h3>{resultSource&&<small>Gerado com {resultSource}</small>}<label>Título do conteúdo<input maxLength={200} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)} placeholder="Dê um nome ao conteúdo"/></label><label>Conteúdo editável<textarea maxLength={20000} rows={18} value={result} disabled={busy} onChange={e=>setResult(e.target.value)} placeholder="O resultado da IA aparecerá aqui. Você também pode escrever ou colar um conteúdo para organizar o trabalho da equipe."/></label><div className="aiActions"><button className="secondary" type="button" disabled={busy||!result.trim()||!title.trim()} onClick={save}><Save size={15}/> Salvar versão</button><button className="secondary" type="button" disabled={!result.trim()} onClick={()=>copy(result)}><Copy size={15}/> Copiar</button><button className="primary" type="button" disabled={busy||!result.trim()||!title.trim()} onClick={send}>Enviar para Produção <ArrowRight size={15}/></button></div>{onProduction&&<button className="aiLink" type="button" onClick={()=>onProduction(client)}>Abrir Produção deste cliente →</button>}</section></div>
   <section className="aiHistory"><div><small>HISTÓRICO DO CLIENTE</small><h3>Ideias que você decidiu guardar</h3><p>Cada salvamento preserva uma versão. Os rascunhos ficam internos até o envio para aprovação.</p></div>{history.length?<div className="aiHistoryGrid">{history.map(item=><button key={item.id} type="button" disabled={busy} className="aiHistoryItem" onClick={()=>{setSelected(item);setTitle(item.title);setResult(item.body);setResultSource('');setMessage('Versão aberta para revisão.');setError('')}}><small>{new Date(item.updated_at).toLocaleString('pt-BR')}</small><strong>{item.title}</strong><span>{item.body?.slice(0,150)}</span><b>Abrir versão →</b></button>)}</div>:<p className="aiHistoryEmpty">Os conteúdos salvos aparecerão aqui.</p>}</section>
  </>}
 </section>;
}

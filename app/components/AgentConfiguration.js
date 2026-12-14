'use client';
import {useEffect,useRef,useState} from 'react';
import {agentTeam,defaultAgentProfiles} from '../../lib/ai-creation.mjs';
import {fileApi} from '../../lib/r2-client';
export default function AgentConfiguration({supabase,organizationId,disabled,onRevision}){
 const [data,setData]=useState(null),[draft,setDraft]=useState(null),[open,setOpen]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const version=useRef(0);
 const request=body=>fileApi(supabase,{organizationId,...body},'/api/ai-creation');
 function apply(r){setData(r);setDraft(r.profiles);onRevision(r.revision)}
 async function load(){const v=++version.current;setSaving(true);setError('');setMessage('');onRevision(null);try{const r=await request({action:'agents'});if(v===version.current)apply(r)}catch(e){if(v===version.current)setError(e.message)}finally{if(v===version.current)setSaving(false)}}
 useEffect(()=>{setData(null);setDraft(null);if(organizationId)load();return()=>{version.current++}},[organizationId]);
 const dirty=!!draft&&!!data&&JSON.stringify(draft)!==JSON.stringify(data.profiles);
 useEffect(()=>{onRevision(dirty||!data?null:data.revision)},[dirty,data,onRevision]);
 function update(id,key,value){setDraft(p=>({...p,[id]:{...p[id],[key]:value}}));setMessage('')}
 function restore(){setDraft(defaultAgentProfiles);setMessage('Padrões restaurados no formulário. Salve para aplicar.')}
 function cancel(){setDraft(data.profiles);onRevision(data.revision);setMessage('Alterações descartadas.')}
 async function save(e){e.preventDefault();const v=version.current;setSaving(true);setError('');setMessage('');try{const r=await request({action:'agents_save',profiles:draft,revision:data.revision});if(v===version.current){apply(r);setMessage('Procedimentos salvos para esta agência.')}}catch(e){if(v===version.current)setError(e.message)}finally{if(v===version.current)setSaving(false)}}
 return <section className="aiProfile" style={{marginBottom:20}}>
  <div className="aiHeading"><div><h3>Configuração dos agentes</h3><p>Missão, responsabilidades e entrega esperada da equipe. Válidas para todos os clientes da agência; o briefing individual continua separado.</p></div><button type="button" className="secondary" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{open?'Fechar configuração':'Ver configuração'}</button></div>
  {error&&<p role="alert" className="loginError">{error}</p>}{message&&<p role="status" className="saveMsg">{message}</p>}
  {data&&<small>{data.updatedAt?'Personalizada em '+new Date(data.updatedAt).toLocaleString('pt-BR'):'Procedimentos padrão do Avesso AI.'}{dirty?' · Alterações ainda não salvas.':''}</small>}
  {!data&&<button type="button" className="secondary" onClick={load} disabled={saving||disabled}>{saving?'Carregando…':'Tentar novamente'}</button>}
  {open&&draft&&data&&<form onSubmit={save}>
   <p>{data.canEdit?'Você pode personalizar as responsabilidades.':'Somente administradores podem editar as responsabilidades.'} A ordem, as restrições de acesso e o controle financeiro não podem ser alterados aqui.</p>
   {agentTeam.map(a=><details key={a.id} className="aiProfile"><summary><strong>{a.name}</strong> · {a.role}</summary>
    <label>Missão<textarea value={draft[a.id].mission} rows={3} maxLength={600} required disabled={disabled||saving||!data.canEdit} onChange={e=>update(a.id,'mission',e.target.value)}/></label>
    <label>Responsabilidades e processo de trabalho<textarea value={draft[a.id].tasks} rows={6} maxLength={2400} required disabled={disabled||saving||!data.canEdit} onChange={e=>update(a.id,'tasks',e.target.value)}/></label>
    <label>Entrega esperada<textarea value={draft[a.id].deliverable} rows={3} maxLength={1000} required disabled={disabled||saving||!data.canEdit} onChange={e=>update(a.id,'deliverable',e.target.value)}/></label>
    <small>Regra fixa: {a.instruction}</small>
   </details>)}
   {data.canEdit&&<div className="aiActions"><button className="primary" type="submit" disabled={disabled||saving||!dirty}>Salvar configuração</button><button type="button" className="secondary" disabled={disabled||saving} onClick={restore}>Restaurar padrões</button><button type="button" className="secondary" disabled={disabled||saving||!dirty} onClick={cancel}>Descartar alterações</button></div>}
   <button type="button" className="secondary" disabled={saving||disabled||dirty} onClick={load}>Atualizar configurações</button>
   <small>Editar os procedimentos não executa IA nem consome créditos. Salve antes de executar a equipe.</small>
  </form>}
 </section>;
}

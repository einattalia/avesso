export const captureFormats=['Reels / vídeo vertical','Institucional','Comercial','Entrevista','Case de sucesso','Cobertura de evento','Vídeo de produto','Stories','Casamento','Outro'];
export const shotStates=['pending','done','retake'];
export const shotGroups=['A-roll','B-roll','Checklist técnico','Outros'];
export const scriptStatuses={planned:'Planejado',recording:'Em captação',retake:'Regravação',ready:'Pronto para edição'};
export function isVideo(value){return /v[ií]deo|reel|stor(y|ie)|film|institucional|entrevista/i.test(String(value||''))}
export function progress(script){
  const all=[...(script.scenes||[]),...(script.checklist||[])];
  const done=all.filter(x=>x.status==='done').length,retake=all.filter(x=>x.status==='retake').length;
  return {total:all.length,done,retake,pending:all.length-done-retake,percent:all.length?Math.round(done/all.length*100):0};
}
export function captureStatus(script){
  const p=progress(script);
  return script.completed_at?'ready':p.retake?'retake':p.done?'recording':'planned';
}
export function canFinish(script){const p=progress(script);return p.total>0&&p.done===p.total;}
export function newScene(id){return {id,title:'',description:'',framing:'',movement:'',dialogue:'',reference:'',notes:'',takes:1,status:'pending'}}
export function newCheck(id,group='B-roll',title=''){return {id,group,title,notes:'',status:'pending'}}
export const standardChecks=[
  ['A-roll','Captação principal (falas, entrevistas ou ação central)'],
  ['B-roll','Fachada e identificação do local'],['B-roll','Detalhes e imagens de apoio'],
  ['Checklist técnico','Conferir foco e exposição'],['Checklist técnico','Testar áudio'],['Checklist técnico','Conferir iluminação'],['Checklist técnico','Realizar backup dos arquivos']
];
export function blankScript(idFactory){return {title:'',format:captureFormats[0],client_id:'',demand_id:'',planning_item_id:'',project_id:'',shoot_date:'',shoot_time:'',location:'',responsible:'',objective:'',creative_direction:'',references_text:'',notes:'',scenes:[newScene(idFactory())],checklist:standardChecks.map(([group,title])=>newCheck(idFactory(),group,title)),completed_at:null,is_template:false}}
export function copyTemplate(template,idFactory){
  return {format:template.format,objective:template.objective,creative_direction:template.creative_direction,references_text:template.references_text,notes:template.notes,scenes:template.scenes.map(x=>({...x,id:idFactory(),status:'pending'})),checklist:template.checklist.map(x=>({...x,id:idFactory(),status:'pending'}))};
}
export function reorder(items,from,to){
  if(from<0||to<0||from>=items.length||to>=items.length||from===to)return items;
  const next=[...items];next.splice(to,0,next.splice(from,1)[0]);return next;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizeId(v,required=false){
  if(!v&&!required)return null;
  if(typeof v!=='string'||!uuid.test(v))throw new Error('Identificador inválido.');
  return v;
}
function clean(v,max,required=false){
  if(v==null)v='';
  if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw new Error('Confira os campos obrigatórios e os limites de texto.');
  return v.trim();
}
function validDate(v){
  if(!v)return null;
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw new Error('Data de gravação inválida.');
  return v;
}
function validTime(v){
  if(!v)return null;
  if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v))throw new Error('Horário inválido.');
  return v.slice(0,5);
}
export function normalizeScript(s){
  if(!s||!Array.isArray(s.scenes)||!Array.isArray(s.checklist)||s.scenes.length>100||s.checklist.length>100)throw new Error('Limite de 100 cenas e 100 itens por roteiro.');
  const template=s.is_template===true,ids=new Set();
  function common(x){
    const id=normalizeId(x?.id,true);
    if(ids.has(id))throw new Error('Itens duplicados.');
    ids.add(id);
    if(!shotStates.includes(x.status))throw new Error('Status de item inválido.');
    return {id,title:clean(x.title,240,true),notes:clean(x.notes,4000),status:template?'pending':x.status};
  }
  const scenes=s.scenes.map(x=>{
    if(!Number.isInteger(x.takes)||x.takes<1||x.takes>99)throw new Error('Informe de 1 a 99 takes.');
    return {...common(x),description:clean(x.description,4000),framing:clean(x.framing,250),movement:clean(x.movement,250),dialogue:clean(x.dialogue,6000),reference:clean(x.reference,2000),takes:x.takes};
  });
  const checklist=s.checklist.map(x=>{if(!shotGroups.includes(x.group))throw new Error('Categoria inválida.');return {...common(x),group:x.group}});
  return {is_template:template,title:clean(s.title,200,true),format:clean(s.format,120),client_id:template?null:normalizeId(s.client_id,true),demand_id:template?null:normalizeId(s.demand_id),planning_item_id:template?null:normalizeId(s.planning_item_id),project_id:template?null:normalizeId(s.project_id),shoot_date:template?null:validDate(s.shoot_date),shoot_time:template?null:validTime(s.shoot_time),location:template?'':clean(s.location,300),responsible:template?'':clean(s.responsible,300),objective:clean(s.objective,4000),creative_direction:clean(s.creative_direction,5000),references_text:clean(s.references_text,5000),notes:clean(s.notes,4000),scenes,checklist};
}

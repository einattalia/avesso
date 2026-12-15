// Shared grouping and ordering for both portals and exported PDFs.
const definitions=[['posts','Posts (Feed)'],['stories','Stories'],['videos','Vídeos'],['other','Sem formato / outros'],['manual','Produção manual'],['extra','Extras']];
export function planningGroup(item){
  if(item.kind==='extra'||item.kind==='manual')return item.kind;
  const format=String(item.format||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  if(['carrossel','estatico','post','feed'].includes(format))return 'posts';
  if(['storie','stories','story'].includes(format))return 'stories';
  if(['video','reels','reel'].includes(format))return 'videos';
  return 'other';
}
export function groupPlanningItems(items=[]){
  const groups=definitions.map(([key,label])=>({key,label,items:[]}));
  for(const item of items)groups.find(group=>group.key===planningGroup(item)).items.push(item);
  return groups.filter(group=>group.items.length);
}
export function movePlanningItem(items,sourceId,targetId){
  const groups=groupPlanningItems(items);
  const group=groups.find(group=>group.items.some(item=>item.id===sourceId));
  if(!group||sourceId===targetId)return null;
  const from=group.items.findIndex(item=>item.id===sourceId),to=group.items.findIndex(item=>item.id===targetId);
  if(to<0)return null;
  const [item]=group.items.splice(from,1);
  group.items.splice(to,0,item);
  return groups.flatMap(group=>group.items);
}

// Reorder visible cards while keeping hidden cards in their original slots.
// The API receives the complete project order.
export function reorderVisibleCards(allIds,visibleIds,currentId,targetId){
 if(currentId===targetId||!currentId||!targetId)return null;
 const visible=new Set(visibleIds);
 if(visible.size!==visibleIds.length||new Set(allIds).size!==allIds.length)return null;
 const ordered=allIds.filter(id=>visible.has(id));
 if(ordered.length!==visibleIds.length||ordered.some((id,index)=>id!==visibleIds[index]))return null;
 const from=ordered.indexOf(currentId),to=ordered.indexOf(targetId);
 if(from<0||to<0)return null;
 const [moved]=ordered.splice(from,1);ordered.splice(to,0,moved);
 let index=0;
 return allIds.map(id=>visible.has(id)?ordered[index++]:id);
}

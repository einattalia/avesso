// Use the current content format for pending reviews; resolved rounds retain
// their original mode and history.
export function pendingReviewMode(type,storedMode='options'){
  const format=String(type||'').trim().toLocaleLowerCase('pt-BR');
  if(format==='carrossel')return 'bundle';
  if(['criativo estático','criativo estatico','estático','estatico'].includes(format))return 'options';
  return storedMode||'options';
}

export async function synchronizePendingReviewMode(admin,demand,pendingSet){
  if(!demand||demand.status!=='with_client')return null;
  let current=pendingSet;
  if(current===undefined){
    const {data,error}=await admin.from('approval_option_sets').select('id,review_mode').eq('demand_id',demand.id).eq('client_id',demand.client_id).eq('state','pending').order('created_at',{ascending:false}).limit(1).maybeSingle();
    if(error)throw error;
    current=data;
  }
  if(!current)return null;
  const mode=pendingReviewMode(demand.type,current.review_mode);
  if(mode===current.review_mode)return mode;
  const {data,error}=await admin.from('approval_option_sets').update({review_mode:mode}).eq('id',current.id).eq('demand_id',demand.id).eq('client_id',demand.client_id).eq('state','pending').eq('review_mode',current.review_mode).select('id').maybeSingle();
  if(error)throw error;
  if(!data){const failure=new Error('Esta aprovação acabou de ser atualizada. Recarregue a página e tente novamente.');failure.status=409;throw failure}
  return mode;
}

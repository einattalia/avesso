// Standard short-context text rates, USD per million tokens, verified 2026-12-14.
// Unlisted models are rejected; no unmetered fallback.
export const rates={'openai:gpt-6-luna':[0.10,0.50],'openai:gpt-6-sol':[2,10],'openai:gpt-6.2-sol':[2,10],'anthropic:claude-sonnet-5-5':[2,10]};
export function reservationParameters(provider,model,input){
 const rate=rates[provider+':'+model];if(!rate)throw Object.assign(new Error('Modelo sem tarifa cadastrada. A execução foi bloqueada para proteger o orçamento.'),{status:503});
 // Conservative UTF-8 byte upper bound plus request framing; no tools or attachments.
 const inputBound=Buffer.byteLength(input,'utf8')+2048;
 if(inputBound>240000)throw Object.assign(new Error('Contexto muito longo para a tarifa disponível.'),{status:413});
 return {p_input_bound:inputBound,p_output_bound:4000,p_input_rate:rate[0],p_output_rate:rate[1]};
}
export function billableUsage(data,provider){
 const u=data?.usage;if(!u)return [null,null];
 // Count cached tokens at full standard input rates (conservative). Anthropic totals include cache fields.
 const i=u.input_tokens,o=u.output_tokens,c=provider==='anthropic'?(u.cache_read_input_tokens??0)+(u.cache_creation_input_tokens??0):0;
 if(![i,o,c].every(n=>Number.isSafeInteger(n)&&n>=0)||!Number.isSafeInteger(i+c))return [null,null];
 if(i+c>240000||o>4000)return [null,null];
 return [i+c,o];
}
export function asMicros(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1000000)throw Object.assign(new Error('Limite financeiro inválido.'),{status:400});return Math.round(value*1000000);}
export function validatedLimits(value,allowed){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Object.assign(new Error('Limites inválidos.'),{status:400});
 return Object.fromEntries(Object.entries(value).map(([k,v])=>{if(!allowed.includes(k))throw Object.assign(new Error('Cliente ou agente inválido.'),{status:400});return [k,asMicros(v)];}));
}

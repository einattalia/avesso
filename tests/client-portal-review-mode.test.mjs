import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

async function fixture(type='Carrossel',storedMode='options'){
  const demand={id:'art',client_id:'client',organization_id:'org',title:'Raspa do Tacho',type,status:'with_client',archived_at:null,publish_date:'2026-12-09'};
  const group={id:'set',demand_id:'art',client_id:'client',state:'pending',review_mode:storedMode};
  const versions=['one','two','three'].map((id,index)=>({id,demand_id:'art',approval_option_set_id:'set',status:'sent_for_review',removed_at:null,version_number:index+1,storage_provider:'supabase',storage_path:id,mime_type:'image/png',file_name:id+'.png'}));
  const tables={client_portal_tokens:[{token_hash:'digest',client_id:'client',organization_id:'org',revoked_at:null}],clients:[{id:'client',name:'Cliente',organization_id:'org'}],demands:[demand],approval_option_sets:[group],demand_versions:versions};
  const calls=[];
  const admin={from(table){
    let filters=[],single=false,update=null;
    const q={select(){return q},eq(k,v){filters.push(row=>row[k]===v);return q},is(k,v){return q.eq(k,v)},in(k,v){filters.push(row=>v.includes(row[k]));return q},order(){return q},limit(){return q},maybeSingle(){single=true;return q},update(v){update=v;return q},then(resolve,reject){
      const rows=(tables[table]||[]).filter(row=>filters.every(fn=>fn(row)));
      if(update)rows.forEach(row=>Object.assign(row,update));
      return Promise.resolve({data:single?rows[0]||null:rows,error:null}).then(resolve,reject);
    }};return q;
  },storage:{from:()=>({createSignedUrl:async path=>({data:{signedUrl:'https://assets.test/'+path}})})},rpc:async(name,args)=>{
    calls.push({name,args});assert.equal(name,'avesso_review_client_portal');
    if(group.review_mode==='bundle')assert.equal(args.selected_version,null);
    else assert.ok(versions.some(v=>v.id===args.selected_version));
    const reviewed=group.review_mode==='bundle'?versions:versions.filter(v=>v.id===args.selected_version);
    reviewed.forEach(v=>{v.status=args.decision==='approve'?'approved':'changes_requested'});
    demand.status=args.decision==='approve'?'approved':'adjustments';
    group.state=args.decision==='approve'?'selected':'changes_requested';
    group.selected_version_id=group.review_mode==='bundle'?null:args.selected_version;
    group.review_note=args.note;
    return {data:demand.status,error:null};
  }};
  const context=vm.createContext({Request,Response,URL,Date,Intl,console:{error(){}}});
  const route=new vm.SourceTextModule(await readFile(new URL('../app/api/client-portal/[token]/route.js',import.meta.url),'utf8'),{context});
  const synthetic=exports=>new vm.SyntheticModule(Object.keys(exports),function(){for(const [key,v] of Object.entries(exports))this.setExport(key,v)},{context});
  await route.link(async name=>{
    if(name.endsWith('r2-server'))return synthetic({adminDb:()=>admin,config:()=>{throw Error('unexpected R2')}});
    if(name.endsWith('upload-policy.mjs'))return synthetic({fail(message,status=400){const e=Error(message);e.status=status;throw e}});
    if(name.endsWith('client-portal-token.mjs'))return synthetic({hashClientPortalToken:()=> 'digest'});
    if(name.endsWith('workspace-policy.mjs'))return synthetic({safeLink:v=>v,textValue:v=>v});
    if(name.endsWith('portal-review-mode.mjs'))return new vm.SourceTextModule(await readFile(new URL('../lib/portal-review-mode.mjs',import.meta.url),'utf8'),{context});
    if(name==='@aws-sdk/client-s3')return synthetic({GetObjectCommand:class{}});
    if(name==='@aws-sdk/s3-request-presigner')return synthetic({getSignedUrl:async()=>''});
    throw Error('Unexpected import '+name);
  });
  await route.evaluate();
  const params={params:Promise.resolve({token:'valid'})};
  return {demand,group,versions,calls,get:async()=>{const r=await route.namespace.GET(new Request('https://avesso.test/api'),params);return {status:r.status,body:await r.json()}},post:async body=>{const r=await route.namespace.POST(new Request('https://avesso.test/api',{method:'POST',body:JSON.stringify({demandId:'art',...body})}),params);return {status:r.status,body:await r.json()}}};
}
test('a carousel converted from static is rendered and approved as a single group',async()=>{
  const f=await fixture();const before=await f.get();
  assert.equal(before.status,200);assert.equal(before.body.arts[0].reviewMode,'bundle');assert.equal(before.body.arts[0].assets.length,3);
  const approved=await f.post({decision:'approveArt',versionId:null});
  assert.equal(approved.status,200);assert.equal(f.group.review_mode,'bundle');assert.ok(f.versions.every(v=>v.status==='approved'));
});
test('carousel adjustments use the note for the complete group',async()=>{
  const f=await fixture();const r=await f.post({decision:'requestArtChanges',versionId:null,note:'Alterar o segundo slide'});
  assert.equal(r.status,200);assert.equal(f.group.review_note,'Alterar o segundo slide');assert.ok(f.versions.every(v=>v.status==='changes_requested'));
});
test('a stale individually selected carousel cannot be accidentally approved',async()=>{
  const f=await fixture();const r=await f.post({decision:'approveArt',versionId:'one'});
  assert.equal(r.status,409);assert.equal(f.calls.length,0);assert.ok(f.versions.every(v=>v.status==='sent_for_review'));
});
test('static artwork still selects just one image, including a card previously configured as carousel',async()=>{
  const f=await fixture('Criativo estático','bundle');const before=await f.get();
  assert.equal(before.status,200);assert.equal(before.body.arts[0].reviewMode,'options');
  const r=await f.post({decision:'approveArt',versionId:'two'});
  assert.equal(r.status,200);assert.equal(f.group.review_mode,'options');assert.equal(f.versions.filter(v=>v.status==='approved').length,1);assert.equal(f.versions[1].status,'approved');
});

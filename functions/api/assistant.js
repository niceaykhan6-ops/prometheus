import {applyOperation,stockSummary} from '../lib/assistant-operations.mjs';
const t={type:'string'},i={type:'integer'},n={type:'number'},b={type:'boolean'};
const common={operation_id:t,expected_revision:i,confirmed:b};
const tool=(name,description,required,optional={})=>({name,description,inputSchema:{type:'object',properties:{...common,...required,...optional},required:[...Object.keys(common),...Object.keys(required)],additionalProperties:false}});
const writes=[tool('add_product','Add product after user confirmation; prices in kopecks',{name:t,category:t,unit:t},{barcode:t,cost_kopecks:i,price_kopecks:i,stock:n}),tool('set_stock','Record actual inventory count after user confirmation',{product_id:t,quantity:n,note:t}),tool('add_expense','Record expense after user confirmation; amount in kopecks',{amount_kopecks:i,category:t,note:t,month:t,paid:b})];
const encoder = new TextEncoder();
async function equal(a,b){const key=await crypto.subtle.importKey('raw',encoder.encode(b),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const signature=await crypto.subtle.sign('HMAC',key,encoder.encode(b));return crypto.subtle.verify('HMAC',key,signature,encoder.encode(a));}
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function onRequest({request:req,env}){
 const secret=env.ASSISTANT_TOKEN||''; const supplied=req.headers.get('authorization')||'';
 const a=supplied,b='Bearer '+secret;
 if(secret.length<32||a.length!==b.length||!(await equal(a,b)))return reply({error:'Unauthorized'},401);
 if(req.method!=='POST')return reply({error:'POST required'},405);
 let msg;try{msg=await req.json()}catch{return reply({error:'Invalid JSON'},400)}
 if(!msg||msg.jsonrpc!=='2.0')return reply({error:'Invalid request'},400);
 const result=x=>reply({jsonrpc:'2.0',id:msg.id,result:x});
 const error=(code,message)=>reply({jsonrpc:'2.0',id:msg.id,error:{code,message}});
 if(msg.method==='initialize')return result({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'prometheus-assistant',version:'1.0.0'}});
 if(msg.method==='notifications/initialized')return new Response(null,{status:202});
 if(msg.method==='ping')return result({});
 if(msg.method==='tools/list')return result({tools:[{name:'store_summary',description:'Read last synchronized store snapshot: counts and stock warnings. No writes.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'find_products',description:'Search last synchronized product catalog by name or barcode. No writes.',inputSchema:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}},{name:'stock_totals',description:'Totals by unit',inputSchema:{type:'object',properties:{},additionalProperties:false}},...(env.ASSISTANT_WRITE_ENABLED==='true'?writes:[])]});
 if(msg.method!=='tools/call')return error(-32601,'Method not found');
 const name=msg.params?.name,q=msg.params?.arguments?.query;
 if(!['store_summary','find_products','stock_totals',...(env.ASSISTANT_WRITE_ENABLED==='true'?writes.map(t=>t.name):[])].includes(name)||name==='find_products'&&(typeof q!=='string'||!q.trim()||q.length>120))return error(-32602,'Invalid arguments');
 try{
 const url=new URL(env.SUPABASE_URL);if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error();
 const key=env.SUPABASE_PUBLIC_KEY; if(!key||key.startsWith('sb_secret_'))throw Error();
 if(!key.startsWith('sb_publishable_')&&JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role!=='anon')throw Error();
 const auth=await fetch(url.origin+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:env.STORE_EMAIL,password:env.STORE_PASSWORD}),signal:AbortSignal.timeout(10000)});if(!auth.ok)throw Error();const {access_token}=await auth.json();if(!access_token)throw Error();
 const r=await fetch(url.origin+'/rest/v1/store_snapshot?select=revision,payload',{headers:{apikey:key,Authorization:'Bearer '+access_token},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const rows=await r.json();if(rows.length!==1)throw Error();const {revision,payload}=rows[0];const products=payload.products;
 if(writes.some(t=>t.name===name)){
 const args=msg.params.arguments||{};
 if(args.confirmed!==true||args.expected_revision!==revision)return error(-32602,'Confirmation and current revision required');
 let next;try{next=applyOperation(payload,name,args)}catch(e){return error(-32602,e.message)}
 const saved=await fetch(url.origin+'/rest/v1/rpc/save_store_snapshot',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+access_token,'Content-Type':'application/json'},body:JSON.stringify({expected_revision:revision,new_payload:next}),signal:AbortSignal.timeout(10000)});
 if(!saved.ok)return error(-32000,'Save failed or revision conflict; refresh before retrying');
 return result({content:[{type:'text',text:JSON.stringify({saved:true,revision:await saved.json(),operation_id:args.operation_id})}]});
 }
 const data=name==='stock_totals'?{revision,...stockSummary(payload)}:name==='store_summary'?{revision,products:products.length,zeroStock:products.filter(p=>p.stock!==''&&p.stock!=null&&Number(p.stock)===0).length,unknownStock:products.filter(p=>p.stock===''||p.stock==null).length}: {revision,products:products.filter(p=>[p.name,p.code,p.barcode].some(v=>String(v??'').toLowerCase().includes(q.trim().toLowerCase()))).slice(0,50).map(({id,name,code,barcode,stock,unit,price})=>({id,name,code,barcode,stock,unit,price}))};
 return result({content:[{type:'text',text:JSON.stringify(data)}]});
 }catch{return result({isError:true,content:[{type:'text',text:'Store unavailable or not synchronized.'}]})}
}

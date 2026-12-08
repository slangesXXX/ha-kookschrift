/* Brug: geeft de pagina dezelfde functies als in Claude, maar dan via je eigen server */
(()=>{
const api=async(p,o={})=>{const r=await fetch('api/'+p,o),j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.fout||'De server reageert niet.'),{code:r.status===413?'quota_exceeded':'unavailable'});return j};
const post=(p,d)=>api(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});
window.KS={blob:'foto/',pdf:'pdf/'};
let data=null,rev=0,open=0,seq=0;const L=[];
const snap=c=>({docs:Object.entries(data[c]||{}).map(([id,d])=>({id,exists:true,data:()=>d})),metadata:{fromCache:false}});
const meld=c=>L.filter(x=>x[0]===c).forEach(x=>x[1](snap(c)));
async function haal(){const voor=seq;try{const j=await api('db?rev='+rev);if(!j.db||open||voor!==seq)return;const oud=data;data=j.db;rev=j.rev;for(const c of Object.keys(data))if(!oud||JSON.stringify(oud[c])!==JSON.stringify(data[c]))meld(c)}catch{}}
setInterval(()=>{if(document.visibilityState==='visible')haal()},4000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')haal()});
const doe=async(c,id,o,d)=>{open++;seq++;try{await api('db/'+c+'/'+id,o);if(data){if(d)data[c][id]=d;else delete data[c][id];meld(c)}}finally{open--;seq++}};
const db={collection:c=>({onSnapshot(f){L.push([c,f]);if(data)f(snap(c));return()=>{}}}),doc:p=>{const[c,id]=p.split('/');return{set:d=>doe(c,id,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(d)},d),delete:()=>doe(c,id,{method:'DELETE'})}}};
const b64=b=>new Promise((ok,nee)=>{const l=new FileReader();l.onload=()=>ok(l.result.split(',')[1]);l.onerror=nee;l.readAsDataURL(b)});
async function vraag(prompt,o={},quick){const images=[];for(const b of o.images||[])images.push(await b64(b));let t;try{t=await post('claude',{prompt,images,quick})}catch{throw{code:'upstream_error'}}
  for(;;){await new Promise(ok=>setTimeout(ok,900));if(o.signal?.aborted){api('claude/'+t.id,{method:'DELETE'}).catch(()=>{});throw{code:'cancelled'}}let j;try{j=await api('claude/'+t.id)}catch{throw{code:'upstream_error'}}if(!j.klaar)continue;if(j.fout)throw{code:j.fout};o.onText?.({text:j.text,delta:j.text});return j}}
const sample=async(p,o)=>{const j=await vraag(p,o,true);return{text:j.text,truncated:!!j.kort}};
sample.json=async(p,o)=>{const j=await vraag(p+'\n\nAntwoord met alleen geldige JSON.',o,false),a=j.text.indexOf('{'),z=j.text.lastIndexOf('}');try{return JSON.parse(j.text.slice(a,z+1))}catch{throw{code:'invalid_json',text:j.text}}};
sample.limits=async()=>({images:{maxCount:8}});
const status=api('status').catch(()=>({}));const eerst=haal();
const C={db:async()=>{while(!data){await new Promise(ok=>setTimeout(ok,800));if(!data)await haal()}return db},assets:async()=>({upload:b=>api('foto',{method:'POST',body:b})}),sample:async()=>(await status).claude?sample:null,
 web:async()=>(await status).claude?{lees:async url=>(await post('pagina',{url})).tekst}:null,ha:async()=>(await status).ha?{lijst:items=>post('lijst',{items})}:null,
 downloads:async()=>({save:async({filename,data})=>{const u=URL.createObjectURL(new Blob([data],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}})};
window.claude={use:async n=>{await eerst;return C[n]?C[n]():null}};
})();

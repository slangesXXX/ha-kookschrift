// Kookschrift voor Home Assistant: kleine server zonder externe pakketten.
const http=require('http'),fs=require('fs'),path=require('path'),dns=require('dns').promises,net=require('net'),crypto=require('crypto');
const DATA=process.env.DATA_DIR||'/data',PORT=+process.env.PORT||8099,TOKEN=process.env.SUPERVISOR_TOKEN||'',HA=process.env.HA_API||'http://supervisor/core/api',AI=process.env.AI_API||'https://api.anthropic.com';
const WWW=path.join(__dirname,'www'),DBF=path.join(DATA,'kookschrift.json'),BLOB=path.join(DATA,'fotos');
fs.mkdirSync(BLOB,{recursive:true});
const COL=['recepten','boeken','boodschappen','timers','producten','instellingen'];
let db=Object.fromEntries(COL.map(c=>[c,{}]));
if(fs.existsSync(DBF)){try{db={...db,...JSON.parse(fs.readFileSync(DBF,'utf8'))}}catch(e){const k=DBF+'.kapot-'+Date.now();fs.copyFileSync(DBF,k);console.error('Database onleesbaar, kopie bewaard als',k);process.exit(1)}}
let rev=Date.now();
const bewaar=()=>{rev=Math.max(rev+1,Date.now());fs.writeFileSync(DBF+'.tmp',JSON.stringify(db));fs.renameSync(DBF+'.tmp',DBF)};
/* Aanvulling: vult alleen de voedingswaarde in bij recepten die er nog geen hebben en ruimt zichzelf daarna op */
function vulAan(){const a=db.instellingen.aanvulling;if(!a)return;for(const[id,v]of Object.entries(a.voeding||{})){const r=Object.hasOwn(db.recepten,id)&&db.recepten[id];if(r&&!r.nutri&&v&&typeof v==='object')r.nutri=v}delete db.instellingen.aanvulling;bewaar()}
vulAan();
const opties=()=>{try{return JSON.parse(fs.readFileSync(path.join(DATA,'options.json'),'utf8'))}catch{return{}}};
const ok=(r,d,c=200)=>{r.writeHead(c,{'content-type':'application/json','cache-control':'no-store'});r.end(JSON.stringify(d))};
class Fout extends Error{constructor(c,m){super(m);this.c=c}}
const lees=(q,max)=>new Promise((g,f)=>{let n=0;const b=[];q.on('data',x=>{n+=x.length;if(n>max){f(new Fout(413,'Te groot'));q.destroy()}else b.push(x)});q.on('end',()=>g(Buffer.concat(b)));q.on('error',f)});
const json=async(q,max=2e6)=>{try{return JSON.parse((await lees(q,max)).toString('utf8'))}catch(e){throw e instanceof Fout?e:new Fout(400,'Ongeldige gegevens')}};

/* Home Assistant */
async function haPost(p,body){if(!TOKEN)throw new Fout(503,'Geen verbinding met Home Assistant.');const r=await fetch(HA+p,{method:'POST',headers:{authorization:'Bearer '+TOKEN,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Fout(502,'Home Assistant gaf een fout ('+r.status+'). Controleer de instellingen.');return r.json().catch(()=>({}))}
async function naarLijst(items){const e=opties().boodschappenlijst;if(!e)throw new Fout(400,'Stel eerst een boodschappenlijst in bij de configuratie van Kookschrift.');const h=await haPost('/services/todo/get_items?return_response',{entity_id:e,status:['needs_action']});const al=new Set((h.service_response?.[e]?.items||[]).map(x=>x.summary));let nieuw=0;for(const i of items)if(!al.has(i)){await haPost('/services/todo/add_item',{entity_id:e,item:i});nieuw++}return{nieuw}}
/* De server bewaakt de timers, dus je krijgt ook een melding als de tablet slaapt */
const gemeld=new Map();
setInterval(()=>{for(const[id,t]of Object.entries(db.timers)){if(!t.end||t.end>Date.now()||gemeld.get(id)===t.end)continue;gemeld.set(id,t.end);if(Date.now()-t.end>6e4||!TOKEN)continue;
  haPost('/events/kookschrift_timer_klaar',{timer:t.label,recept:db.recepten[t.rid]?.title||''}).catch(e=>console.error(e.message));
  const m=opties().timer_melding;if(m&&/^notify\.\w+$/.test(m))haPost('/services/'+m.replace('.','/'),{title:'Kookschrift',message:t.label+' is klaar',data:{push:{'interruption-level':'time-sensitive',sound:'default'}}}).catch(e=>console.error(e.message))}
  for(const id of gemeld.keys())if(!db.timers[id])gemeld.delete(id)},1000);

/* Webpagina ophalen, alleen van het openbare internet */
const prive=ip=>{if(net.isIPv6(ip)){const l=ip.toLowerCase();if(l.startsWith('::ffff:'))return prive(l.slice(7));return!/^[23]/.test(l)}const[a,b]=ip.split('.').map(Number);return a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<128)||(a===169&&b===254)||(a===172&&b>=16&&b<32)||(a===192&&(b===168||b===0))||(a===198&&(b===18||b===19))};
/* Eerst controleren en dan precies dat adres gebruiken, zodat een naam niet tussentijds kan wisselen */
function haalEen(u,ip){return new Promise((g,f)=>{const m=u.protocol==='https:'?require('https'):http;const r=m.get(u,{lookup:(h,o,c)=>o?.all?c(null,[{address:ip,family:net.isIP(ip)}]):c(null,ip,net.isIP(ip)),headers:{'user-agent':'Mozilla/5.0 (Kookschrift, persoonlijk gebruik)','accept-language':'nl,en;q=0.8',accept:'text/html','accept-encoding':'identity'},timeout:15000},s=>{let n=0;const b=[];s.on('data',x=>{n+=x.length;if(n>5e6)r.destroy(new Error('te groot'));else b.push(x)});s.on('end',()=>g({status:s.statusCode,loc:s.headers.location,tekst:Buffer.concat(b).toString('utf8')}))});r.on('timeout',()=>r.destroy(new Error('te traag')));r.on('error',f)})}
async function pagina(url){for(let i=0;i<5;i++){let u;try{u=new URL(url)}catch{throw new Fout(400,'Dit is geen geldige link.')}if(!/^https?:$/.test(u.protocol)||u.username)throw new Fout(400,'Dit is geen geldige link.');
    let a;try{a=await dns.lookup(u.hostname.replace(/^\[|\]$/g,''),{all:true})}catch{throw new Fout(502,'Deze website bestaat niet of is niet bereikbaar.')}if(!process.env.TEST_LOKAAL&&a.some(x=>prive(x.address)))throw new Fout(400,'Adressen in je eigen netwerk zijn niet toegestaan.');
    let r;try{r=await haalEen(u,a[0].address)}catch{throw new Fout(502,'De website reageert niet.')}if(r.status>=300&&r.status<400&&r.loc){url=new URL(r.loc,u).href;continue}if(r.status!==200)throw new Fout(502,'De website laat deze pagina niet ophalen. Plak de tekst.');return naarTekst(r.tekst)}throw new Fout(502,'Deze link verwijst te vaak door.')}
const ent=s=>s.replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#0?39;|&apos;/g,"'").replace(/&#(\d+);/g,(m,n)=>+n<1114112?String.fromCodePoint(+n):'').replace(/&amp;/g,'&');
function naarTekst(h){const ld=[...h.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>/recipeIngredient/.test(s)).join('\n').slice(0,40000);const t=ent(h.replace(/<(script|style|nav|footer|noscript|svg|head)\b[\s\S]*?<\/\1>/gi,' ').replace(/<(br|p|li|h\d|div|tr)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,' ')).replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim();const uit=(ld?'Gegevens van het recept:\n'+ld+'\n\n':'')+t.slice(0,ld?12000:45000);if(uit.length<200)throw new Fout(422,'Op deze pagina staat geen leesbare tekst. Plak het recept zelf.');return uit}

/* Claude: als taak op de achtergrond, want lezen kan een minuut duren */
const taken=new Map();
function claude({prompt,images=[],quick}){const o=opties(),id=crypto.randomUUID(),c=new AbortController(),t={klaar:false,c};taken.set(id,t);setTimeout(()=>{c.abort();taken.delete(id)},6e5);
  (async()=>{const r=await fetch(AI+'/v1/messages',{method:'POST',signal:c.signal,headers:{'x-api-key':o.anthropic_api_key,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({model:o.claude_model||'claude-sonnet-5-5',max_tokens:quick?1500:12000,messages:[{role:'user',content:[...images.map(d=>({type:'image',source:{type:'base64',media_type:'image/jpeg',data:d}})),{type:'text',text:prompt}]}]})});const j=await r.json().catch(()=>({}));if(!r.ok){console.error('Claude:',r.status,j.error?.message||'');throw{code:r.status===429?'rate_limited':r.status===401?'sleutel':'upstream_error'}}t.text=(j.content||[]).filter(x=>x.type==='text').map(x=>x.text).join('');if(j.stop_reason==='max_tokens')t.kort=true})().catch(e=>{t.fout=e.code&&typeof e.code==='string'?e.code:'upstream_error'}).finally(()=>{t.klaar=true});return{id}}

const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png'};
const server=http.createServer(async(q,r)=>{try{
  const van=q.socket.remoteAddress?.replace('::ffff:','');if(!process.env.OPEN&&van!=='172.30.32.2'&&van!=='127.0.0.1')throw new Fout(403,'Open Kookschrift via Home Assistant.');
  const u=new URL(q.url,'http://x'),p=decodeURIComponent(u.pathname).replace(/^\/+/,'/'),m=q.method;let g;
  if(p==='/api/status')return ok(r,{claude:!!opties().anthropic_api_key,ha:!!TOKEN});
  if(p==='/api/db'&&m==='GET')return ok(r,+u.searchParams.get('rev')===rev?{rev}:{rev,db});
  if(g=p.match(/^\/api\/db\/(\w+)\/([\w.~:@+-]{1,200})$/)){const[,c,id]=g;if(!COL.includes(c)||/^__/.test(id))throw new Fout(400,'Onbekend');if(m==='PUT'){const d=await json(q,3e5);if(!d||typeof d!=='object'||Array.isArray(d))throw new Fout(400,'Ongeldige gegevens');db[c][id]=d;vulAan()}else if(m==='DELETE')delete db[c][id];else throw new Fout(405,'Kan niet');bewaar();return ok(r,{rev})}
  if(p==='/api/foto'&&m==='POST'){const b=await lees(q,32e6),t=b[0]===0xff&&b[1]===0xd8?'jpg':b[0]===0x89&&b[1]===0x50?'png':b.subarray(8,12).toString()==='WEBP'?'webp':null;if(!t)throw new Fout(415,'Alleen jpg, png of webp');const id=crypto.createHash('sha256').update(b).digest('hex').slice(0,32)+'.'+t;fs.writeFileSync(path.join(BLOB,id),b);return ok(r,{id})}
  if((g=p.match(/^\/foto\/([0-9a-f]{32}\.(jpg|png|webp))$/))&&m==='GET'){const f=path.join(BLOB,g[1]);if(!fs.existsSync(f))throw new Fout(404,'Niet gevonden');r.writeHead(200,{'content-type':'image/'+(g[2]==='jpg'?'jpeg':g[2]),'cache-control':'max-age=31536000, immutable'});return fs.createReadStream(f).pipe(r)}
  if(p==='/api/pagina'&&m==='POST')return ok(r,{tekst:await pagina(String((await json(q)).url))});
  if(p==='/api/lijst'&&m==='POST'){const{items}=await json(q);if(!Array.isArray(items)||items.length>300)throw new Fout(400,'Ongeldige lijst');return ok(r,await naarLijst(items.map(x=>String(x).slice(0,200))))}
  if(p==='/api/claude'&&m==='POST'){if(!opties().anthropic_api_key)throw new Fout(503,'Geen sleutel');return ok(r,claude(await json(q,6e7)))}
  if(g=p.match(/^\/api\/claude\/([\w-]{36})$/)){const t=taken.get(g[1]);if(!t)throw new Fout(404,'Taak onbekend');if(m==='DELETE'){t.c.abort();taken.delete(g[1]);return ok(r,{})}return ok(r,{klaar:t.klaar,text:t.text,kort:t.kort,fout:t.fout})}
  if(m!=='GET')throw new Fout(405,'Kan niet');
  const f=path.join(WWW,path.normalize(p==='/'?'/index.html':p));if(!f.startsWith(WWW+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())throw new Fout(404,'Niet gevonden');
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-cache'});fs.createReadStream(f).pipe(r);
}catch(e){if(!(e instanceof Fout))console.error(e);if(!r.headersSent)ok(r,{fout:e instanceof Fout?e.message:'Er ging iets mis.'},e.c||500)}});
server.listen(PORT,()=>console.log('Kookschrift draait op poort',PORT));
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>process.exit(0));

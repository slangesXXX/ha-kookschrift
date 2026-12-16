// Kookschrift voor Home Assistant: kleine server zonder externe pakketten.
const http=require('http'),https=require('https'),fs=require('fs'),path=require('path'),dns=require('dns').promises,net=require('net'),crypto=require('crypto');
const DATA=process.env.DATA_DIR||'/data',PORT=+process.env.PORT||8099,TOKEN=process.env.SUPERVISOR_TOKEN||'',HA=process.env.HA_API||'http://supervisor/core/api',AI=process.env.AI_API||'https://api.anthropic.com',GH=process.env.GH_API||'https://api.github.com',TEST=!!process.env.TEST_LOKAAL;
const WWW=path.join(__dirname,'www'),DBF=path.join(DATA,'kookschrift.json'),BLOB=path.join(DATA,'fotos'),KOPIE=path.join(DATA,'kopie');
const DAG=864e5,COL=['recepten','boeken','boodschappen','timers','producten','instellingen'];
class Fout extends Error{constructor(c,m){super(m);this.c=c}}
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);

/* ---------- Opslag ---------- */
for(const d of[BLOB,KOPIE])fs.mkdirSync(d,{recursive:true});
/* De instellingen veranderen alleen met een herstart, dus één keer lezen is genoeg */
let OPT={};try{OPT=JSON.parse(fs.readFileSync(path.join(DATA,'options.json'),'utf8'))}catch{}
/* Na het lezen van de instellingen is beheer van de container niet meer nodig: ga verder als gewone gebruiker */
function zonderRoot(){if(process.platform==='win32'||process.getuid()!==0)return;const u=1000;try{const geef=f=>{if(fs.lstatSync(f).uid!==u)fs.lchownSync(f,u,u)};geef(DATA);for(const f of fs.readdirSync(DATA))if(/^(kookschrift|delen)\.json/.test(f))geef(path.join(DATA,f));for(const d of[BLOB,KOPIE]){geef(d);for(const f of fs.readdirSync(d))geef(path.join(d,f))}process.setgroups([]);process.setgid(u);process.setuid(u)}catch(e){console.error('Draait als beheerder verder:',e.message)}}
zonderRoot();
const lees1=f=>{const j=JSON.parse(fs.readFileSync(f,'utf8'));if(!isObj(j))throw new Error('geen gegevens');return Object.fromEntries(COL.map(c=>[c,isObj(j[c])?j[c]:{}]))};
const kopieen=()=>fs.readdirSync(KOPIE).filter(f=>/^\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
let db=Object.fromEntries(COL.map(c=>[c,{}]));
if(fs.existsSync(DBF))try{db=lees1(DBF)}catch(e){
  fs.copyFileSync(DBF,DBF+'.kapot-'+Date.now());let terug=null;
  for(const f of[DBF+'.vorige',...kopieen().reverse().map(f=>path.join(KOPIE,f))])try{db=lees1(f);terug=f;break}catch{}
  if(!terug){console.error('De gegevens zijn onleesbaar en er is geen kopie. Het bestand is bewaard als kookschrift.json.kapot-…');process.exit(1)}
  console.error('De gegevens waren onleesbaar. Teruggezet uit',path.basename(terug))}
let rev=Date.now();
function schrijfDb(){const t=DBF+'.tmp',f=fs.openSync(t,'w');try{fs.writeFileSync(f,JSON.stringify(db));fs.fsyncSync(f)}finally{fs.closeSync(f)}
  if(fs.existsSync(DBF))fs.copyFileSync(DBF,DBF+'.vorige')
  fs.renameSync(t,DBF);rev=Math.max(rev+1,Date.now())}
/* Mislukt het schrijven, dan gaat ook het geheugen terug, zodat je nooit iets ziet dat niet bewaard is */
function wijzig(c,id,d){const was=Object.hasOwn(db[c],id)?db[c][id]:undefined;if(d)db[c][id]=d;else delete db[c][id];try{schrijfDb()}catch(e){if(was===undefined)delete db[c][id];else db[c][id]=was;console.error('Opslaan:',e.message);throw new Fout(e.code==='ENOSPC'?413:500,e.code==='ENOSPC'?'De opslag van Home Assistant is vol.':'Opslaan lukte niet.')}}
/* Aanvulling: vult alleen de voedingswaarde in bij recepten die er nog geen hebben en ruimt zichzelf daarna op */
function vulAan(){const a=db.instellingen.aanvulling;if(!a)return;for(const[id,v]of Object.entries(isObj(a.voeding)?a.voeding:{})){const r=Object.hasOwn(db.recepten,id)&&db.recepten[id];if(r&&!r.nutri&&isObj(v))r.nutri=v}delete db.instellingen.aanvulling;schrijfDb()}
/* Dagelijks: een kopie van de gegevens (zeven dagen), oude timers weg, en foto's die 30 dagen nergens meer bij horen */
function onderhoud(){try{
  if(Object.keys(db.recepten).length){const n=new Date().toISOString().slice(0,10)+'.json';if(!fs.existsSync(path.join(KOPIE,n)))fs.writeFileSync(path.join(KOPIE,n),JSON.stringify(db));for(const f of kopieen().slice(0,-7))fs.unlinkSync(path.join(KOPIE,f))}
  const oud=Object.entries(db.timers).filter(([,t])=>!isObj(t)||(t.end&&!(t.end>Date.now()-DAG)));if(oud.length){for(const[id]of oud)delete db.timers[id];schrijfDb()}
  const inGebruik=JSON.stringify(db)+kopieen().map(f=>fs.readFileSync(path.join(KOPIE,f),'utf8')).join('');
  for(const f of fs.readdirSync(BLOB)){const p=path.join(BLOB,f);if(/^[0-9a-f]{32}\.(jpg|png|webp)$/.test(f)&&!inGebruik.includes(f)&&Date.now()-fs.statSync(p).mtimeMs>30*DAG)fs.unlinkSync(p)}
}catch(e){console.error('Onderhoud:',e.message)}}
vulAan();onderhoud();setInterval(onderhoud,36e5);

/* ---------- Verzoeken ---------- */
const VEILIG={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'};
const INDEX=fs.readFileSync(path.join(WWW,'index.html'));
/* Alleen de eigen scripts mogen draaien en de pagina praat alleen met deze server. Dat is belangrijk, want de app deelt haar adres met Home Assistant. */
const HASH=[...INDEX.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>`'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const CSP=`default-src 'none'; script-src 'self' ${HASH}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
const ok=(r,d,c=200,x={})=>{r.writeHead(c,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...VEILIG,...x});r.end(JSON.stringify(d))};
/* Is iets te groot, dan laten we de rest weglopen, zodat de melding nog aankomt */
const lees=(q,max)=>new Promise((g,f)=>{let n=0,vol=false;const b=[];q.on('data',x=>{n+=x.length;if(vol){if(n>max*3)q.destroy();return}if(n>max){vol=true;b.length=0;f(new Fout(413,'Dit is te groot om te bewaren.'))}else b.push(x)});q.on('end',()=>{if(!vol)g(Buffer.concat(b))});q.on('error',f);q.on('aborted',()=>f(new Fout(400,'Afgebroken')))});
const json=async(q,max=2e6)=>{let d;try{d=JSON.parse((await lees(q,max)).toString('utf8'))}catch(e){throw e instanceof Fout?e:new Fout(400,'Ongeldige gegevens')}if(!isObj(d))throw new Fout(400,'Ongeldige gegevens');return d};
function stuur(r,f,kop){const s=fs.createReadStream(f);s.on('error',()=>{if(!r.headersSent)ok(r,{fout:'Niet gevonden'},404);else r.destroy()});s.once('open',()=>{r.writeHead(200,{...VEILIG,...kop});s.pipe(r)});r.on('close',()=>s.destroy())}

/* ---------- Home Assistant ---------- */
async function haPost(p,body){if(!TOKEN)throw new Fout(503,'Geen verbinding met Home Assistant.');let r;try{r=await fetch(HA+p,{method:'POST',headers:{authorization:'Bearer '+TOKEN,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})}catch{throw new Fout(502,'Home Assistant reageert niet.')}if(!r.ok)throw new Fout(502,'Home Assistant gaf een fout ('+r.status+'). Controleer de instellingen.');return r.json().catch(()=>({}))}
async function naarLijst(items){const e=OPT.boodschappenlijst;if(!/^todo\.\w+$/.test(e||''))throw new Fout(400,'Stel eerst een boodschappenlijst in bij de configuratie van Kookschrift.');const h=await haPost('/services/todo/get_items?return_response',{entity_id:e,status:['needs_action']});const al=new Set((h.service_response?.[e]?.items||[]).map(x=>x.summary));let nieuw=0;for(const i of items)if(i.trim()&&!al.has(i)){await haPost('/services/todo/add_item',{entity_id:e,item:i});al.add(i);nieuw++}return{nieuw}}
/* De server bewaakt de timers, dus je krijgt ook een melding als de tablet slaapt */
const gemeld=new Map();
setInterval(()=>{const nu=Date.now();for(const[id,t]of Object.entries(db.timers)){if(!isObj(t)||!(t.end>0)||t.end>nu||gemeld.get(id)===t.end)continue;gemeld.set(id,t.end);if(nu-t.end>6e4||!TOKEN)continue;
  const naam=String(t.label||'Timer').slice(0,120),r=Object.hasOwn(db.recepten,t.rid||'')?String(db.recepten[t.rid].title||''):'';
  haPost('/events/kookschrift_timer_klaar',{timer:naam,recept:r}).catch(e=>console.error('Timer:',e.message));
  const m=OPT.timer_melding;if(m&&/^notify\.\w+$/.test(m))haPost('/services/'+m.replace('.','/'),{title:'Kookschrift',message:naam+' is klaar',data:{push:{'interruption-level':'time-sensitive',sound:'default'}}}).catch(e=>console.error('Melding:',e.message))}
  for(const id of gemeld.keys())if(!db.timers[id])gemeld.delete(id)},1000);

/* ---------- Webpagina ophalen, alleen van het openbare internet ---------- */
/* Alleen IPv4: apparaten in huis hebben vaak een gewoon openbaar IPv6-adres, dus daaraan zie je niet of iets van jezelf is */
const prive=ip=>{if(!net.isIPv4(ip))return true;const[a,b,c]=ip.split('.').map(Number);return a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<128)||(a===169&&b===254)||(a===172&&b>=16&&b<32)||(a===192&&(b===168||(b===0&&(c===0||c===2))||(b===88&&c===99)))||(a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113)};
/* Eerst controleren en dan precies dat adres gebruiken, zodat een naam niet tussentijds kan wisselen */
function haalEen(u,ip,stop){return new Promise((g,f)=>{const r=(u.protocol==='https:'?https:http).get(u,{agent:false,signal:stop,lookup:(h,o,c)=>o?.all?c(null,[{address:ip,family:4}]):c(null,ip,4),headers:{'user-agent':'Mozilla/5.0 (Kookschrift, persoonlijk gebruik)','accept-language':'nl,en;q=0.8',accept:'text/html,application/xhtml+xml','accept-encoding':'identity'},timeout:12000},s=>{const uit={status:s.statusCode,loc:s.headers.location,soort:String(s.headers['content-type']||'')};if(uit.status!==200){r.destroy();return g(uit)}let n=0;const b=[];s.on('data',x=>{n+=x.length;if(n>5e6)r.destroy(new Error('te groot'));else b.push(x)});s.on('error',f);s.on('end',()=>g({...uit,ruw:Buffer.concat(b)}))});r.on('timeout',()=>r.destroy(new Error('te traag')));r.on('error',f)})}
function tekens(b,soort){const m=(soort.match(/charset=["']?([\w-]+)/i)||b.subarray(0,3000).toString('latin1').match(/<meta[^>]{0,200}charset=["']?([\w-]+)/i)||[])[1]||'utf-8';try{return new TextDecoder(m).decode(b)}catch{return b.toString('utf8')}}
async function pagina(url){const stop=AbortSignal.timeout(25000);for(let i=0;i<5;i++){let u;try{u=new URL(url)}catch{throw new Fout(400,'Dit is geen geldige link.')}if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw new Fout(400,'Dit is geen geldige link.');
    const naam=u.hostname.replace(/^\[|\]$/g,'');if(!TEST&&(u.port||net.isIPv6(naam)))throw new Fout(400,'Adressen in je eigen netwerk zijn niet toegestaan.');
    let a;try{a=await dns.lookup(naam,{all:true,family:4})}catch{throw new Fout(502,'Deze website bestaat niet of is niet bereikbaar.')}if(!a.length||(!TEST||u.port!=='9556'&&u.port!=='9555')&&a.some(x=>prive(x.address)))throw new Fout(400,'Adressen in je eigen netwerk zijn niet toegestaan.');
    let r;try{r=await haalEen(u,a[0].address,stop)}catch{throw new Fout(502,'De website reageert niet.')}if(r.status>=300&&r.status<400&&r.loc){try{url=new URL(r.loc,u).href}catch{throw new Fout(502,'De website reageert niet.')}continue}if(r.status!==200)throw new Fout(502,'De website laat deze pagina niet ophalen. Plak de tekst.');if(r.soort&&!/html|text\/plain|xml/i.test(r.soort))throw new Fout(415,'Dit is geen webpagina. Sla het bestand op en kies Bestand.');return naarTekst(tekens(r.ruw,r.soort))}throw new Fout(502,'Deze link verwijst te vaak door.')}
const ENT={nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'",amp:'&',deg:'°',frac12:'½',frac14:'¼',frac34:'¾',eacute:'é',egrave:'è',ecirc:'ê',euml:'ë',agrave:'à',aacute:'á',acirc:'â',auml:'ä',iuml:'ï',icirc:'î',iacute:'í',ouml:'ö',oacute:'ó',ocirc:'ô',uuml:'ü',uacute:'ú',ucirc:'û',ccedil:'ç',ntilde:'ñ',szlig:'ß',ndash:'–',mdash:'–',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',hellip:'…',times:'×',bull:'•',euro:'€'};
const ent=s=>s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}\d{0,2}));/gi,(m,d,x,n)=>{if(n)return ENT[n]??ENT[n.toLowerCase()]??m;const c=d?+d:parseInt(x,16);return c>31&&c<0x110000&&!(c>=0xd800&&c<0xe000)?String.fromCodePoint(c):' '});
/* Eén keer van voor naar achter lopen, zonder zoekpatronen die bij een kwaadaardige pagina eindeloos blijven rekenen */
function naarTekst(h){const laag=h.toLowerCase(),weg=new Set(['script','style','nav','footer','noscript','svg','head','template']),regel=/^(br|p|li|h\d|div|tr|section|article)$/,uit=[],ld=[],op=new Set();let i=0,n=0;
  while(i<h.length&&n<4e5){const a=h.indexOf('<',i);if(a<0){uit.push(h.slice(i));break}if(a>i){uit.push(h.slice(i,a));n+=a-i}
    if(h.startsWith('<!--',a)){const e=h.indexOf('-->',a+4);if(e<0)break;i=e+3;continue}
    const e=h.indexOf('>',a);if(e<0)break;const t=(laag.slice(a+1,Math.min(e,a+20)).match(/^[a-z][a-z0-9]*/)||[''])[0];i=e+1;
    if(weg.has(t)&&!op.has(t)){if(t==='head'){/* in de kop kunnen receptgegevens staan */const z=laag.indexOf('</head',i),k=h.slice(i,z<0?i:z);for(const s of k.split(/<script/i).slice(1)){const p=s.indexOf('>');if(p>0&&/ld\+json/i.test(s.slice(0,Math.min(p,300))))ld.push(s.slice(p+1).split(/<\/script/i)[0])}if(z<0){op.add(t);continue}i=z;continue}
      const z=laag.indexOf('</'+t,i);if(z<0){op.add(t);continue}if(t==='script'&&/ld\+json/.test(laag.slice(a,Math.min(e,a+300))))ld.push(h.slice(i,z));i=z;continue}
    uit.push(regel.test(t)?'\n':' ')}
  const tekst=ent(uit.join('')).split(/[\r\n]+/).map(x=>x.replace(/[ \t ]+/g,' ').trim()).filter(Boolean).join('\n'),rec=ld.filter(s=>s.includes('recipeIngredient')).join('\n').slice(0,40000);
  const res=(rec?'Gegevens van het recept:\n'+rec+'\n\n':'')+tekst.slice(0,rec?12000:45000);if(res.length<200)throw new Fout(422,'Op deze pagina staat geen leesbare tekst. Plak het recept zelf.');return res}

/* ---------- Claude: als taak op de achtergrond, want lezen kan een minuut duren ---------- */
const taken=new Map();let logT=[];
function claude({prompt,images=[],quick}){
  if(!OPT.anthropic_api_key)throw new Fout(503,'Geen sleutel');
  if(typeof prompt!=='string'||!prompt||prompt.length>2e5||!Array.isArray(images)||images.length>8||images.some(x=>typeof x!=='string'||!/^[A-Za-z0-9+/]+=*$/.test(x.slice(0,200))))throw new Fout(400,'Ongeldige gegevens');
  if([...taken.values()].filter(t=>!t.klaar).length>=3)throw new Fout(429,'Claude is nog bezig met je vorige vragen.');
  const id=crypto.randomUUID(),c=new AbortController(),t={klaar:false,c};taken.set(id,t);setTimeout(()=>{c.abort();taken.delete(id)},6e5).unref();
  (async()=>{const r=await fetch(AI+'/v1/messages',{method:'POST',signal:c.signal,headers:{'x-api-key':OPT.anthropic_api_key,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({model:OPT.claude_model||'claude-sonnet-5-5',max_tokens:quick?1500:12000,messages:[{role:'user',content:[...images.map(d=>({type:'image',source:{type:'base64',media_type:'image/jpeg',data:d}})),{type:'text',text:prompt}]}]})});const j=await r.json().catch(()=>({}));if(!r.ok){console.error('Claude:',r.status,String(j.error?.message||'').slice(0,300));throw{code:r.status===429?'rate_limited':r.status===401||r.status===403?'sleutel':'upstream_error'}}t.text=(j.content||[]).filter(x=>x.type==='text').map(x=>x.text).join('');if(j.stop_reason==='max_tokens')t.kort=true})().catch(e=>{t.fout=typeof e?.code==='string'&&/^(rate_limited|sleutel)$/.test(e.code)?e.code:'upstream_error'}).finally(()=>{t.klaar=true});return{id}}

/* ---------- Delen: versleuteld op een aparte GitHub-pagina, de sleutel staat alleen in de link ---------- */
const DELF=path.join(DATA,'delen.json'),LEES=path.join(__dirname,'lezen.html'),REPO=String(OPT.deel_repo||'').trim().replace(/^https:\/\/github\.com\//i,'').replace(/(\.git)?\/?$/,''),GHT=String(OPT.github_token||'').trim();
const deelKan=/^[\w-]{1,39}\/[\w.-]{1,100}$/.test(REPO)&&!!GHT;
let delen={};try{const j=JSON.parse(fs.readFileSync(DELF,'utf8'));if(isObj(j))delen=j}catch{}
const bewaarDelen=()=>{fs.writeFileSync(DELF+'.tmp',JSON.stringify(delen),{mode:0o600});fs.renameSync(DELF+'.tmp',DELF)};
/* Het versienummer achter de link zorgt dat niemand een oude, bewaarde pagina te zien krijgt */
const LEESV=blobSha0(fs.readFileSync(LEES));function blobSha0(b){return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')}
const deelAdres=()=>{if(process.env.DEEL_URL)return process.env.DEEL_URL;const[o,n]=REPO.split('/'),h=o.toLowerCase()+'.github.io';return'https://'+h+'/'+(n.toLowerCase()===h?'':n+'/')};
const GHF={401:'De GitHub-sleutel klopt niet of is verlopen. Vul een nieuwe in bij de configuratie van Kookschrift.',403:'De GitHub-sleutel mag niet schrijven. Geef hem bij Contents de toegang Read and write.',404:'De GitHub-repository voor delen is niet gevonden. Controleer de naam, en of de sleutel er toegang toe heeft.'};
async function gh(m,p,b){let r;try{r=await fetch(GH+'/repos/'+REPO+p,{method:m,headers:{authorization:'Bearer '+GHT,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28','user-agent':'kookschrift',...(b?{'content-type':'application/json'}:{})},body:b?JSON.stringify(b):undefined,signal:AbortSignal.timeout(60000)})}catch{throw new Fout(502,'GitHub is niet bereikbaar. Probeer het later opnieuw.')}return{s:r.status,j:await r.json().catch(()=>({}))}}
const ghFout=x=>{console.error('GitHub:',x.s,String(x.j.message||'').slice(0,200));return new Fout(502,GHF[x.s]||'GitHub gaf een fout ('+x.s+'). Probeer het later opnieuw.')};
const blobSha=blobSha0;
/* GitHub doet er de eerste keer tot tien minuten over om de pagina te tonen. Daarom kijken we zelf of hij er echt staat. */
let live=false,keek=0;async function isLive(){if(live||Date.now()-keek<2500)return live;keek=Date.now();try{const x=await fetch(deelAdres()+'?v='+LEESV.slice(0,8)+'&t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(8000)});live=x.ok&&blobSha(Buffer.from(await x.arrayBuffer()))===LEESV}catch{}return live}
async function ghZet(p,b){for(let i=0;i<3;i++){const n=await gh('GET','/contents/'+p);if(n.s===200&&n.j.sha===blobSha(b))return;if(n.s!==200&&n.s!==404)throw ghFout(n);const x=await gh('PUT','/contents/'+p,{message:'Bijgewerkt',content:b.toString('base64'),...(n.s===200?{sha:n.j.sha}:{})});if(x.s===200||x.s===201)return;if(x.s!==409&&x.s!==422)throw ghFout(x);await new Promise(ok=>setTimeout(ok,700))}throw new Fout(502,'GitHub was bezig. Probeer het opnieuw.')}
async function ghWeg(p){const n=await gh('GET','/contents/'+p);if(n.s===404)return;if(n.s!==200)throw ghFout(n);const x=await gh('DELETE','/contents/'+p,{message:'Niet meer gedeeld',sha:n.j.sha});if(x.s!==200&&x.s!==404)throw ghFout(x)}
/* Het pad telt mee in de versleuteling, dus bestanden zijn niet onderling te verwisselen */
const slot=(b,k,naam)=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',Buffer.from(k,'base64url'),iv);c.setAAD(Buffer.from(naam));return Buffer.concat([iv,c.update(b),c.final(),c.getAuthTag()])};
/* Alleen het recept zelf gaat mee. Notities, sterren, wanneer je kookte en foto's van het origineel blijven thuis. */
const FOTO=/^[0-9a-f]{32}\.(jpg|png|webp)$/,WEL=['title','desc','servings','unit','level','source','url','color','books','tags','tools','scene','created','ings','nutri'];
function schoon(r){const o={};for(const k of WEL)if(r[k]!==undefined)o[k]=r[k];o.photos=(Array.isArray(r.photos)?r.photos:[]).filter(f=>FOTO.test(f));o.steps=(Array.isArray(r.steps)?r.steps:[]).filter(isObj).map(s=>({...s,photos:(Array.isArray(s.photos)?s.photos:[]).filter(f=>FOTO.test(f))}));return o}
function inhoud(d){const e=Object.entries(db.recepten).filter(([id,r])=>isObj(r)&&(d.soort==='alles'||(d.soort==='recept'?id===d.ref:Array.isArray(r.books)&&r.books.includes(d.ref)))).map(([id,r])=>[id,schoon(r)]);if(!e.length)return null;const weg=isObj(db.instellingen.app?.weg)?db.instellingen.app.weg:{};return{kookschrift:1,soort:d.soort,ref:d.ref,titel:d.titel,recepten:Object.fromEntries(e),boeken:d.soort==='recept'?{}:db.boeken,weg:Object.fromEntries(Object.keys(weg).filter(k=>k.startsWith('boek-')).map(k=>[k,true]))}}
async function stuurDeel(id){const d=delen[id],i=inhoud(d);if(!i)return false;const tekst=JSON.stringify(i),h=crypto.createHash('sha256').update(tekst).digest('hex');if(h===d.hash)return true;
  const fotos=[...new Set(Object.values(i.recepten).flatMap(r=>[...r.photos,...r.steps.flatMap(s=>s.photos)]))];d.fotos=isObj(d.fotos)?d.fotos:{};
  for(const f of fotos)if(!d.fotos[f]&&fs.existsSync(path.join(BLOB,f))){const n='d/'+id+'-'+f.slice(0,32)+'.bin';await ghZet(n,slot(fs.readFileSync(path.join(BLOB,f)),d.sleutel,n));d.fotos[f]=1;bewaarDelen()}
  const n='d/'+id+'.bin';await ghZet(n,slot(Buffer.from(tekst),d.sleutel,n));d.hash=h;d.bij=Date.now();delete d.fout;
  for(const f of Object.keys(d.fotos))if(!fotos.includes(f)){await ghWeg('d/'+id+'-'+f.slice(0,32)+'.bin');delete d.fotos[f]}
  bewaarDelen();return true}
async function stopDeel(id){const d=delen[id];if(!d)return;await ghWeg('d/'+id+'.bin');for(const f of Object.keys(isObj(d.fotos)?d.fotos:{}))await ghWeg('d/'+id+'-'+f.slice(0,32)+'.bin');delete delen[id];bewaarDelen()}
let paginaOk=false;async function zetPagina(){if(paginaOk)return;const a=await gh('GET','/contents/repository.yaml');if(a.s===200)throw new Fout(400,'Gebruik voor delen een aparte repository, niet die van de app zelf.');if(a.s!==404)throw ghFout(a);const i=await gh('GET','');if(i.s!==200)throw ghFout(i);await ghZet('index.html',fs.readFileSync(LEES));await ghZet('.nojekyll',Buffer.from('\n'));await ghZet('robots.txt',Buffer.from('User-agent: *\nDisallow: /\n'));paginaOk=true}
/* Eén voor één, want GitHub weigert wijzigingen die tegelijk komen */
let ghRij=Promise.resolve();const opBeurt=f=>{const p=ghRij.then(f);ghRij=p.catch(()=>{});return p};
const deelUit=([id,d])=>({id,soort:d.soort,ref:d.ref,titel:d.titel,url:deelAdres()+'?v='+LEESV.slice(0,8)+'#'+id+'.'+d.sleutel,live,bij:d.bij||0,fout:d.fout||''});
function deelNieuw({soort,ref,titel}){if(!deelKan)throw new Fout(503,'Delen is nog niet ingesteld.');if(!['recept','boek','alles'].includes(soort)||typeof ref!=='string'||ref.length>200||(soort==='alles')!==(ref===''))throw new Fout(400,'Ongeldige gegevens');
  return opBeurt(async()=>{await zetPagina();let e=Object.entries(delen).find(([,d])=>d.soort===soort&&d.ref===ref);const nieuw=!e;if(nieuw){const d={soort,ref,titel:String(titel||'Kookschrift').slice(0,200),sleutel:crypto.randomBytes(32).toString('base64url'),sinds:Date.now()};if(!inhoud(d))throw new Fout(404,'Hier staan nog geen eigen recepten in om te delen.');const id=crypto.randomBytes(10).toString('hex');delen[id]=d;bewaarDelen();e=[id,d]}
    await stuurDeel(e[0]);await isLive();return deelUit(e)})}
/* Wat je deelt blijft vanzelf bij: elk kwartier gaat alleen mee wat veranderd is */
function ververs(){if(!deelKan||!Object.keys(delen).length)return;opBeurt(async()=>{await zetPagina();for(const id of Object.keys(delen)){try{if(!inhoud(delen[id])){await stopDeel(id);continue}await stuurDeel(id)}catch(e){if(delen[id]){delen[id].fout=e.message;bewaarDelen()}}}}).catch(e=>{for(const d of Object.values(delen))d.fout=e.message})}
setTimeout(ververs,20000);setInterval(ververs,+process.env.DEEL_MS||9e5);

/* ---------- Server ---------- */
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer(async(q,r)=>{try{
  /* Home Assistant regelt het inloggen en stuurt alles door vanaf dit ene adres */
  const van=q.socket.remoteAddress?.replace('::ffff:','');if(van!=='172.30.32.2'&&van!=='127.0.0.1')throw new Fout(403,'Open Kookschrift via Home Assistant.');
  const m=q.method,lezen=m==='GET'||m==='HEAD',vreemd=q.headers['sec-fetch-site'];if(!lezen&&vreemd&&vreemd!=='same-origin'&&vreemd!=='none')throw new Fout(403,'Niet toegestaan vanaf een andere website.');
  let u,p,g;try{u=new URL('http://x/'+q.url.replace(/^\/+/,''));p=decodeURIComponent(u.pathname)}catch{throw new Fout(400,'Ongeldig adres')}if(/[\0\\]/.test(p))throw new Fout(400,'Ongeldig adres');
  if(p==='/api/status'){if(!lezen)throw new Fout(405,'Kan niet');return ok(r,{claude:!!OPT.anthropic_api_key,ha:!!TOKEN})}
  if(p==='/api/db'&&lezen)return ok(r,+u.searchParams.get('rev')===rev?{rev}:{rev,db});
  if(g=p.match(/^\/api\/db\/([a-z]+)\/([\w.~:@+-]{1,200})$/)){const[,c,id]=g;if(!COL.includes(c)||/^__|^\.+$/.test(id))throw new Fout(400,'Onbekend');if(m==='PUT'){wijzig(c,id,await json(q,3e5));vulAan()}else if(m==='DELETE')wijzig(c,id,null);else throw new Fout(405,'Kan niet');return ok(r,{rev})}
  if(p==='/api/foto'&&m==='POST'){const b=await lees(q,32e6),t=b[0]===0xff&&b[1]===0xd8?'jpg':b[0]===0x89&&b[1]===0x50?'png':b.subarray(0,4).toString('latin1')==='RIFF'&&b.subarray(8,12).toString('latin1')==='WEBP'?'webp':null;if(!t)throw new Fout(415,'Alleen jpg, png of webp');const id=crypto.createHash('sha256').update(b).digest('hex').slice(0,32)+'.'+t,f=path.join(BLOB,id);try{fs.writeFileSync(f+'.tmp',b);fs.renameSync(f+'.tmp',f)}catch(e){throw new Fout(e.code==='ENOSPC'?413:500,e.code==='ENOSPC'?'De opslag van Home Assistant is vol.':'Opslaan lukte niet.')}return ok(r,{id})}
  if((g=p.match(/^\/foto\/([0-9a-f]{32}\.(jpg|png|webp))$/))&&lezen)return stuur(r,path.join(BLOB,g[1]),{'content-type':'image/'+(g[2]==='jpg'?'jpeg':g[2]),'cache-control':'private, max-age=31536000, immutable','content-security-policy':"default-src 'none'"});
  if(p==='/api/pagina'&&m==='POST')return ok(r,{tekst:await pagina(String((await json(q)).url))});
  if(p==='/api/lijst'&&m==='POST'){const{items}=await json(q);if(!Array.isArray(items)||items.length>300)throw new Fout(400,'Ongeldige lijst');return ok(r,await naarLijst(items.map(x=>String(x).slice(0,200))))}
  if(p==='/api/claude'&&m==='POST')return ok(r,claude(await json(q,6e7)));
  if(g=p.match(/^\/api\/claude\/([\w-]{36})$/)){const t=taken.get(g[1]);if(!t)throw new Fout(404,'Taak onbekend');if(m==='DELETE'){t.c.abort();taken.delete(g[1]);return ok(r,{})}return ok(r,{klaar:t.klaar,text:t.text,kort:t.kort,fout:t.fout})}
  /* Meldingen van apparaten, zodat fouten op bijvoorbeeld een oude iPad in het logboek van de app staan */
  if(p==='/api/log'&&m==='POST'){const j=await json(q,4000),nu=Date.now();logT=logT.filter(t=>nu-t<6e4);if(logT.length<30){logT.push(nu);console.log('Apparaat:',String(j.t).replace(/[^\x20-\x7e\u00a0-\u024f]/g,' ').slice(0,600),'|',String(j.ua).replace(/[^\x20-\x7e]/g,' ').slice(0,200))}return ok(r,{})}
  if(p==='/api/deel'&&lezen){if(deelKan&&Object.keys(delen).length)await isLive();return ok(r,{kan:deelKan,items:Object.entries(delen).map(deelUit)})}
  if(p==='/api/deel'&&m==='POST')return ok(r,await deelNieuw(await json(q)));
  if((g=p.match(/^\/api\/deel\/([0-9a-f]{20})$/))&&m==='DELETE'){if(!Object.hasOwn(delen,g[1]))throw new Fout(404,'Dit wordt al niet meer gedeeld.');await opBeurt(()=>stopDeel(g[1]));return ok(r,{})}
  if(!lezen)throw new Fout(405,'Kan niet');
  if(p==='/'||p==='/index.html'){r.writeHead(200,{'content-type':MIME['.html'],'cache-control':'no-cache','content-security-policy':CSP,...VEILIG});return r.end(INDEX)}
  const f=path.join(WWW,path.normalize(p));if(!f.startsWith(WWW+path.sep)||!MIME[path.extname(f)]||!fs.existsSync(f)||!fs.statSync(f).isFile())throw new Fout(404,'Niet gevonden');
  stuur(r,f,{'content-type':MIME[path.extname(f)],'cache-control':'no-cache'});
}catch(e){if(!(e instanceof Fout))console.error(e);if(!r.headersSent)ok(r,{fout:e instanceof Fout?e.message:'Er ging iets mis.'},e instanceof Fout?e.c:500,e.c===413?{connection:'close'}:{})}});
server.listen(PORT,()=>console.log('Kookschrift draait op poort',PORT));
process.on('unhandledRejection',e=>console.error('Onverwacht:',e?.message||e));
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>process.exit(0));

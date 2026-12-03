/* Verbinding met de eigen database (Supabase): inloggen met een e-maillink, gegevens ophalen en opslaan.
   Biedt dezelfde bouwstenen als de Claude-versie (db, user, assets), zodat app.js gelijk kan blijven.
   De sleutel hieronder is de publieke sleutel: die mag in de browser staan. Wat iemand mag zien of wijzigen
   wordt in de database zelf afgedwongen, per profiel en per weekend. */
(function(){
const SB_URL='https://ywjsohqenoqiksrkfoyy.supabase.co',SB_KEY='sb_publishable_AmIVaUO72LjgwlwY-W5gRg_34abBj27';
window.BLOB_BASE=SB_URL+'/storage/v1/object/public/fotos/';
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
const clone=o=>o===undefined?undefined:JSON.parse(JSON.stringify(o));
function merge(t,p){for(const k in p){const v=p[k];if(v&&typeof v==='object'&&!Array.isArray(v)){if(!t[k]||typeof t[k]!=='object'||Array.isArray(t[k]))t[k]={};merge(t[k],v)}else t[k]=v}return t}
const fail=e=>{const c=e&&(e.code||e.status);return{code:c==='42501'||c===401||c===403?'permission_denied':c==='P0002'?'not_found':'failed',message:(e&&e.message)||''}};

let email='',docs=new Map(),shadows=[],people=[],loaded=false,loading=null,again=false;
const subs=new Set();
const notify=()=>{for(const f of subs){try{f()}catch(e){console.error(e)}}};
async function load(){if(loading){again=true;return loading}
 loading=(async()=>{try{
   const [d,p,o]=await Promise.all([sb.from('docs').select('path,data,version'),sb.from('profiles').select('email,name,role,events,super'),sb.rpc('others_feed')]);
   if(d.error)throw d.error;
   const m=new Map();for(const r of d.data)m.set(r.path,r.data||{});docs=m;
   people=p.error?[]:p.data;shadows=o.error||!Array.isArray(o.data)?[]:o.data;loaded=true;notify()}
  catch(e){console.error('laden mislukt',e)}
  finally{loading=null;if(again){again=false;load()}}})();
 return loading}
let rt;const soon=()=>{clearTimeout(rt);rt=setTimeout(load,200)};

const snap=path=>({exists:docs.has(path),id:path.split('/').pop(),data:()=>clone(docs.get(path)),metadata:{fromCache:false}});
function docRef(path){return{
 get:async()=>{const r=await sb.from('docs').select('data').eq('path',path).maybeSingle();if(r.error)throw fail(r.error);if(r.data)docs.set(path,r.data.data||{});else docs.delete(path);return snap(path)},
 set:async d=>{const data=clone(d),had=docs.has(path),old=docs.get(path);docs.set(path,data);notify();
  let r=await sb.from('docs').update({data,updated_at:new Date().toISOString()}).eq('path',path).select('path');
  if(!r.error&&!r.data.length)r=await sb.from('docs').insert({path,data}).select('path');
  if(r.error||!r.data.length){if(had)docs.set(path,old);else docs.delete(path);notify();soon();throw fail(r.error||{code:'42501'})}},
 update:async patch=>{if(!docs.has(path))throw{code:'not_found'};const old=clone(docs.get(path));merge(docs.get(path),clone(patch));notify();
  const r=await sb.rpc('doc_merge',{p:path,patch});if(r.error){docs.set(path,old);notify();soon();throw fail(r.error)}},
 delete:async()=>{const r=await sb.from('docs').delete().eq('path',path).select('path');if(r.error)throw fail(r.error);if(!r.data.length)throw{code:'permission_denied'};docs.delete(path);notify()},
 onSnapshot:(cb)=>{const f=()=>{if(loaded)cb(snap(path))};subs.add(f);f();return()=>subs.delete(f)}}}
const roleDoc=r=>({id:r.email,exists:true,data:()=>({role:r.role,events:r.events||[],name:r.name||'',super:!!r.super})});
function roleRef(id){id=String(id).toLowerCase();return{
 set:async d=>{const cur=people.find(x=>x.email===id)||{};const row={email:id,role:d.role,events:d.events||[],name:d.name||'',super:d.role==='beheerder'&&(d.super!==undefined?!!d.super:!!cur.super)};const r=await sb.from('profiles').upsert(row).select('email');if(r.error||!r.data.length)throw fail(r.error||{code:'42501'});
  people=people.filter(x=>x.email!==id).concat(row);notify()},
 delete:async()=>{const r=await sb.from('profiles').delete().eq('email',id).select('email');if(r.error)throw fail(r.error);people=people.filter(x=>x.email!==id);notify()}}}
const db={
 doc:docRef,
 collection:name=>name==='roles'?{doc:roleRef,onSnapshot:cb=>{const f=()=>{if(loaded)cb({docs:people.map(roleDoc),metadata:{fromCache:false}})};subs.add(f);f()}}
  :{doc:id=>docRef(name+'/'+id),onSnapshot:cb=>{const f=()=>{if(!loaded)return;const out=[];for(const p of docs.keys())if(p.startsWith(name+'/')&&p.split('/').length===2)out.push(snap(p));
     if(name==='projects')for(const s of shadows)if(s&&s.id&&!docs.has('projects/'+s.id))out.push({id:s.id,exists:true,data:()=>clone(s)});
     cb({docs:out,metadata:{fromCache:false}})};subs.add(f);f()}},
 closeEvent:async(pid,lines,date)=>{const r=await sb.rpc('close_event',{pid,lines,closed_at:date});if(r.error)throw fail(r.error);await load()}};
const user={me:async()=>({id:email,name:(people.find(p=>p.email===email)||{}).name||'',isOwner:false,canEdit:false}),profiles:async()=>({}),search:async()=>[]};
const assets={
 upload:async(blob,o)=>{const id=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9]/g,'').slice(0,40);
  const r=await sb.storage.from('fotos').upload(id,blob,{contentType:(o&&o.type)||blob.type||'application/octet-stream',cacheControl:'31536000'});
  if(r.error)throw{code:/size|large/i.test(r.error.message||'')?'too_large':'failed'};return{id,url:window.BLOB_BASE+id}},
 delete:async id=>{await sb.storage.from('fotos').remove([id])}};

/* ---- inloggen ----
   Vrijwilligers: e-mailadres invullen en verder, zonder bevestigingsmail. Ze kiezen zelf hun weekend en zien daarna alleen dat weekend.
   Beheerders: altijd via een inloglink in de mail. De database geeft beheerdersrechten alleen aan een sessie die zo is bevestigd. */
let ready;const whenReady=new Promise(r=>{ready=r});
window.claude={use:k=>whenReady.then(()=>({db,user,assets})[k]||null)};
const box=()=>$('#login'),pwOf=em=>'mv-2026:'+em,fmt=d=>d?new Date(d+'T12:00').toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric'}):'';
const lab='display:grid;gap:2px;font-size:14px;color:var(--mute);align-self:stretch;max-width:420px';
async function sendLink(em){const r=await sb.auth.signInWithOtp({email:em,options:{emailRedirectTo:location.origin+location.pathname,shouldCreateUser:true}});
 if(r.error){showLogin(/rate|limit/i.test(r.error.message||'')?'Er zijn net te veel inlogmails verstuurd. Probeer het over een paar minuten opnieuw.':'De inlogmail kon niet worden verstuurd. Controleer het adres en probeer het opnieuw.');return}
 box().innerHTML=`<div class="gate"><h2>Kijk in je mail</h2><p>Er is een inloglink gestuurd naar ${esc(em)}. Open de link op dit apparaat. Geen mail gezien? Kijk ook bij ongewenste mail.</p><button class="btn" id="lagain">Terug</button></div>`;
 $('#lagain').addEventListener('click',()=>showLogin())}
function showLogin(msg){$('#note').textContent='';$('#out').hidden=true;
 box().innerHTML=`<form class="gate" id="lf"><h2>Aanmelden</h2><p>Vul je e-mailadres in. Ben je hier voor het eerst, vul dan ook je naam in; daarna kies je je weekend.</p>
  <label style="${lab}">E-mailadres<input class="inp" id="lem" type="email" required autocomplete="email" style="color:var(--ink)"></label>
  <label style="${lab}">Naam<input class="inp" id="lnm" autocomplete="name" style="color:var(--ink)"></label>
  <button class="btn pri" type="submit">Verder</button><button class="btn" type="button" id="llink">Ik ben beheerder: stuur mij een inloglink</button>${msg?`<div class="note" style="margin:0">${esc(msg)}</div>`:''}</form>`;
 const em=()=>$('#lem').value.trim().toLowerCase(),okMail=()=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em());
 $('#llink').addEventListener('click',()=>{if(!okMail()){$('#lem').focus();return}sendLink(em())});
 $('#lf').addEventListener('submit',async e=>{e.preventDefault();if(!okMail())return;const mail=em(),name=$('#lnm').value.trim(),btn=e.target.querySelector('button[type=submit]');btn.disabled=true;btn.textContent='Bezig…';
  try{sessionStorage.setItem('mv-naam',name)}catch(x){}
  let r=await sb.auth.signInWithPassword({email:mail,password:pwOf(mail)});
  if(r.error||!r.data||!r.data.session){r=await sb.auth.signUp({email:mail,password:pwOf(mail),options:{data:{name}}});
   const known=r.error&&/already|registered|exists/i.test(r.error.message||'');
   if(r.error&&!known){showLogin(/rate|limit/i.test(r.error.message||'')?'Het is even te druk. Probeer het over een paar minuten opnieuw.':'Aanmelden lukt nu niet. Controleer het adres en probeer het opnieuw.');return}
   if(known||!r.data||!r.data.session){box().innerHTML=`<div class="gate"><h2>Dit adres logt in met een inloglink</h2><p>${esc(mail)} is al bekend als adres dat via de mail inlogt, bijvoorbeeld van een beheerder.</p><button class="btn pri" id="lsend">Stuur mij de inloglink</button><button class="btn" id="lagain">Ander e-mailadres</button></div>`;
    $('#lsend').addEventListener('click',()=>sendLink(mail));$('#lagain').addEventListener('click',()=>showLogin());return}}
  start(r.data.session)})}
const logout=async()=>{await sb.auth.signOut();location.hash='';location.reload()};
async function chooseWeekend(){const r=await sb.rpc('open_events'),evs=!r.error&&Array.isArray(r.data)?r.data:[];
 if(!evs.length){box().innerHTML=`<div class="gate"><h2>Er staat nog geen weekend klaar</h2><p>Zodra er een weekend is aangemaakt, kun je het hier kiezen. Probeer het later opnieuw of vraag het na bij kantoor.</p></div>`;return new Promise(()=>{})}
 return new Promise(done=>{const draw=msg=>{box().innerHTML=`<form class="gate" id="cf" style="max-width:none"><h2>Bij welk weekend hoor je?</h2><p style="max-width:60ch">Kies het weekend waarvoor je facilitair leider bent. Doe je er meer tegelijk, vink ze dan allemaal aan. Daarna zie je bij het inloggen steeds alleen dit weekend, tot het is afgerond; dan kun je opnieuw kiezen.</p>
   <div style="display:grid;gap:4px;align-self:stretch">${evs.map(e=>`<label class="chk" style="align-items:flex-start;padding:10px 0"><input type="checkbox" name="ev" value="${esc(e.id)}" style="margin-top:3px"><span><b style="font:700 26px/1.02 var(--disp);display:block">${esc(e.name)}</b><span class="dim" style="font-size:14px">${esc([e.kind,e.start?fmt(e.start)+(e.end&&e.end!==e.start?' tot '+fmt(e.end):''):'datum nog onbekend',e.place].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div>
   <button class="btn pri" type="submit">Dit is mijn weekend</button>${msg?`<div class="note" style="margin:0">${esc(msg)}</div>`:''}<p class="dim" style="font-size:14px">Verkeerd gekozen? Een beheerder kan het voor je aanpassen.</p></form>`;
   $('#cf').addEventListener('submit',async e=>{e.preventDefault();const ids=[...e.target.querySelectorAll('[name=ev]:checked')].map(x=>x.value);if(!ids.length){draw('Vink minstens één weekend aan.');return}
    const w=await sb.rpc('choose_events',{ids});if(w.error){draw('Kiezen lukt nu niet. Probeer het opnieuw.');return}box().innerHTML='';done()})};draw()})}
let started=false;
async function start(session){if(started)return;started=true;email=(session.user.email||'').toLowerCase();box().innerHTML='';$('#note').textContent='Gegevens laden…';
 $('#out').hidden=false;$('#out').onclick=e=>{e.preventDefault();logout()};
 const info=async()=>{const r=await sb.rpc('session_info');return r.error||!r.data?{}:r.data};
 let me=await info();
 if(!me.role){let nm='';try{nm=sessionStorage.getItem('mv-naam')||''}catch(x){}await sb.rpc('join_as_volunteer',{display_name:nm||(session.user.user_metadata&&session.user.user_metadata.name)||''});me=await info()}
 if(me.role==='beheerder'&&!me.verified){$('#note').textContent='';box().innerHTML=`<div class="gate"><h2>Beheerders loggen in met een inloglink</h2><p>${esc(email)} is een beheerder. Om te voorkomen dat iemand anders met jouw adres binnenkomt, log je in via een link in je mail.</p><button class="btn pri" id="lsend">Stuur mij de inloglink</button></div>`;
  $('#lsend').addEventListener('click',async()=>{await sb.auth.signOut();started=false;sendLink(email)});return}
 if(me.choose){$('#note').textContent='';await chooseWeekend();$('#note').textContent='Gegevens laden…'}
 await load();
 sb.channel('wijzigingen').on('postgres_changes',{event:'*',schema:'public',table:'docs'},soon).on('postgres_changes',{event:'*',schema:'public',table:'profiles'},soon).subscribe();
 setInterval(()=>{if(document.visibilityState==='visible')load()},45000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});
 ready()}
sb.auth.onAuthStateChange((ev,session)=>{if(session&&session.user&&ev==='SIGNED_IN'&&/access_token=/.test(location.hash))start(session)});
sb.auth.getSession().then(({data})=>{if(data&&data.session)start(data.session);else if(!/access_token=|error=/.test(location.hash))showLogin();
 else setTimeout(()=>{if(!started)sb.auth.getSession().then(({data})=>{if(data&&data.session)start(data.session);else showLogin(/error=/.test(location.hash)?'Deze inloglink is verlopen of al gebruikt. Vraag een nieuwe aan.':'')})},2500)});
})();

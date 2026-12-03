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
   const [d,p,o]=await Promise.all([sb.from('docs').select('path,data,version'),sb.from('profiles').select('email,name,role,events'),sb.rpc('others_feed')]);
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
const roleDoc=r=>({id:r.email,exists:true,data:()=>({role:r.role,events:r.events||[],name:r.name||''})});
function roleRef(id){id=String(id).toLowerCase();return{
 set:async d=>{const row={email:id,role:d.role,events:d.events||[],name:d.name||''};const r=await sb.from('profiles').upsert(row).select('email');if(r.error||!r.data.length)throw fail(r.error||{code:'42501'});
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

/* ---- inloggen ---- */
let ready;const whenReady=new Promise(r=>{ready=r});
window.claude={use:k=>whenReady.then(()=>({db,user,assets})[k]||null)};
const box=()=>$('#login');
function showLogin(msg){$('#note').textContent='';$('#out').hidden=true;
 box().innerHTML=`<form class="gate" id="lf"><h2>Inloggen</h2><p>Vul het e-mailadres in waarmee je bent aangemeld. Je krijgt een mail met een link; via die link ben je ingelogd.</p>
  <label style="display:grid;gap:2px;font-size:14px;color:var(--mute);align-self:stretch;max-width:420px">E-mailadres<input class="inp" id="lem" type="email" required autocomplete="email" style="color:var(--ink)"></label>
  <button class="btn pri" type="submit">Stuur mij de inloglink</button>${msg?`<div class="note" style="margin:0">${esc(msg)}</div>`:''}</form>`;
 $('#lf').addEventListener('submit',async e=>{e.preventDefault();const em=$('#lem').value.trim().toLowerCase(),btn=e.target.querySelector('button');btn.disabled=true;btn.textContent='Versturen…';
  const r=await sb.auth.signInWithOtp({email:em,options:{emailRedirectTo:location.origin+location.pathname}});
  if(r.error){showLogin(/rate|limit/i.test(r.error.message||'')?'Er zijn net te veel inlogmails verstuurd. Probeer het over een paar minuten opnieuw.':'De inlogmail kon niet worden verstuurd. Controleer het adres en probeer het opnieuw.');return}
  box().innerHTML=`<div class="gate"><h2>Kijk in je mail</h2><p>Er is een inloglink gestuurd naar ${esc(em)}. Open de link op dit apparaat. Geen mail gezien? Kijk ook bij ongewenste mail.</p><button class="btn" id="lagain">Ander e-mailadres</button></div>`;
  $('#lagain').addEventListener('click',()=>showLogin())})}
let started=false;
async function start(session){if(started)return;started=true;email=(session.user.email||'').toLowerCase();box().innerHTML='';$('#note').textContent='Gegevens laden…';
 $('#out').hidden=false;$('#out').onclick=async()=>{await sb.auth.signOut();location.hash='';location.reload()};
 await load();
 if(!people.some(p=>p.email===email)){const r=await sb.rpc('claim_first_admin',{display_name:''});if(!r.error&&r.data===true)await load()}
 sb.channel('wijzigingen').on('postgres_changes',{event:'*',schema:'public',table:'docs'},soon).on('postgres_changes',{event:'*',schema:'public',table:'profiles'},soon).subscribe();
 setInterval(()=>{if(document.visibilityState==='visible')load()},45000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});
 ready()}
sb.auth.onAuthStateChange((ev,session)=>{if(session&&session.user)start(session);else if(ev==='SIGNED_OUT'&&started)location.reload()});
sb.auth.getSession().then(({data})=>{if(data&&data.session)start(data.session);else if(!/access_token=|error=/.test(location.hash))showLogin();
 else setTimeout(()=>{if(!started)showLogin(/error=/.test(location.hash)?'Deze inloglink is verlopen of al gebruikt. Vraag een nieuwe aan.':'')},2500)});
})();

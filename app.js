{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>Math.max(0,parseInt(v,10)||0);
const today=new Date().toISOString().slice(0,10);
const BLOB=window.BLOB_BASE||'/_blob/';
const TYPES={duurzaam:'Duurzaam',verbruik:'Verbruik',huur:'Huur'};
const UNITS=['stuks','kilo','krat','pak','bak','liter','fles'];
const unitOf=a=>UNITS.includes(a&&a.unit)?a.unit:'stuks';
const uSuf=a=>unitOf(a)==='stuks'?'':' · '+unitOf(a);
const uNum=(k,a)=>k+(unitOf(a)==='stuks'?'':' '+unitOf(a));
const unitSel=(a,attr)=>`<select class="inp" ${attr}>${UNITS.map(u=>`<option value="${u}"${unitOf(a)===u?' selected':''}>${u[0].toUpperCase()+u.slice(1)}</option>`).join('')}</select>`;
let db=null,assets=null,user=null,mcp=null,busy=null,kinds=[],kb={},klogo={},kbusy='',fbrand='',cfgExists=false,fkind='',cat={},catExists=false,projects=[],ready=false;
let me={id:null,isOwner:false,canEdit:false},roles={},authReady=false,profs={},ovAll=false,autoKey='';
let route='projecten',pid=null,mode='plan',search='',ftype='',fstel='',onlyOpen=false,byLoc=false,onlyHuur=false,lastEv='',back=null,floc='',fcat='',srt={event:'cat',voorraad:'name',artikelen:'cat'},sdir={event:1,voorraad:1,artikelen:1},needRender=false;
const pend={},timers={},queues={};
let kAll=false,showClosed=false,flMore=false,autoDone=false,projLoaded=false;
if(location.hash==='#overzicht')onlyOpen=true;

const toastEl=$('#toast');let tt;
function toast(m){toastEl.textContent=m;toastEl.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>toastEl.classList.remove('on'),3200)}
function note(m){$('#note').textContent=m}
function errMsg(e){const c=e&&e.code;if(c==='quota_exceeded')return'De database is vol.';if(c==='invalid_argument'||c==='permission_denied')return'Opslaan geweigerd: je hebt hier geen schrijfrechten.';return'Opslaan mislukt, probeer het opnieuw.'}
function queue(path,fn){const p=(queues[path]||Promise.resolve()).then(fn).catch(e=>toast(errMsg(e)));queues[path]=p;return p}
function slug(s){return String(s).normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'x'}
function fmtD(s,e){if(!s)return'';const o={day:'numeric',month:'short'};const a=new Date(s+'T12:00'),b=new Date((e||s)+'T12:00');return a.toLocaleDateString('nl-NL',o)+(e&&e!==s?' – '+b.toLocaleDateString('nl-NL',o):'')+' '+b.getFullYear()}
const proj=id=>projects.find(p=>p.id===id);
const lv=(P,aid,f)=>{const k=P.id+'|'+aid+'|'+f;return k in pend?pend[k]:n(P.lines?.[aid]?.[f])};
const rv=(P,aid)=>{const k=P.id+'|'+aid+'|r';return(k in pend||P.lines?.[aid]?.rc||P.closed)?lv(P,aid,'r'):Math.max(lv(P,aid,'p')-lv(P,aid,'l'),0)};
const art=aid=>cat[aid]||{name:aid,cat:'Onbekend',type:'duurzaam',stock:0};
const counted=a=>!!a.cnt||n(a.stock)>0;

/* ---------- profielen ---------- */
const ROLE={beheerder:'Beheerder',fl:'Facilitair leider'};
function myRole(){const r=me.id&&roles[me.id];return r&&ROLE[r.role]?r.role:''}
const isAdmin=()=>myRole()==='beheerder';
const isSuper=()=>isAdmin()&&!!(roles[me.id]&&roles[me.id].super);
const myEvents=()=>{const r=me.id&&roles[me.id];return r&&Array.isArray(r.events)?r.events:[]};
const canSee=P=>!!P&&!P.shadow&&(isAdmin()||(myRole()==='fl'&&!P.template&&myEvents().includes(P.id)));
const visible=()=>projects.filter(canSee);
const active=()=>projects.filter(P=>!P.template&&!P.closed).sort((a,b)=>cmpv(a.start||'~',b.start||'~')||cmpv(a.name,b.name));
const ADMIN_ROUTES=new Set(['voorraad','soorten','laden','overzicht','uitleen','meldingen','opmerkingen','profielen']);
const ADMIN_ACT=new Set(['newproj','newart','editart','rencat','addkind','kinds','kldel','vadd','vdel','uup','udown','kb','kdel','addk','rmphoto','editproj','delproj','linksheet','unlinksheet','ovcell','buy','bought','buyx','syncall','ovcopy','radd','rdel','unew','ladenset','nadd','ndel','lnew','lback','lx','dnew','drep','dweg','dx','relx']);
function ensureProfiles(){}
const pname=id=>(roles[id]&&roles[id].name)||id;
const initials=s=>s.split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join('').toUpperCase()||'?';
const flOf=P=>Object.keys(roles).filter(u=>roles[u]&&roles[u].role==='fl'&&Array.isArray(roles[u].events)&&roles[u].events.includes(P.id));

/* uitleen buiten een weekend om, kapot en gekoppelde artikelen.
   In de catalogus staan alleen aantallen en de einddatum; wie iets heeft geleend staat in ledger/main (alleen beheerders). */
const lendOf=a=>{const m=a&&a.lend;return m&&typeof m==='object'?Object.values(m).filter(e=>e&&n(e.n)>0):[]};
const lendAll=a=>lendOf(a).reduce((t,e)=>t+n(e.n),0);
const lendBlock=(a,P)=>lendOf(a).reduce((t,e)=>t+((!P||!P.start||!e.to||e.to<today||e.to>=P.start)?n(e.n):0),0);
const defN=a=>n(a&&a.def);
const relOf=a=>Array.isArray(a?.rel)?a.rel.filter(x=>cat[x]):[];
const offTxt=(l,d)=>[l?l+' uitgeleend':'',d?d+' kapot':''].filter(Boolean).join(', ');
function usage(aid,P){let out=0,resv=0,block=0;
 for(const o of projects){if(o.template||o.closed||!o.lines?.[aid])continue;
  const q=lv(o,aid,'q'),p=lv(o,aid,'p'),r=lv(o,aid,'r');
  out+=Math.max(p-r,0);
  const os=o.start||'',oe=o.end||os;
  if(!oe||oe>=today)resv+=Math.max(q-p,0);
  if(P&&o.id!==P.id){const ps=P.start||'',pe=P.end||ps,ov=!os||!ps||(os<=pe&&oe>=ps);
   block+=ov?Math.max(Math.max(q,p)-r,0):(oe<ps?Math.max(p-r,0):0)}}
 const A=cat[aid],la=lendAll(A),df=defN(A);out+=la;if(P)block+=lendBlock(A,P)+df;
 return{out,resv,block,lend:la,def:df}}
const BUF=3;
const addD=(d,k)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+k);return x.toISOString().slice(0,10)};
const fmtS=d=>d?new Date(d+'T12:00').toLocaleDateString('nl-NL',{day:'numeric',month:'short'}):'';
const isHuur=a=>a&&a.type==='huur';
const huurLines=P=>Object.keys(P.lines||{}).filter(k=>isHuur(art(k))&&lv(P,k,'q')>0);
function check(aid,P){const a=art(aid);if(isHuur(a)||P.template||P.closed||!P.start||!counted(a))return null;
 const ps=P.start,pe=P.end||ps,bs=addD(ps,-BUF);let block=0,before=0;const ow=[],bw=[];
 for(const o of projects){if(o.template||o.closed||o.id===P.id||!o.lines?.[aid])continue;
  const q=lv(o,aid,'q'),p=lv(o,aid,'p'),r=lv(o,aid,'r'),need=Math.max(Math.max(q,p)-r,0);if(!need)continue;
  const os=o.start||'',oe=o.end||os;
  if(!os||(os<=pe&&oe>=ps)){block+=need;ow.push(o)}
  else if(oe<ps&&oe>=bs){before+=need;bw.push(o)}
  else if(oe<ps){const out=Math.max(p-r,0);if(out){block+=out;ow.push(o)}}}
 const lb=lendBlock(a,P),df=defN(a);block+=lb+df;
 const q=lv(P,aid,'q'),av=n(a.stock)-block,lvl=q>av?'red':q>av-before?'or':'';
 return{av,block,before,ow,bw,lvl,q,x:offTxt(lb,df)}}
/* ook voor events zonder datum: die tellen dan mee met alles */
function check2(aid,P){const c=check(aid,P);if(c)return c;const a=art(aid);if(isHuur(a)||P.template||P.closed||!counted(a))return null;
 const u=usage(aid,P),av=n(a.stock)-u.block,q=lv(P,aid,'q');return{av,block:u.block,before:0,ow:[],bw:[],lvl:q>av?'red':'',q}}
function pstats(P){let q=0,p=0,r=0,l=0,c=0;for(const aid in P.lines||{}){const Q=lv(P,aid,'q'),Pi=lv(P,aid,'p');if(!Q&&!Pi)continue;c++;q+=Q;p+=Math.min(Pi,Q||Pi);r+=lv(P,aid,'r');l+=lv(P,aid,'l')}
 let pt=0;for(const aid in P.lines||{})pt+=lv(P,aid,'p');return{q,p,pt,r,l,c}}
function status(P){if(P.template)return[P.main?'Hoofdsjabloon':'Sjabloon','tpl'];if(P.closed)return['Afgesloten','done'];const s=pstats(P);
 if(s.pt===0)return['Gepland','plan'];if(s.p<s.q)return['Bezig met picken','pick'];if(s.r+s.l<s.pt)return['Uit / onderweg','out'];return['Klaar om af te sluiten','ready']}

/* ---------- writes ---------- */
function saveItems(patch){const ref=db.doc('catalog/main');
 return queue('catalog/main',()=>catExists?ref.update({items:patch}):ref.set({items:Object.assign({},cat,patch)}).then(()=>{catExists=true}))}
function saveLine(id,aid,patch){return queue('projects/'+id,()=>db.collection('projects').doc(id).update({lines:{[aid]:patch}}))}
function setField(id,aid,f,v){if(!db)return;const k=id+'|'+aid+'|'+f;pend[k]=v;renderDyn();clearTimeout(timers[k]);
 timers[k]=setTimeout(()=>{saveLine(id,aid,f==='r'?{r:v,rc:true}:{[f]:v}).finally(()=>{if(pend[k]===v)delete pend[k];renderDyn();if(f==='q')kickSync(id)})},450)}

/* ---------- koppeling met de picklist in de productiesheet ---------- */
const sst=id=>{const P=proj(id),y=(P&&P.sync)||{};return{at:y.at||'',err:y.err||'',addErr:n(y.addErr),unm:Array.isArray(y.unm)?y.unm:[],conf:Array.isArray(y.conf)?y.conf:[],gone:Array.isArray(y.gone)?y.gone:[],req:(P&&P.syncReq)||''}};
const colL=c=>{let s='';c++;while(c>0){const m=(c-1)%26;s=String.fromCharCode(65+m)+s;c=(c-m-1)/26}return s};
const qn=raw=>{const t=String(raw??'').trim();if(t==='')return{n:0,num:true,t};if(/^\d+([.,]0+)?$/.test(t))return{n:parseInt(t,10),num:true,t};return{n:1,num:false,t}};
const tabRef=t=>"'"+String(t).replace(/'/g,"''")+"'";
const cell=v=>String(v??'').trim();
function unwrap(p){if(typeof p==='string'){try{p=JSON.parse(p)}catch(e){return{}}}if(p&&p.content&&!Array.isArray(p.content)&&typeof p.content==='object')p=p.content;return p&&typeof p==='object'?p:{}}
const synced=(P,ln)=>!!(P.sheet&&ln&&ln.sk===P.sheet.k&&ln.sv!==undefined&&ln.sv!==null);
const hiddenLine=(P,id)=>!!P.sheet&&synced(P,P.lines?.[id])&&lv(P,id,'q')===0&&lv(P,id,'p')===0;
function kickSync(){}
function syncPanel(P){if(P.template||P.closed)return'';const adm=isAdmin();
 if(!P.sheet)return adm?`<div class="sync" id="syncp"><div class="sl"><span class="st off">Niet gekoppeld aan een productiesheet</span><button class="btn" data-act="linksheet">Productiesheet koppelen</button></div></div>`:'';
 const st=sst(P.id),when=st.at?new Date(st.at).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
 let h=`<div class="sync" id="syncp"><div class="sl"><span class="st">${st.req?'Gelijkzetten aangevraagd…':'Gekoppeld aan de picklist'}</span><a href="https://docs.google.com/spreadsheets/d/${esc(P.sheet.id)}/edit" target="_blank" rel="noopener">Productiesheet openen</a><span class="dim">${P.sheet.tab?'Tabblad '+esc(P.sheet.tab)+' · ':''}${when?'laatst gelijkgezet op '+esc(when):'nog niet gelijkgezet'} · gaat vanzelf, elke paar minuten</span><button class="btn" data-act="syncnow"${st.req?' disabled':''}>Nu gelijkzetten</button>${adm?'<button class="btn" data-act="unlinksheet">Ontkoppelen</button>':''}</div>`;
 if(st.err)h+=`<div class="note"><b>Gelijkzetten lukt niet.</b><span>${esc(st.err)}</span></div>`;
 if(st.addErr)h+=`<div class="note"><b>${st.addErr} artikel(en) konden niet aan de sheet worden toegevoegd.</b><span>Kijk of het tabblad beveiligd is en probeer het opnieuw.</span></div>`;
 if(st.conf.length){h+=`<h3>Op twee plekken gewijzigd</h3><p class="help" style="margin:0">Deze aantallen zijn sinds de vorige keer in de sheet én in de app aangepast. Kies welke geldt.</p>`;
  for(const c of st.conf)h+=`<div class="sy-r" data-aid="${esc(c.aid)}"><b>${esc(art(c.aid).name)}</b><span>Sheet: ${esc(c.S||'leeg')} · App: ${n(c.A)}</span><span class="sy-a"><button class="btn" data-act="cfs">Sheet geldt</button><button class="btn" data-act="cfa">App geldt</button></span></div>`}
 if(st.unm.length){h+=`<h3>Niet herkend in de catalogus</h3><p class="help" style="margin:0">Deze regels uit de picklist hebben een aantal, maar de naam komt niet overeen met een artikel. Koppel ze één keer; daarna gaat het vanzelf.</p>`;
  for(const u of st.unm)h+=`<div class="sy-r" data-key="${esc(u.key)}"><span><b>${esc(u.name)}</b> <span class="dim">${esc(u.raw)}${u.cat?' · '+esc(u.cat):''}</span></span><input class="inp umap" list="allarts" placeholder="Koppel aan artikel (typ om te zoeken)" aria-label="Koppel ${esc(u.name)} aan artikel"><span class="sy-a">${adm?'<button class="btn" data-act="unew">Nieuw artikel</button>':''}<button class="btn" data-act="uign">Negeren</button></span></div>`}
 if(st.gone.length)h+=`<p class="help" style="margin:0"><b>${st.gone.length} artikel(en)</b> staan niet meer in de sheet, maar nog wel op deze lijst: ${st.gone.slice(0,6).map(a=>esc(art(a).name)).join(', ')}${st.gone.length>6?' …':''}. Zet het aantal hier op 0 als ze niet meer mee hoeven, of zet ze terug in de sheet. <button type="button" class="btn rfix" data-act="regone">Opnieuw in de sheet zetten</button></p>`;
 return h+'</div>'}
const syncSet=(P,patch)=>queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).update(patch));

/* ---------- shell per route ---------- */
function parseHash(){const h=location.hash.slice(1);if(h.startsWith('p-')){route='project';pid=h.slice(2)}else if(h.startsWith('a-')){route='artikel';pid=h.slice(2)}else{route=['voorraad','artikelen','soorten','laden','overzicht','uitleen','meldingen','opmerkingen','profielen'].includes(h)?h:'projecten';pid=null}}
function shell(){const role=myRole(),adm=role==='beheerder';
 if(authReady&&role&&!adm&&(ADMIN_ROUTES.has(route)||route==='artikelen')){route='projecten';pid=null}
 {const bm=$('#t-beheer'),bb=$('#bbtn');if(bm&&bb){bm.hidden=!authReady||!adm;bm.classList.remove('open');bb.setAttribute('aria-expanded','false');bb.toggleAttribute('aria-current',['uitleen','meldingen','opmerkingen','profielen'].includes(route));const c=adm&&ready?alerts().length:0;bb.innerHTML='Beheer'+(c?` <b>${c}</b>`:'')}}
 for(const t of['projecten','artikelen','voorraad','overzicht','uitleen','meldingen','opmerkingen','profielen']){const el=$('#t-'+t);if(t==='meldingen'&&adm&&ready){const c=alerts().length;el.textContent='Meldingen'+(c?' · '+c:'')}el.hidden=!authReady||!role||(!adm&&(ADMIN_ROUTES.has(t)||t==='artikelen'));
  el.toggleAttribute('aria-current',route===t||(t==='projecten'&&(route==='project'||route==='soorten'||route==='laden'))||(t==='artikelen'&&route==='artikel'))}
 $('#who').textContent=authReady&&role?ROLE[role]:'';
 if(!authReady){$('#shell').innerHTML='';return}
 if(!role){$('#shell').innerHTML=`<div class="gate"><h2>Je hebt nog geen profiel in deze app</h2><p>Je bent aangemeld als ${esc(me.id||'')}, maar er hangt nog geen profiel aan dit adres. Log uit en meld je opnieuw aan.</p></div>`;return}
 let h='';
 if(route==='projecten')h=`<h1>Events</h1><p class="sub">${adm?'Elk event heeft een eigen picklist. Begin een nieuw event vanuit het sjabloon of een eerder event. Datum en bestemming kun je later toevoegen.':'Hier staan de weekenden waarvan jij facilitair leider bent. Kies een weekend om de picklist te openen.'}</p>
  ${adm?`<div class="bar-row"><button class="btn pri" data-act="newproj">+ Nieuw event</button><button class="btn" data-act="kinds">Eventsoorten beheren</button></div>
  <div class="bf" role="group" aria-label="Filter op label"><button class="bfb${fbrand?'':' on'}" data-act="fb" data-b="">Alle labels</button>${BRANDS.map(b=>`<button class="bfb${fbrand===b.id?' on':''}" data-act="fb" data-b="${b.id}" aria-pressed="${fbrand===b.id}">${logo(b.id,18)}</button>`).join('')}</div>`:''}<div id="list"></div>`;
 else if(route==='artikelen')h=`<h1>Artikelen</h1><p class="sub">${adm?'Alle artikelen met omschrijving, gewicht, afmeting en foto. Kies een artikel om het te bewerken of er een foto van te maken.':'Alle artikelen met omschrijving, gewicht, afmeting en foto. Kies een artikel om de gegevens te bekijken.'}</p>
  <div id="head"></div>
  <div class="bar-row"><input class="srch grow" id="q" type="search" placeholder="Zoek op naam, omschrijving of code" value="${esc(search)}" aria-label="Zoeken">
  <select class="inp" id="ft" aria-label="Type"><option value="">Alle typen</option>${Object.entries(TYPES).map(([k,v])=>`<option value="${k}"${ftype===k?' selected':''}>${v}</option>`).join('')}</select>
  ${stelSel()}
  ${kindSel()}
  <label class="chk"><input type="checkbox" id="oo"${onlyOpen?' checked':''}> Alleen zonder foto</label>
  ${sortSel(SORT_ART,srt.artikelen,'artikelen')}
  ${adm?'<button class="btn pri" data-act="newart">+ Nieuw artikel</button>':''}</div><div id="list"></div>`;
 else if(route==='artikel')h=`<div id="list"></div>`;
 else if(route==='laden')h=`<a class="back" href="${lastEv?'#p-'+esc(lastEv):'#events'}">← Terug</a><h1>Laden</h1><p class="sub">Leg hier vast welke bussen en aanhangers jullie hebben, en in welke volgorde jullie op de bestemming uitladen. De laadplanning per event rekent hiermee.</p><div id="list"></div>`;
 else if(route==='soorten')h=`<a class="back" href="#events">← Events</a><h1>Eventsoorten</h1><p class="sub">Elke eventsoort hangt aan een of meer labels van 4M. Zo zie je bij events en artikelen meteen bij welk label ze horen. Klik op een logo om een soort aan dat label te koppelen of los te maken.</p>
  <div class="bar-row"><input class="inp grow" id="nkName" placeholder="Nieuwe eventsoort, bv. Arise Veluwe"><select class="inp" id="nkBrand" aria-label="Label">${brandOpts('')}</select><button class="btn pri" data-act="addk">Toevoegen</button></div><div id="list"></div>`;
 else if(route==='voorraad')h=`<h1>Voorraad</h1><p class="sub">Vul bij <b>Totaal</b> in hoeveel je er in bezit hebt (na een telling). Uit, gereserveerd en vrij rekent de app zelf uit.</p>
  <div id="head"></div>
  <div class="bar-row"><input class="srch grow" id="q" type="search" placeholder="Zoek artikel of categorie" value="${esc(search)}" aria-label="Zoeken">
  <select class="inp" id="ft" aria-label="Type"><option value="">Alle typen</option>${Object.entries(TYPES).map(([k,v])=>`<option value="${k}"${ftype===k?' selected':''}>${v}</option>`).join('')}</select>
  ${stelSel()}
  ${kindSel()}
  <label class="chk"><input type="checkbox" id="oo"${onlyOpen?' checked':''}> Alleen nog niet geteld</label>
  <button class="btn pri" data-act="newart">+ Nieuw artikel</button></div><div id="list"></div>`;
 else if(route==='overzicht')h=`<h1>Overzicht</h1><p class="sub">Alle picklists naast de voorraad. <span class="c-red">Rood</span>: op de datums van dat event is er niet genoeg. <span class="c-or">Oranje</span>: wel genoeg, maar in de dagen ervoor nog bij een ander event. Klik op een aantal om minder toe te kennen of af te wijzen, of zet het artikel op de bijkooplijst.</p>
  <div id="head"></div>
  <div class="bar-row"><input class="srch grow" id="q" type="search" placeholder="Zoek artikel of categorie" value="${esc(search)}" aria-label="Zoeken">
  <label class="chk"><input type="checkbox" id="oo"${onlyOpen?' checked':''}> Alleen knelpunten</label>
  <label class="chk"><input type="checkbox" id="oall"${ovAll?' checked':''}> Ook artikelen zonder aanvraag</label>
  <button class="btn" data-act="ovcopy">Kopieer als tabel</button></div>
  <div id="flt" class="bar-row flt"></div><div id="list"></div>`;
 else if(route==='meldingen')h=`<h1>Meldingen</h1><p class="sub">Alles wat aandacht vraagt, van alle lopende weekenden bij elkaar. Klik op een regel om het op te lossen op de plek waar het hoort.</p>
  <div id="head"></div>
  <div class="bar-row"><label class="grow" style="max-width:420px">Toon<select class="inp" id="aflt"></select></label></div><div id="list"></div>`;
 else if(route==='uitleen')h=`<h1>Uitleen en kapot</h1><p class="sub">Voor alles wat buiten een weekend om de loods uit gaat, en voor wat kapot is. Beide tellen mee in wat er vrij is voor de weekenden. Alleen beheerders zien deze pagina en wie iets heeft meegenomen.</p>
  <div id="head"></div>
  <div class="bar-row"><button class="btn pri" data-act="lnew">+ Uitleen</button><button class="btn" data-act="dnew">+ Kapot melden</button><label class="chk"><input type="checkbox" id="lall"${ledAll?' checked':''}> Ook afgehandeld tonen</label></div><div id="list"></div>`;
 else if(route==='opmerkingen')h=`<h1>Opmerkingen</h1><p class="sub">Alleen voor beheerders: facilitair leiders zien deze pagina niet. Leg hier vast wat je hebt aangepast en waarom. Een toekenning of afwijzing in het overzicht komt hier vanzelf bij te staan. Zet hier geen gegevens van deelnemers in.</p>
  <div class="nform"><label>Opmerking<textarea class="inp" id="ntx" rows="3"></textarea></label>
  <div class="bar-row"><label class="grow">Hoort bij<select class="inp" id="npid"></select></label><button class="btn pri" data-act="nadd">Plaatsen</button></div></div>
  <div class="bar-row"><label class="grow" style="max-width:420px">Toon<select class="inp" id="nflt"></select></label></div><div id="list"></div>`;
 else if(route==='profielen')h=`<h1>Profielen</h1><p class="sub">Bepaal wie wat ziet. Een <b>facilitair leider</b> ziet alleen de weekenden die je hier aanvinkt. Een <b>beheerder</b> ziet alle weekenden, de voorraad en het overzicht. Vrijwilligers melden zichzelf aan en kiezen hun eigen weekend; hier kun je dat aanpassen of iemand alvast toevoegen. Beheerders loggen altijd in met een inloglink in de mail. Alleen een hoofdbeheerder kan iemand beheerder maken.</p>
  <div class="bar-row"><label class="grow" style="display:grid;gap:2px;font-size:14px;color:var(--mute)">E-mailadres<input class="inp" id="pem" type="email" autocomplete="off" style="color:var(--ink)"></label><label class="grow" style="display:grid;gap:2px;font-size:14px;color:var(--mute)">Naam<input class="inp" id="pnm" autocomplete="off" style="color:var(--ink)"></label><button class="btn pri" data-act="radd">Toevoegen</button></div><div id="list"></div>`;
 else{const help={plan:'Zet aantallen op de lijst. <b>Vrij</b> = totaal min wat andere events in dezelfde periode (of zonder datum) al gereserveerd of nog uit hebben. <span class="c-red">Rood</span>: niet genoeg beschikbaar op de eventdatums. <span class="c-or">Oranje</span>: wel genoeg, maar in de '+BUF+' dagen vóór het event nog gereserveerd voor een ander event.',
   laden:'De app verdeelt de picklist over de gekozen bussen en aanhangers en geeft per voertuig een laadvolgorde. Wat als eerste nodig is op de bestemming gaat er als laatste in; zwaar en groot gaat voorin en onderop. Vink af wat geladen is, of zet een artikel handmatig in een ander voertuig.',
   pick:'Tel mee wat je in de krat of bus legt, of zet het vinkje als alles er is. Afgevinkte regels worden grijs.',
   terug:'Bij <b>Terug</b> staat al ingevuld wat er gepickt is. Pas alleen aan wat afwijkt, bijvoorbeeld iets dat kapot, zoek of verbruikt is. Klaar? Druk op <b>Retour doorvoeren</b>: alles gaat in één keer terug op voorraad en het event wordt afgesloten.'};
  h=`<div id="head"></div>
  <nav class="mode" aria-label="Stap">${[['plan','Reserveren'],['pick','Picken'],['laden','Laden'],['terug','Terugzetten']].map(([k,v],i)=>`<a href="#p-${esc(pid)}" data-mode="${k}"${mode===k?' aria-current="step"':''} aria-describedby="tip-${k}"><span class="hn">${i+1} · </span>${v}<span class="tipb" role="tooltip" id="tip-${k}">${help[k]}</span></a>`).join('')}<span class="mal" id="mal"></span></nav>
  <div class="bar-row"><input class="srch grow" id="q" type="search" placeholder="Zoek in deze lijst" value="${esc(search)}" aria-label="Zoeken">
  ${mode==='plan'?`<input class="inp grow" id="add" list="arts" placeholder="+ Artikel toevoegen (typ om te zoeken)" aria-label="Artikel toevoegen">${adm||flMore?`<label class="chk"><input type="checkbox" id="oo"${onlyOpen?' checked':''}> Alleen rood en oranje</label><label class="chk"><input type="checkbox" id="oh"${onlyHuur?' checked':''}> Alleen huur</label>${sortSel(SORT_EVENT.plan,srt.event,'event')}`:''}`:adm||flMore?`<label class="chk"><input type="checkbox" id="oo"${onlyOpen?' checked':''}> ${mode==='terug'?'Alleen afwijkingen':'Alleen open regels'}</label>${sortSel(SORT_EVENT[mode],srt.event,'event')}`:''}</div>
  <div id="flt" class="bar-row flt"></div><div id="list"></div><div id="foot" class="bar-row"></div>`}
 $('#shell').innerHTML=h;if(route==='project'&&mode==='laden'){$('#q')?.closest('.bar-row')?.remove();$('#flt')?.remove()}renderDyn()}

/* ---------- dynamic parts ---------- */
function editing(){const a=document.activeElement;if(!a||!/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))return false;const l=$('#list'),s=$('#syncp');return!!((l&&l.contains(a))||(s&&s.contains(a)))}
function stepFor(P){if(!P||P.template||!P.start)return'plan';const e=P.end||P.start;if(today>e)return'terug';return today>=addD(P.start,-7)?'pick':'plan'}
function autoStart(){if(autoDone||!authReady||!projLoaded||!myRole())return;autoDone=true;if(isAdmin())return;
 const ev=visible().filter(P=>!P.closed&&!P.template);
 if(route==='projecten'&&!location.hash.slice(1)&&ev.length===1){mode=stepFor(ev[0]);location.hash='p-'+ev[0].id}
 else if(route==='project'){const P=proj(pid);if(P&&canSee(P)){mode=stepFor(P);shell()}}}
function refresh(){if(!authReady)return;autoStart();if(editing()){needRender=true;return}renderDyn()}
function renderDyn(){needRender=false;if(!authReady||!myRole()||!$('#list'))return;
 const cats=[...new Set(Object.values(cat).map(a=>a.cat))];$('#cats').innerHTML=cats.map(c=>`<option value="${esc(c)}">`).join('');$('#kinds').innerHTML=kinds.map(k=>`<option value="${esc(k)}">`).join('');$('#verhs').innerHTML=[...new Set(Object.values(cat).map(a=>a.verh).filter(Boolean))].map(v=>`<option value="${esc(v)}">`).join('');
 if(route==='projecten')return listProjects();
 if(route==='voorraad')return listStock();
 if(route==='artikelen')return listArticles();
 if(route==='artikel')return renderArticle(pid);
 if(route==='soorten')return listKinds();
 if(route==='laden')return listLaden();
 if(route==='overzicht')return listOverview();
 if(route==='uitleen')return listLedger();
 if(route==='meldingen')return listAlerts();
 if(route==='opmerkingen')return listNotes();
 if(route==='profielen')return listProfiles();
 let P=proj(pid);if(P&&!canSee(P))P=null;
 if(!P){$('#head').innerHTML=ready?`<a class="back" href="#events">← Events</a><div class="gate"><h2>Dit event bestaat niet, of is niet aan jou toegewezen</h2></div>`:'';$('#list').innerHTML='';const f=$('#foot');if(f)f.innerHTML='';return}
 $('#arts').innerHTML=Object.entries(cat).filter(([id,a])=>(!P.lines?.[id]||hiddenLine(P,id))&&allowed(a,P)).map(([id,a])=>`<option value="${esc(a.name+' · '+a.cat)}">`).join('');
 $('#allarts').innerHTML=Object.values(cat).map(a=>`<option value="${esc(a.name+' · '+a.cat)}">`).join('');
 headProject(P);renderFilters(P);listLines(P)}

function listProjects(){const L=$('#list'),adm=isAdmin(),mine=visible();
 if(ready&&!mine.length){L.innerHTML=adm?`<div class="gate"><h2>Nog geen events</h2><p>Begin met een nieuw event vanuit het sjabloon.</p></div>`:`<div class="gate"><h2>Er is nog geen weekend aan jou toegewezen</h2><p>Vraag een beheerder om je aan je weekend te koppelen.</p></div>`;return}
 const rank=P=>P.closed?3:P.template?2:1;
 const arr=[...mine].filter(P=>!fbrand||P.template||brandsOf(P.kind).includes(fbrand)).sort((a,b)=>rank(a)-rank(b)||((x,y)=>x<y?-1:x>y?1:0)(a.start||'~',b.start||'~'));
 const todo=[];for(const P of mine){if(P.template||P.closed)continue;for(const k of huurLines(P))if(!P.lines[k].ord)todo.push({P,k,a:art(k)})}
 const byV=new Map();for(const t of todo){const v=t.a.verh||'Verhuurder nog onbekend';if(!byV.has(v))byV.set(v,[]);byV.get(v).push(t)}
 const huurPanel=todo.length?`<section class="hpanel"><h2>Huur nog bestellen<small>${todo.length} regel(s)</small></h2>${[...byV].map(([v,list])=>`<div class="hv-g"><b>${esc(v)}</b>${list[0].a.vcon?` <span class="dim">${esc(list[0].a.vcon)}</span>`:''}<ul>${list.map(t=>`<li><a href="#p-${esc(t.P.id)}">${lv(t.P,t.k,'q')} × ${esc(t.a.name)}</a> <span class="dim">voor ${esc(t.P.name)}${t.P.start?' · '+esc(fmtD(t.P.start,t.P.end)):''}</span></li>`).join('')}</ul></div>`).join('')}</section>`:'';
 const card=(P=>{const s=pstats(P),[st,cl]=status(P);
  const pp=s.q?Math.round(100*s.p/s.q):0,rp=s.pt?Math.round(100*(s.r+s.l)/s.pt):0;
  return`<a class="card" href="#p-${esc(P.id)}">${P.kind&&(brandsOf(P.kind).length||klId(P.kind))?`<div class="cl">${kImg(P.kind,28)}${kindLogos(P.kind,16)}</div>`:''}<div class="ct"><b>${esc(P.name)}</b><span class="chip st-${cl}">${st}</span></div>
  <div class="cm">${P.template?'':esc(P.kind||'Algemeen')+' · '}${P.template?'Basis voor nieuwe events':P.start?esc(fmtD(P.start,P.end)):'Datum nog onbekend'}${P.place?' · '+esc(P.place):P.template?'':' · bestemming nog onbekend'} · ${s.c} regels${P.sheet?' · gekoppeld aan productiesheet':''}</div>
  ${P.template?'':`<div class="pb"><span>Gepickt</span><i><s style="width:${pp}%"></s></i><em>${s.p} / ${s.q}</em></div>
  <div class="pb r"><span>Terug</span><i><s style="width:${rp}%"></s></i><em>${s.r+s.l} / ${s.pt}</em></div>`}</a>`});const op=arr.filter(P=>!P.closed),clo=arr.filter(P=>P.closed);
 L.innerHTML=(adm?'':huurPanel)+`<div class="cards">${op.map(card).join('')}</div>${clo.length?`<div class="bar-row" style="margin-top:32px"><button class="btn" data-act="clstog" aria-expanded="${showClosed}">${showClosed?'Afgesloten events verbergen':'Afgesloten events tonen ('+clo.length+')'}</button></div>${showClosed?`<div class="cards">${clo.map(card).join('')}</div>`:''}`:''}`}

function groupBy(ids,byLoc){const g=new Map();
 if(!byLoc)ids=[...ids].sort((a,b)=>(art(a).cat||'').localeCompare(art(b).cat||'','nl'));
 if(byLoc)ids=[...ids].sort((a,b)=>(art(a).loc||'').localeCompare(art(b).loc||'')||(art(a).code||'~').localeCompare(art(b).code||'~',undefined,{numeric:true}));
 for(const id of ids){const a=art(id),st=stelOf(a),c=byLoc?(a.loc||'Geen locatie')+(st?' · Stelling '+st:(a.loc||'Loods')==='Loods'?' · nog geen vak':''):(a.cat||'Overig');if(!g.has(c))g.set(c,[]);g.get(c).push(id)}return g}
const match=id=>{if(!search)return true;const a=art(id),s=search.toLowerCase();return(a.name+' '+a.cat+' '+(a.code||'')+' '+(a.desc||'')).toLowerCase().includes(s)};
const isLoods=a=>{const l=(a?.loc||'').trim().toLowerCase();return!l||l==='loods'};
const codeTag=a=>a.code&&isLoods(a)?`<span class="code" title="Stelling-vak-laag">${esc(a.code)}</span>`:'';
const STL='ABCDEFGH'.split(''),VAK=['1','2','3','4','5','6'],LAAG=['1','2','3','4','5'];
const parseCode=c=>{const m=/^([A-H])-([1-6])-([1-5])$/.exec(c||'');return m?{s:m[1],v:m[2],l:m[3]}:{s:'',v:'',l:''}};
const opt=(arr,cur,ph)=>`<option value="">${ph}</option>`+arr.map(x=>`<option value="${x}"${cur===x?' selected':''}>${x}</option>`).join('');
function codeSel(a,big){const p=parseCode(a.code);
 return `<span class="cs${big?' big3':''}">${big?'<label>Stelling':''}<select class="inp" data-p="s" aria-label="Stelling">${opt(STL,p.s,big?'–':'St.')}</select>${big?'</label><label>Vak':''}<select class="inp" data-p="v" aria-label="Vak">${opt(VAK,p.v,big?'–':'Vak')}</select>${big?'</label><label>Laag':''}<select class="inp" data-p="l" aria-label="Laag">${opt(LAAG,p.l,big?'–':'Laag')}</select>${big?'</label>':''}</span>`}
const stelOf=a=>isLoods(a)?parseCode(a.code).s:'';
const stelSel=()=>`<select class="inp" id="fs" aria-label="Stelling"><option value="">Alle stellingen</option>${STL.map(x=>`<option value="${x}"${fstel===x?' selected':''}>Stelling ${x}</option>`).join('')}<option value="-"${fstel==='-'?' selected':''}>Nog geen vak</option></select>`;
const stelOk=id=>!fstel||(fstel==='-'?isLoods(cat[id])&&!stelOf(cat[id]):stelOf(cat[id])===fstel);
const onlyOf=a=>Array.isArray(a?.only)?a.only.filter(Boolean):[];
const allowed=(a,P)=>!P||P.template||!onlyOf(a).length||onlyOf(a).includes(P.kind||'');
const onlyTag=a=>onlyOf(a).length?`<span class="only">Alleen ${onlyOf(a).map(esc).join(', ')}</span>`:'';
const kindOk=id=>!fkind||(fkind==='-'?!onlyOf(cat[id]).length:onlyOf(cat[id]).includes(fkind));
const brand=id=>BRANDS.find(b=>b.id===id);
const logo=(id,h)=>{const b=brand(id);if(!b)return'';return b.svg?`<span class="blogo" role="img" aria-label="${b.name}" title="${b.name}" style="height:${h}px;width:${Math.round(h*b.r)}px">${b.svg}</span>`:`<span class="blogo arise" role="img" aria-label="${b.name}" title="${b.name}" style="height:${h}px;width:${Math.round(h*b.r)}px"></span>`};
const brandsOf=k=>{const v=kb[k];return Array.isArray(v)?v.filter(x=>brand(x)):[]};
const kindLogos=(k,h)=>brandsOf(k).map(b=>logo(b,h)).join('');
const klId=k=>{const v=klogo[k];return typeof v==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(v)?v:''};
const kImg=(k,h)=>klId(k)?`<span class="klw" style="height:${h+8}px"><img src="${BLOB}${klId(k)}" alt="Logo ${esc(k)}" style="height:${h}px" loading="lazy"></span>`:'';
function kindGroups(){const g=BRANDS.map(b=>({b,ks:kinds.filter(k=>brandsOf(k).includes(b.id))})).filter(x=>x.ks.length);const none=kinds.filter(k=>!brandsOf(k).length);if(none.length)g.push({b:null,ks:none});return g}
const kindOpts=(cur,pre)=>kindGroups().map(({b,ks})=>`<optgroup label="${b?b.name:'Zonder label'}">${ks.map(k=>`<option value="${esc(k)}"${cur===k?' selected':''}>${pre||''}${esc(k)}</option>`).join('')}</optgroup>`).join('');
const brandOpts=cur=>`<option value="">Zonder label</option>`+BRANDS.map(b=>`<option value="${b.id}"${cur===b.id?' selected':''}>${b.name}</option>`).join('');
const kindSel=()=>`<select class="inp" id="fk" aria-label="Eventsoort"><option value="">Alle eventsoorten</option><option value="-"${fkind==='-'?' selected':''}>Voor alle events</option>${kindOpts(fkind,'Alleen ')}</select>`;
function saveCfg(patch){const ref=db.doc('config/main');return queue('config/main',()=>cfgExists?ref.update(patch):ref.set(Object.assign({kinds,kb},patch)).then(()=>{cfgExists=true}))}
function saveKinds(list){return saveCfg({kinds:list})}
function saveKB(k,list){return saveCfg({kb:{[k]:list}})}
async function ensureKind(name,br){name=(name||'').trim().replace(/\s+/g,' ');if(!name)return'';
 const ex=kinds.find(k=>k.toLowerCase()===name.toLowerCase());if(ex)return ex;
 await saveCfg({kinds:[...kinds,name].sort((a,b)=>a.localeCompare(b,'nl')),kb:{[name]:br&&brand(br)?[br]:[]}});return name}
function conflicts(id,only){const a=Object.assign({},cat[id],{only});
 return projects.filter(P=>!P.template&&!P.closed&&P.lines?.[id]&&!allowed(a,P))}
async function removeLines(list,id){let kept=0;
 for(const P of list){if(lv(P,id,'p')>0){kept++;continue}
  const d=structuredClone(P);delete d.id;delete d.lines[id];await queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).set(d))}
 toast(kept?`Van de lijsten gehaald, behalve bij ${kept} event(s) waar het al gepickt is.`:'Van de lijsten gehaald.')}

const cmpv=(x,y)=>typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'nl',{numeric:true,sensitivity:'base'});
function sortIds(ids,val,key,dir){return[...ids].sort((a,b)=>cmpv(val(a,key),val(b,key))*dir||cmpv(art(a).name,art(b).name))}
const codeKey=a=>(a.loc||'')+' '+(a.code||'~');
const SORT_EVENT={plan:[['cat','Categorie'],['name','Naam'],['loc','Plek in de loods'],['q','Aantal'],['free','Vrij'],['lvl','Knelpunten eerst'],['type','Type']],
 pick:[['cat','Categorie'],['loc','Plek in de loods'],['name','Naam'],['q','Nodig'],['p','Gepickt'],['type','Type']],
 terug:[['cat','Categorie'],['loc','Plek in de loods'],['name','Naam'],['p','Mee'],['r','Terug'],['l','Kapot/zoek'],['type','Type']],
 laden:[['cat','Categorie']]};
const SORT_ART=[['cat','Categorie'],['name','Naam'],['loc','Plek in de loods'],['kg','Gewicht'],['type','Type']];
const sortSel=(opts,cur,ctx)=>`<label class="srtw">Sorteren op <select class="inp" id="srt" data-ctx="${ctx}">${opts.map(([k,v])=>`<option value="${k}"${cur===k?' selected':''}>${v}</option>`).join('')}</select></label><button class="btn" data-act="sdir" data-ctx="${ctx}" title="Volgorde omdraaien">${sdir[ctx]>0?'Oplopend ↑':'Aflopend ↓'}</button>`;
function lineVal(P,id,k){const a=art(id);switch(k){case'name':return a.name;case'loc':return codeKey(a);case'q':return lv(P,id,'q');case'p':return lv(P,id,'p');case'r':return rv(P,id);case'l':return lv(P,id,'l');case'type':return TYPES[a.type]||'';
 case'free':{const c=check(id,P);if(c)return c.av;if(!counted(a))return 1e9;return n(a.stock)-usage(id,P).block}
 case'lvl':{const c=check(id,P);return c?(c.lvl==='red'?0:c.lvl==='or'?1:2):3}default:return a.cat||''}}
function listStock(){
 const ids=Object.keys(cat);let notC=0,outN=0;const U={};
 for(const id of ids){U[id]=usage(id,null);if(!counted(cat[id]))notC++;if(U[id].out)outN++}
 $('#head').innerHTML=`<div class="k"><div><b>${ids.length}</b><span>artikelen</span></div><div><b>${notC}</b><span>nog niet geteld</span></div><div><b>${outN}</b><span>artikelen nu uit</span></div></div>`;
 const vis=ids.filter(id=>match(id)&&stelOk(id)&&kindOk(id)&&(!ftype||cat[id].type===ftype)&&(!onlyOpen||!counted(cat[id])));
 if(ready&&!ids.length){$('#list').innerHTML=`<div class="empty">De catalogus is nog leeg. Voeg een artikel toe.</div>`;return}
 if(!vis.length){$('#list').innerHTML=`<div class="empty">Niets gevonden.</div>`;return}
 const V=(id,k)=>{const a=cat[id],u=U[id],st=n(a.stock);switch(k){case'cat':return a.cat||'';case'loc':return a.loc||'';case'code':return a.code||'~';case'stock':return counted(a)?st:-1;case'out':return u.out;case'resv':return u.resv;case'free':return counted(a)?st-u.out-u.resv:-1e9;default:return a.name}};
 const k=srt.voorraad,d=sdir.voorraad,list=sortIds(vis,V,k,d);
 const th=(key,label,cl)=>`<th${cl?` class="${cl}"`:''} aria-sort="${k===key?(d>0?'ascending':'descending'):'none'}"><button class="sth${k===key?' on':''}" data-act="sortcol" data-k="${key}">${label}${k===key?(d>0?' ↑':' ↓'):''}</button></th>`;
 let h=`<p class="help">Klik op een kolomkop om daarop te sorteren. Klik nog een keer om de volgorde om te draaien.</p><table class="stack vt"><thead><tr>${th('name','Artikel')}${th('cat','Categorie')}${th('loc','Locatie')}${th('code','Stelling · vak · laag')}${th('stock','Totaal','n')}${th('out','Uit','n')}${th('resv','Gereserveerd','n')}${th('free','Vrij','n')}<th></th></tr></thead><tbody>`;
  for(const id of list){const a=cat[id],u=U[id],st=n(a.stock),free=st-u.out-u.resv-u.def,ok=counted(a);
   h+=`<tr data-aid="${esc(id)}"><td class="vart">${thumb(a,id,'vth')}<div><b>${esc(a.name)}</b><small class="dim" style="display:block;font-size:13px">${esc(TYPES[a.type]||'')}${unitOf(a)==='stuks'?'':' · per '+unitOf(a)}${isHuur(a)&&a.verh?' · '+esc(a.verh):''}${n(a.buy)?' · bijkopen: '+n(a.buy):''}${u.lend?' · uitgeleend: '+u.lend:''}${u.def?' · kapot: '+u.def:''}</small>${onlyTag(a)}</div></td>
   <td>${esc(a.cat||'')}</td>
   <td><input class="inp" data-f="loc" value="${esc(a.loc||'')}" aria-label="Locatie"></td>
   <td>${isLoods(a)?codeSel(a,false):'<span class="dim">n.v.t.</span>'}</td>
   <td class="n"><input class="inp sm" data-f="stock" inputmode="numeric" value="${ok?st:''}" placeholder="tel" aria-label="Totaal"></td>
   <td class="n">${u.out||'<span class="dim">0</span>'}</td><td class="n">${u.resv||'<span class="dim">0</span>'}</td>
   <td class="n">${ok?`<span class="free${free<0?' neg':''}">${free}</span>`:'<span class="dim">—</span>'}</td>
   <td class="n"><a class="btn" style="display:inline-block;min-height:0" href="#a-${esc(id)}" data-go="${esc(id)}" aria-label="Wijzig ${esc(a.name)}">Wijzig</a></td></tr>`}
  h+='</tbody></table>';
 $('#list').innerHTML=h}

/* ---------- overzicht: alle picklists naast de voorraad ---------- */
function ovData(){const evs=active(),rows=[];
 for(const id of Object.keys(cat)){const a=cat[id];let tot=0,peak=0,worst='';
  const cells=evs.map(P=>{const ln=P.lines?.[id];if(!ln)return null;const q=lv(P,id,'q');if(!q&&ln.dec!=='afw')return null;tot+=q;const c=check2(id,P);
   if(c){peak=Math.max(peak,q+c.block);if(c.lvl==='red')worst='red';else if(c.lvl==='or'&&worst!=='red')worst='or'}return{P,q,c,ln}});
  const ok=counted(a)&&!isHuur(a);
  rows.push({id,a,cells,tot,peak,worst,ok,short:ok?Math.max(0,peak-n(a.stock)):0})}
 return{evs,rows}}
function ovRows(D){return D.rows.filter(r=>match(r.id)&&(!fcat||(r.a.cat||'')===fcat)&&(ovAll||r.tot>0||r.cells.some(Boolean))&&(!onlyOpen||r.worst)).sort((x,y)=>cmpv(x.a.cat||'',y.a.cat||'')||cmpv(x.a.name,y.a.name))}
const ovStatus=r=>isHuur(r.a)?'Huur':!counted(r.a)?'Niet geteld':r.worst==='red'?'Tekort '+r.short:r.worst==='or'?'Krap':'Genoeg';
function listOverview(){const L=$('#list'),D=ovData(),F=$('#flt');
 const red=D.rows.filter(r=>r.worst==='red').length,orn=D.rows.filter(r=>r.worst==='or').length,nc=D.rows.filter(r=>r.tot>0&&!counted(r.a)&&!isHuur(r.a)).length,linked=D.evs.filter(P=>P.sheet).length;
 $('#head').innerHTML=`<div class="k"><div><b>${red}</b><span>artikelen met een tekort</span></div><div><b>${orn}</b><span>krap (${BUF} dagen ervoor in gebruik)</span></div><div><b>${nc}</b><span>aangevraagd, maar nog niet geteld</span></div><div><b>${D.evs.length}</b><span>lopende events, ${linked} gekoppeld aan een sheet</span></div></div>`;
 if(F){const cats=[...new Set(D.rows.map(r=>r.a.cat||''))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'nl'));
  F.innerHTML=`<span class="fl-l">Filter</span><select class="inp${fcat?' fon':''}" id="fc" aria-label="Alle categorieën"><option value="">Alle categorieën</option>${cats.map(c=>`<option value="${esc(c)}"${fcat===c?' selected':''}>${esc(c)}</option>`).join('')}</select>`}
 const buy=Object.keys(cat).filter(k=>n(cat[k].buy)>0).sort((a,b)=>cmpv(cat[a].name,cat[b].name));
 let h=buy.length?`<section class="buyp"><h2>Bijkooplijst</h2>${buy.map(k=>`<div class="byr" data-aid="${esc(k)}"><span><b>${n(cat[k].buy)} × ${esc(cat[k].name)}</b> <span class="dim">${esc(cat[k].cat||'')} · nu ${counted(cat[k])?n(cat[k].stock):'niet geteld'}</span></span><button class="btn" data-act="bought">Gekocht, bij voorraad optellen</button><button class="btn" data-act="buyx">Van de lijst halen</button></div>`).join('')}</section>`:'';
 if(ready&&!D.evs.length){L.innerHTML=h+`<div class="gate"><h2>Nog geen lopende events</h2><p>Zodra er events met een picklist zijn, komen ze hier naast elkaar te staan.</p><a class="back" href="#events">Naar de events</a></div>`;return}
 const rows=ovRows(D);
 if(!rows.length){L.innerHTML=h+`<div class="gate"><h2>${onlyOpen?'Geen knelpunten':'Niets gevonden'}</h2><p>${onlyOpen?'Alles wat is aangevraagd, kan op de eventdatums mee.':'Pas je zoekopdracht of filter aan.'}</p></div>`;return}
 h+=`<div class="ovw"><table class="ov"><thead><tr><th class="st0">Artikel</th><th class="n">In bezit</th>${D.evs.map(P=>`<th class="n ev"><a href="#p-${esc(P.id)}">${esc(P.name)}</a><small>${P.start?esc(fmtD(P.start,P.end)):'geen datum'}</small></th>`).join('')}<th class="n">Gevraagd</th><th class="n">Piek tegelijk</th><th>Status</th></tr></thead><tbody>`;
 for(const r of rows){const a=r.a,st=ovStatus(r),bad=r.worst==='red';
  h+=`<tr data-aid="${esc(r.id)}"><td class="st0"><b>${esc(a.name)}</b><small>${esc(a.cat||'')}${unitOf(a)==='stuks'?'':' · per '+unitOf(a)}</small></td><td class="n">${isHuur(a)?'<span class="dim">huur</span>':counted(a)?n(a.stock):'<span class="dim">—</span>'}</td>`
  +r.cells.map(c=>c?`<td class="n"><button class="ovc${c.c&&c.c.lvl?' lv-'+c.c.lvl:''}" data-act="ovcell" data-pid="${esc(c.P.id)}" title="${c.c?'Vrij voor dit event: '+c.c.av:isHuur(a)?'Huur':'Niet geteld'}" aria-label="${esc(a.name)} voor ${esc(c.P.name)}: ${c.q}">${c.q}${c.ln.dec==='afw'?`<small>van ${n(c.ln.req)}</small>`:''}</button></td>`:'<td class="n dim">·</td>').join('')
  +`<td class="n">${r.tot}</td><td class="n">${r.ok?r.peak:'<span class="dim">—</span>'}</td><td class="stt">${bad?`<b class="t">${esc(st)}</b>`:st==='Krap'?`<b class="o">${st}</b>`:`<span class="dim">${esc(st)}</span>`}${n(a.buy)?` <span class="chip">bijkopen: ${n(a.buy)}</span>`:bad?`<button class="btn" data-act="buy">Bijkopen</button>`:''}</td></tr>`}
 L.innerHTML=h+'</tbody></table></div>'}
function ovTsv(){const D=ovData(),rows=ovRows(D),c=v=>String(v??'').replace(/[\t\n\r]+/g,' ');
 const out=[['Artikel','Categorie','In bezit',...D.evs.map(P=>P.name+(P.start?' ('+fmtD(P.start,P.end)+')':'')),'Gevraagd','Piek tegelijk','Status','Bijkopen'].map(c).join('\t')];
 for(const r of rows)out.push([r.a.name,r.a.cat||'',isHuur(r.a)?'huur':counted(r.a)?n(r.a.stock):'',...r.cells.map(x=>x?x.q:''),r.tot,r.ok?r.peak:'',ovStatus(r),n(r.a.buy)||''].map(c).join('\t'));
 return out.join('\n')}

/* ---------- gekoppelde artikelen ---------- */
function relMissing(P,id){return relOf(cat[id]).filter(x=>allowed(cat[x],P)&&(!P.lines?.[x]||(!lv(P,x,'q')&&!lv(P,x,'p'))))}
function addRel(pidX,ids){const P=proj(pidX);if(!P||!ids.length)return;const patch={};for(const x of ids)patch[x]=P.lines?.[x]?{q:1}:{q:1,p:0,r:0,l:0,n:''};
 return queue('projects/'+pidX,()=>db.collection('projects').doc(pidX).update({lines:patch})).then(()=>{toast(ids.length===1?cat[ids[0]].name+' toegevoegd':ids.length+' artikelen toegevoegd');kickSync(pidX)})}

/* ---------- uitleen buiten een weekend om, en kapot ----------
   ledger/main is alleen voor beheerders leesbaar. De aantallen worden bijgehouden in de catalogus, zodat ze meetellen in wat er vrij is. */
let ledger={loans:{},defs:{}},ledgerExists=false,ledgerLoaded=false,ledAll=false,recT;
const ledList=k=>Object.entries(ledger[k]||{}).filter(([,v])=>v&&v.aid&&!v.x).map(([id,v])=>Object.assign({id},v)).sort((a,b)=>cmpv(b.at||'',a.at||''));
const loanOpen=l=>!l.back&&n(l.n)>0,defOpen=d=>(d.st||'open')==='open';
function saveLedger(patch){const ref=db.doc('ledger/main');return queue('ledger/main',()=>ledgerExists?ref.update(patch):ref.set(patch).then(()=>{ledgerExists=true}))}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function importDefs(){for(const P of projects){if(P.shadow||P.template)continue;for(const aid in P.lines||{}){const d=P.lines[aid]&&P.lines[aid].def;if(!d||d.imp||!cat[aid])continue;
   const lid='p_'+P.id+'_'+aid,cur=(ledger.defs||{})[lid],k=n(d.n),free=!cur||cur.x||defOpen(cur);
   if(k>0&&free)saveLedger({defs:{[lid]:{aid,n:k,note:d.note||'',by:d.by||'',at:d.at||new Date().toISOString(),st:'open',done:'',x:false,src:P.id}}});
   else if(!k&&cur&&!cur.x&&defOpen(cur))saveLedger({defs:{[lid]:{x:true}}});
   saveLine(P.id,aid,{def:{imp:true}})}}}
function reconcile(){clearTimeout(recT);recT=setTimeout(()=>{if(!isAdmin()||!ledgerLoaded||!catExists||!db)return;importDefs();const want={};
  for(const l of ledList('loans'))if(loanOpen(l)&&cat[l.aid])(want[l.aid]=want[l.aid]||{lend:{},def:0}).lend[l.id]={n:n(l.n),to:l.to||''};
  for(const d of ledList('defs'))if(defOpen(d)&&cat[d.aid])(want[d.aid]=want[d.aid]||{lend:{},def:0}).def+=n(d.n);
  const patch={};
  for(const id in cat){const w=want[id]||{lend:{},def:0},cur=cat[id].lend&&typeof cat[id].lend==='object'?cat[id].lend:{},p={};let ch=false;const lp={};
   for(const k in w.lend){const c=cur[k];if(!c||n(c.n)!==w.lend[k].n||(c.to||'')!==w.lend[k].to){lp[k]=w.lend[k];ch=true}}
   for(const k in cur)if(!w.lend[k]&&n(cur[k]&&cur[k].n)>0){lp[k]={n:0,to:''};ch=true}
   if(ch)p.lend=lp;if(defN(cat[id])!==w.def)p.def=w.def;if(Object.keys(p).length)patch[id]=p}
  if(Object.keys(patch).length)saveItems(patch)},250)}
const artOpts=()=>`<datalist id="lart">${Object.values(cat).sort((a,b)=>cmpv(a.name,b.name)).map(a=>`<option value="${esc(a.name+' · '+a.cat)}">`).join('')}</datalist>`;
const artVal=id=>cat[id]?cat[id].name+' · '+cat[id].cat:'';
function loanDialog(aid){dialog(`<h2>Uitleen</h2><p>Voor iets dat buiten een weekend om wordt opgehaald.</p><label>Artikel<input class="inp" name="art" list="lart" required value="${esc(artVal(aid))}" placeholder="Typ om te zoeken"></label>${artOpts()}
  <div class="two"><label>Aantal<input class="inp" name="n" inputmode="numeric" value="1"></label><label>Terug uiterlijk <small>(leeg = onbekend)</small><input class="inp" type="date" name="to" min="${today}"></label></div>
  <label>Door wie <small>(alleen de naam)</small><input class="inp" name="who" required autocomplete="off"></label><label>Waarvoor <small>(mag leeg)</small><input class="inp" name="note"></label>`,fd=>{
  const x=artByLabel(fd.art),k=n(fd.n),who=(fd.who||'').trim().slice(0,80);if(!x)return toast('Kies een artikel uit de lijst.');if(!k)return toast('Vul een aantal in.');if(!who)return toast('Vul in wie het meeneemt.');
  saveLedger({loans:{[newId()]:{aid:x,n:k,who,from:today,to:fd.to||'',note:(fd.note||'').trim().slice(0,300),by:me.id,at:new Date().toISOString(),back:''}}}).then(()=>toast(k+' × '+cat[x].name+' uitgeleend aan '+who+'.'))})}
function defDialog(aid){dialog(`<h2>Kapot melden</h2><p>Kapotte stuks tellen niet meer mee als vrij, tot ze gerepareerd of afgeschreven zijn.</p><label>Artikel<input class="inp" name="art" list="lart" required value="${esc(artVal(aid))}" placeholder="Typ om te zoeken"></label>${artOpts()}
  <label>Aantal<input class="inp" name="n" inputmode="numeric" value="1"></label><label>Wat is er mis<input class="inp" name="note" required></label>`,fd=>{
  const x=artByLabel(fd.art),k=n(fd.n);if(!x)return toast('Kies een artikel uit de lijst.');if(!k)return toast('Vul een aantal in.');
  saveLedger({defs:{[newId()]:{aid:x,n:k,note:(fd.note||'').trim().slice(0,300),by:me.id,at:new Date().toISOString(),st:'open',done:''}}}).then(()=>toast(k+' × '+cat[x].name+' als kapot gemeld.'))})}
function listLedger(){const L=$('#list'),ln=ledList('loans'),df=ledList('defs'),lo=ln.filter(loanOpen),dop=df.filter(defOpen),late=lo.filter(l=>l.to&&l.to<today);
 const sum=l=>l.reduce((t,x)=>t+n(x.n),0);
 $('#head').innerHTML=`<div class="k"><div><b>${sum(lo)}</b><span>stuks uitgeleend, ${lo.length} keer</span></div><div><b${late.length?' class="c-red"':''}>${late.length}</b><span>te laat terug</span></div><div><b>${sum(dop)}</b><span>stuks kapot</span></div></div>`;
 const an=x=>cat[x.aid]?`<a href="#a-${esc(x.aid)}">${esc(cat[x.aid].name)}</a>`:'<span class="dim">verwijderd artikel</span>';
 const lrow=l=>{const open=loanOpen(l),lt=open&&l.to&&l.to<today;return`<div class="lrow${open?'':' off'}" data-lid="${esc(l.id)}"><div class="la"><b>${uNum(n(l.n),cat[l.aid])} × ${an(l)}</b><small>${esc(l.who||'')}${l.note?' · '+esc(l.note):''}</small></div>
   <div class="lw"><span>sinds ${esc(fmtS(l.from))}</span>${open?(l.to?`<span${lt?' class="c-red"':''}>${lt?'te laat, moest terug op ':'terug uiterlijk '}${esc(fmtS(l.to))}</span>`:'<span class="dim">geen einddatum</span>'):`<span class="dim">terug op ${esc(fmtS(l.back))}</span>`}</div>
   <div class="acts">${open?'<button class="btn" data-act="lback">Terug</button>':''}<button class="x" data-act="lx" aria-label="Uitleen verwijderen">×</button></div></div>`};
 const drow=d=>{const open=defOpen(d);return`<div class="lrow${open?'':' off'}" data-did="${esc(d.id)}"><div class="la"><b>${uNum(n(d.n),cat[d.aid])} × ${an(d)}</b><small>${esc(d.note||'')}</small></div>
   <div class="lw"><span>gemeld op ${esc(fmtS((d.at||'').slice(0,10)))} door ${esc(pname(d.by||''))}${d.src&&proj(d.src)?' · bij '+esc(proj(d.src).name):''}</span>${open?'':`<span class="dim">${d.st==='rep'?'gerepareerd':'afgeschreven'} op ${esc(fmtS(d.done))}</span>`}</div>
   <div class="acts">${open?'<button class="btn" data-act="drep">Gerepareerd</button><button class="btn" data-act="dweg">Afschrijven</button>':''}<button class="x" data-act="dx" aria-label="Melding verwijderen">×</button></div></div>`};
 const a=ledAll?ln:lo,b=ledAll?df:dop;
 L.innerHTML=`<section class="lsec"><h2>Uitgeleend</h2>${a.length?a.map(lrow).join(''):'<p class="dim">Er is nu niets uitgeleend buiten een weekend om.</p>'}</section>
  <section class="lsec"><h2>Kapot</h2>${b.length?b.map(drow).join(''):'<p class="dim">Er staat nu niets als kapot gemeld.</p>'}</section>`}

/* ---------- alle meldingen op één plek (beheerders) ---------- */
let alOpen=false,alNext=false,afilter='';
const ALT=[['sync','Gelijkzetten lukt niet','red'],['tekort','Tekort op de eventdatums','red'],['late','Uitleen te laat terug','red'],['conf','Op twee plekken gewijzigd','or'],['unm','Niet herkend in de catalogus','or'],['huur','Huur nog bestellen','or'],['kapot','Kapot',''],['gone','Niet meer in de productiesheet',''],['rel','Hoort erbij, staat niet op de lijst',''],['tel','Aangevraagd, nog niet geteld',''],['fl','Weekend zonder facilitair leider','']];
function alerts(){const out=[],add=(t,txt,href,P,alo)=>out.push({t,txt,href,pid:P?P.id:'',pn:P?P.name:'',alo:!!alo});
 for(const P of active()){const y=P.sheet?sst(P.id):null,h='#p-'+P.id;
  if(y){if(y.err)add('sync',esc(y.err),h,P,1);if(y.addErr)add('sync',y.addErr+' artikel(en) konden niet aan de sheet worden toegevoegd',h,P,1);
   for(const c of y.conf)add('conf',`<b>${esc(art(c.aid).name)}</b> · sheet: ${esc(c.S||'leeg')}, app: ${n(c.A)}`,h,P,1);
   for(const u of y.unm)add('unm',`<b>${esc(u.name)}</b> <span class="dim">${esc(u.raw)}</span>`,h,P,1);
   if(y.gone.length)add('gone',`${y.gone.length} artikel(en): ${y.gone.slice(0,4).map(a=>esc(art(a).name)).join(', ')}${y.gone.length>4?' …':''}`,h,P,1)}
  const noCnt=[];
  for(const k in P.lines||{}){const a=cat[k];if(!a)continue;const q=lv(P,k,'q');if(!q)continue;
   if(isHuur(a)){if(!P.lines[k].ord)add('huur',`<b>${uNum(q,a)} × ${esc(a.name)}</b> <span class="dim">${esc(a.verh||'verhuurder nog onbekend')}</span>`,h,P);continue}
   if(!counted(a)){noCnt.push(a.name);continue}
   const c=check2(k,P);if(c&&c.lvl==='red')add('tekort',`<b>${esc(a.name)}</b> · gevraagd ${uNum(q,a)}, vrij ${c.av}${c.x?' · '+esc(c.x):''}`,'#overzicht',P);
   const ms=relMissing(P,k);if(ms.length)add('rel',`<b>${esc(a.name)}</b> zonder ${ms.map(x=>esc(cat[x].name)).join(', ')}`,h,P)}
  if(noCnt.length)add('tel',`${noCnt.length} artikel(en): ${noCnt.slice(0,4).map(esc).join(', ')}${noCnt.length>4?' …':''}`,'#voorraad',P);
  if(!flOf(P).length)add('fl','Nog niemand gekoppeld','#profielen',P)}
 for(const l of ledList('loans'))if(loanOpen(l)&&l.to&&l.to<today&&cat[l.aid])add('late',`<b>${uNum(n(l.n),cat[l.aid])} × ${esc(cat[l.aid].name)}</b> · ${esc(l.who||'')}, moest terug op ${esc(fmtS(l.to))}`,'#uitleen',null);
 for(const d of ledList('defs'))if(defOpen(d)&&cat[d.aid])add('kapot',`<b>${uNum(n(d.n),cat[d.aid])} × ${esc(cat[d.aid].name)}</b> <span class="dim">${esc(d.note||'')}</span>`,'#uitleen',null);
 return out}
function listAlerts(){const L=$('#list'),all=alerts(),evs=active().filter(P=>all.some(x=>x.pid===P.id)),cntL=l=>all.filter(x=>(ALT.find(t=>t[0]===x.t)||[])[2]===l).length;
 $('#head').innerHTML=`<div class="k"><div><b${cntL('red')?' class="c-red"':''}>${cntL('red')}</b><span>dringend</span></div><div><b${cntL('or')?' class="c-or"':''}>${cntL('or')}</b><span>actie nodig</span></div><div><b>${cntL('')}</b><span>ter info</span></div></div>`;
 const opt=(v,l)=>`<option value="${esc(v)}"${v===afilter?' selected':''}>${esc(l)}</option>`,sf=$('#aflt');
 if(sf&&document.activeElement!==sf)sf.innerHTML=opt('','Alle meldingen ('+all.length+')')+opt('-','Niet aan een weekend gebonden')+evs.map(P=>opt(P.id,P.name)).join('');
 const rows=all.filter(x=>!afilter||(afilter==='-'?!x.pid:x.pid===afilter));
 if(!rows.length){L.innerHTML=`<div class="gate"><h2>${all.length?'Geen meldingen in deze selectie':'Geen meldingen'}</h2><p>${all.length?'Kies hierboven een andere selectie.':'Er is nu niets dat aandacht vraagt.'}</p></div>`;return}
 L.innerHTML=ALT.map(([t,label,lvl])=>{const r=rows.filter(x=>x.t===t);return r.length?`<section class="lsec"><h2${lvl?` class="c-${lvl}"`:''}>${label} <small>${r.length}</small></h2>${r.map(x=>`<a class="alr" href="${esc(x.href)}"${x.alo?' data-alo':''} data-t="${t}"><span>${x.txt}</span><span class="dim">${esc(x.pn)}</span><span class="go">Openen</span></a>`).join('')}</section>`:''}).join('')}

/* ---------- opmerkingen van beheerders ----------
   Eén document (notes/main) dat de database alleen aan beheerders laat zien. */
let notes={},notesExists=false,nfilter='';
const noteList=()=>Object.entries(notes).filter(([,v])=>v&&v.t&&!v.x).map(([id,v])=>Object.assign({id},v)).sort((a,b)=>cmpv(b.at,a.at));
function saveNote(id,v){const ref=db.doc('notes/main');return queue('notes/main',()=>notesExists?ref.update({items:{[id]:v}}):ref.set({items:{[id]:v}}).then(()=>{notesExists=true}))}
function addNote(t,pid,aid,k){t=String(t||'').trim().slice(0,2000);if(!t||!isAdmin())return Promise.resolve();return saveNote(Date.now().toString(36)+Math.random().toString(36).slice(2,6),{t,by:me.id,at:new Date().toISOString(),pid:pid||'',aid:aid||'',k:k||''})}
const fmtAt=s=>{const d=new Date(s);return isNaN(d)?'':d.toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric'})+', '+d.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'})};
function noteHtml(x){const P=x.pid&&proj(x.pid),a=x.aid&&cat[x.aid],nm=pname(x.by||'');
 return`<div class="nrow" data-nid="${esc(x.id)}"><span class="av" aria-hidden="true">${esc(initials(nm))}</span><div><div class="nmeta"><b>${esc(nm)}</b><span class="dim">${esc(fmtAt(x.at))}</span>${x.pid?(P?`<a href="#p-${esc(x.pid)}">${esc(P.name)}</a>`:'<span class="dim">verwijderd event</span>'):'<span class="dim">Algemeen</span>'}${a?`<a href="#a-${esc(x.aid)}">${esc(a.name)}</a>`:''}${x.k==='dec'?'<span class="chip">besluit</span>':''}</div><p>${esc(x.t)}</p></div>
  ${x.by===me.id||isSuper()?`<button class="x" data-act="ndel" aria-label="Opmerking verwijderen">×</button>`:'<span></span>'}</div>`}
function listNotes(){const L=$('#list'),all=noteList(),evs=projects.filter(P=>!P.shadow&&!P.template).sort((a,b)=>cmpv(a.closed?1:0,b.closed?1:0)||cmpv(a.start||'9',b.start||'9'));
 const opt=(v,l,cur)=>`<option value="${esc(v)}"${v===cur?' selected':''}>${esc(l)}</option>`;
 const sp=$('#npid');if(sp&&document.activeElement!==sp){const cur=sp.value;sp.innerHTML=opt('','Algemeen',cur)+evs.map(P=>opt(P.id,P.name+(P.closed?' (afgesloten)':''),cur)).join('')}
 const sf=$('#nflt');if(sf&&document.activeElement!==sf)sf.innerHTML=opt('','Alle opmerkingen ('+all.length+')',nfilter)+opt('-','Algemeen',nfilter)+opt('!','Alleen besluiten',nfilter)+evs.filter(P=>all.some(x=>x.pid===P.id)).map(P=>opt(P.id,P.name,nfilter)).join('');
 const rows=all.filter(x=>!nfilter||(nfilter==='-'?!x.pid:nfilter==='!'?x.k==='dec':x.pid===nfilter));
 L.innerHTML=rows.length?rows.map(noteHtml).join(''):`<div class="gate"><h2>${all.length?'Geen opmerkingen in deze selectie':'Nog geen opmerkingen'}</h2><p>${all.length?'Kies hierboven een andere selectie.':'Plaats hierboven de eerste, of ken in het overzicht een aantal toe.'}</p></div>`}

/* ---------- profielen ---------- */
function listProfiles(){const L=$('#list'),ids=Object.keys(roles).filter(u=>roles[u]&&ROLE[roles[u].role]),evs=active(),can=isAdmin();
 ids.sort((a,b)=>cmpv(roles[a].role,roles[b].role)||cmpv(pname(a),pname(b)));
 const top='';
 if(!ids.length){L.innerHTML=top+`<div class="gate"><h2>Nog geen profielen toegewezen</h2><p>Vul hierboven een e-mailadres en naam in.</p></div>`;return}
 L.innerHTML=top+ids.map(u=>{const r=roles[u],ev=Array.isArray(r.events)?r.events:[],nm=pname(u);
  return`<div class="prow" data-uid="${esc(u)}"><span class="av" aria-hidden="true">${esc(initials(nm))}</span><div class="pn">${esc(nm)}${u===me.id?' <span class="dim">(jij)</span>':''}<small class="dim" style="display:block;font-size:14px">${esc(u)}</small></div>
  <select class="inp" data-rf="role" aria-label="Profiel van ${esc(nm)}"${can&&u!==me.id&&isSuper()?'':' disabled'}>${Object.entries(ROLE).map(([k,v])=>`<option value="${k}"${r.role===k?' selected':''}>${v}</option>`).join('')}</select>
  ${r.role==='fl'?(evs.length?`<div class="kset">${evs.map(P=>`<label class="chk"><input type="checkbox" class="rev" value="${esc(P.id)}"${ev.includes(P.id)?' checked':''}${can?'':' disabled'}> ${esc(P.name)}</label>`).join('')}</div>`:'<span class="dim" style="padding-top:10px">Er zijn nog geen lopende events om toe te wijzen.</span>'):`<div style="padding-top:10px"><span class="dim">Ziet alle weekenden, de voorraad en het overzicht.</span>${isSuper()&&u!==me.id?`<label class="chk"><input type="checkbox" class="rsup"${r.super?' checked':''}> Hoofdbeheerder: mag beheerders aanwijzen</label>`:r.super?' <span class="chip">hoofdbeheerder</span>':''}</div>`}
  ${can&&u!==me.id&&(r.role!=='beheerder'||isSuper())?`<button class="x" data-act="rdel" title="Profiel intrekken" aria-label="Profiel van ${esc(nm)} intrekken">×</button>`:'<span></span>'}</div>`}).join('')}
function saveRole(uid,r){return queue('roles/'+uid,()=>db.collection('roles').doc(uid).set({role:r.role==='beheerder'?'beheerder':'fl',events:Array.isArray(r.events)?r.events:[],name:r.name!==undefined?r.name:(roles[uid]&&roles[uid].name)||'',super:r.super!==undefined?!!r.super:!!(roles[uid]&&roles[uid].super)}))}
function headProject(P){const s=pstats(P),[st,cl]=status(P),adm=isAdmin();let flTxt='';
 const sp=syncPanel(P),mal=$('#mal');if(mal){const y=sst(P.id),cnt=P.sheet?(y.err?1:0)+(y.addErr?1:0)+y.conf.length+y.unm.length+(y.gone.length?1:0):0;
  const sb=sp?`<button type="button" class="malb" data-act="alerts" aria-expanded="${alOpen}" aria-controls="apan">${P.sheet?'Sheet en meldingen':'Productiesheet'}${cnt?` <b>${cnt}</b>`:''}</button>`:'';
  mal.innerHTML=adm?sb:(flMore?sb:'')+(P.template||P.closed?'':`<button type="button" class="malb" data-act="flmore" aria-expanded="${flMore}">${flMore?'Minder':'Meer'}${!flMore&&cnt?` <b>${cnt}</b>`:''}</button>`)}
 if(adm&&!P.template){const fl=flOf(P);ensureProfiles(fl);flTxt=fl.length?' · facilitair leider: '+fl.map(u=>esc(pname(u))).join(', '):' · <a class="lnk" href="#profielen">nog geen facilitair leider</a>'}
 $('#head').innerHTML=`<a class="back" href="#events">← Events</a>
 <h1>${esc(P.name)}</h1><p class="sub"><span class="chip st-${cl}">${st}</span> ${P.template?'':`${kImg(P.kind,24)}<span class="chip">${esc(P.kind||'Algemeen')}</span> ${kindLogos(P.kind,16)}`} &nbsp;${P.template?'Basis voor nieuwe events':P.start?esc(fmtD(P.start,P.end)):'Datum nog onbekend'}${P.place?' · '+esc(P.place):P.template?'':' · bestemming nog onbekend'}${adm&&!P.template&&!P.closed&&(!P.start||!P.place)?' · <button class="lnk" data-act="editproj">nu invullen</button>':''}${flTxt}</p>
 ${P.template?`<div class="note">Dit is een sjabloon: de aantallen tellen niet mee voor de voorraad. Maak een nieuw event en kies dit sjabloon om ervan te kopiëren.</div>`:''}
 ${P.closed?`<div class="note">Dit event is afgesloten op ${esc(fmtD(P.closedAt))}. De lijst is alleen nog te bekijken.</div>`:''}
 ${(()=>{const live=!P.template&&!P.closed,hl=live?huurLines(P):[],hn=hl.filter(k=>!P.lines[k].ord).length;let r=null,o=0;
  if(live&&P.start){r=0;for(const k in P.lines||{}){const c=check(k,P);if(c&&c.lvl==='red')r++;else if(c&&c.lvl==='or')o++}}
  const m=[],x=[];if(r!==null)m.push(`<div><b class="${r?'c-red':''}">${r}</b><span>niet beschikbaar</span></div>`);
  if(P.template){m.push(`<div><b>${s.c}</b><span>regels</span></div>`,`<div><b>${s.q}</b><span>stuks</span></div>`)}
  else{m.push(`<div><b>${s.p}</b><span>gepickt van ${s.q}</span></div>`,`<div><b>${s.r}</b><span>terug</span></div>`);
   if(hl.length)x.push(`<div><b class="${hn?'c-or':''}">${hn}</b><span>huur nog bestellen (van ${hl.length})</span></div>`);
   if(r!==null)x.push(`<div><b class="${o?'c-or':''}">${o}</b><span>krap (${BUF} dagen ervoor in gebruik)</span></div>`);
   x.push(`<div><b>${s.c}</b><span>regels</span></div>`,`<div><b>${s.q}</b><span>stuks gereserveerd</span></div>`,`<div><b>${s.l}</b><span>kapot/zoek/verbruikt</span></div>`)}
  return`<div class="k">${m.join('')}${kAll?x.join(''):''}</div>${x.length?`<button type="button" class="lnk kmore" data-act="kmore" aria-expanded="${kAll}">${kAll?'Minder cijfers':'Meer cijfers'}</button>`:''}`})()}
 ${sp?`<div id="apan"${alOpen?'':' hidden'}>${sp}</div>`:''}
 ${!P.template&&!P.closed&&mode==='terug'&&s.pt?(()=>{const dv=Object.keys(P.lines||{}).filter(k=>lv(P,k,'p')>0&&(lv(P,k,'l')>0||rv(P,k)!==lv(P,k,'p'))).length;
  return`<div class="bar-row"><button class="btn pri" data-act="close">Alles in één keer terugzetten</button>${dv?`<button class="btn" data-act="resetback">${dv} afwijking(en) wissen</button>`:''}<span class="dim" style="font-size:14px">${dv?`${dv} regel(s) wijken af; de rest gaat compleet terug.`:'Alles staat op compleet terug. Pas alleen aan wat kapot, zoek of verbruikt is.'}</span></div>`})():''}`;
 const f=$('#foot');if(!f)return;
 f.innerHTML=adm?`<button class="btn" data-act="editproj">Gegevens wijzigen</button>
 <button class="btn" data-act="delproj">Event verwijderen</button>`:''}

function stepper(f,v,ro,label){return ro?`<div><span class="lab">${label}</span><span class="ro">${v}</span></div>`:
 `<div><span class="lab">${label}</span><div class="stp"><button type="button" data-act="dec" data-f="${f}" aria-label="${label} min">−</button><input data-f="${f}" inputmode="numeric" value="${v}" aria-label="${label}"><button type="button" data-act="inc" data-f="${f}" aria-label="${label} plus">+</button></div></div>`}

const fmtKg=v=>v==null||v===''?'':String(v).replace('.',',')+' kg';
const photo=(a,cls)=>a.foto?`<img class="${cls}" src="${BLOB}${esc(a.foto)}" alt="${esc(a.name)}" loading="lazy">`:`<span class="${cls} nof">Geen foto</span>`;
const thumb=(a,id,cls)=>a.foto?`<button type="button" class="tb ${cls}" data-act="zoom" data-aid="${esc(id)}" aria-label="Foto van ${esc(a.name)} vergroten"><img src="${BLOB}${esc(a.foto)}" alt="" loading="lazy"></button>`:`<span class="tb ${cls} nof" aria-hidden="true"></span>`;
function listArticles(){
 const ids=Object.keys(cat),withF=ids.filter(id=>cat[id].foto).length,adm=isAdmin();
 $('#head').innerHTML=`<div class="k"><div><b>${ids.length}</b><span>artikelen</span></div><div><b>${withF}</b><span>met foto</span></div><div><b>${ids.length-withF}</b><span>nog zonder foto</span></div></div>`;
 const vis=ids.filter(id=>match(id)&&stelOk(id)&&kindOk(id)&&(!ftype||cat[id].type===ftype)&&(!onlyOpen||!cat[id].foto));
 if(ready&&!ids.length){$('#list').innerHTML=`<div class="empty">Nog geen artikelen. Voeg er een toe.</div>`;return}
 if(!vis.length){$('#list').innerHTML=`<div class="empty">Niets gevonden.</div>`;return}
 const AV=(id,k)=>{const a=cat[id];return k==='loc'?codeKey(a):k==='kg'?(a.kg==null?1e9:+a.kg):k==='type'?TYPES[a.type]||'':k==='cat'?a.cat||'':a.name};
 const ka=srt.artikelen,G=ka==='cat'?groupBy(sortIds(vis,AV,'name',sdir.artikelen)):new Map([['',sortIds(vis,AV,ka,sdir.artikelen)]]);
 let h='';for(const[c,list]of G){
  h+=`<section class="grp">${c?`<h2><span>${esc(c)}${adm?` <button class="lnk" data-act="rencat" data-cat="${esc(c)}">hernoemen</button>`:''}</span><small>${list.length}</small></h2>`:''}<div class="agrid">`;
  for(const id of list){const a=cat[id],spec=[fmtKg(a.kg),a.dim||'',isHuur(a)?'Verhuur: '+(a.verh||'onbekend'):''].filter(Boolean).map(esc).join(' · ');
   h+=`<a class="arow" href="#a-${esc(id)}" data-go="${esc(id)}" data-aid="${esc(id)}">${photo(a,'ath')}<span class="nm"><b>${codeTag(a)}${esc(a.name)}</b><small>${a.desc?esc(a.desc.length>90?a.desc.slice(0,88)+'…':a.desc):'<i>Nog geen omschrijving</i>'}</small><small>${spec||'Gewicht en afmeting nog leeg'}</small>${onlyTag(a)}</span></a>`}
  h+='</div></section>'}
 $('#list').innerHTML=h}
function renderArticle(id){const L=$('#list'),a=cat[id],adm=isAdmin();
 if(!a){L.innerHTML=ready?`<a class="back" href="#artikelen">← Artikelen</a><div class="empty">Dit artikel bestaat niet (meer).</div>`:'';return}
 const u=usage(id,null),st=n(a.stock),ok=counted(a),used=visible().filter(P=>!P.closed&&!P.template&&P.lines?.[id]);
 const up=busy===id;
 const camBtns=!adm?'':assets?`<div class="bar-row">
   <label class="btn pri"${up?' aria-disabled="true"':''}><input class="cam" type="file" accept="image/*" capture="environment" hidden${up?' disabled':''}>${up?'Foto uploaden…':a.foto?'Nieuwe foto maken':'Foto maken'}</label>
   <label class="btn"><input class="cam" type="file" accept="image/*" hidden${up?' disabled':''}>Kies uit bestanden</label>
   ${a.foto?'<button class="btn" data-act="rmphoto">Foto verwijderen</button>':''}</div>`
  :`<p class="help">Foto's toevoegen is in deze weergave niet beschikbaar.</p>`;
 L.innerHTML=`${back&&back.aid===id?`<a class="back" href="#${back.route}">← Terug naar ${back.route==='voorraad'?'Voorraad':'Artikelen'}</a>`:'<a class="back" href="#artikelen">← Artikelen</a>'}
 <div class="adet" data-aid="${esc(id)}">
  <div class="aph">${photo(a,'big')}${camBtns}</div>
  <div class="afl">
   <h1>${esc(a.name)}</h1>
   <div class="k"><div><b>${ok?st-u.out-u.resv-u.def:'—'}</b><span>vrij</span></div><div><b>${ok?st:'—'}</b><span>totaal</span></div><div><b>${u.out}</b><span>uit</span></div><div><b>${u.resv}</b><span>gereserveerd</span></div></div>
   ${u.lend||u.def?`<p class="help" style="margin:0">Hiervan ${esc(offTxt(u.lend,u.def))}${adm?' · <a href="#uitleen">bekijken</a>':''}.</p>`:''}
   ${adm?`<div class="bar-row" style="margin:0"><button class="btn" data-act="lnew">Uitlenen</button><button class="btn" data-act="dnew">Kapot melden</button></div>`:''}
   <div class="lc"><span class="lct">Hoort erbij <small>(wie dit artikel meeneemt, heeft deze ook nodig)</small></span>
    <div class="rels">${relOf(a).map(x=>`<span class="relc"><a href="#a-${esc(x)}">${esc(cat[x].name)}</a>${adm?`<button type="button" class="x" data-act="relx" data-rid="${esc(x)}" aria-label="${esc(cat[x].name)} loskoppelen">×</button>`:''}</span>`).join('')||'<span class="dim">Nog niets gekoppeld.</span>'}</div>
    ${adm?`<input class="inp" id="reladd" list="rels" placeholder="+ Artikel koppelen (typ om te zoeken)" aria-label="Artikel koppelen"><datalist id="rels">${Object.entries(cat).filter(([x])=>x!==id&&!relOf(a).includes(x)).map(([,b])=>`<option value="${esc(b.name+' · '+b.cat)}">`).join('')}</datalist>`:''}</div>
   <label>Naam<input class="inp" data-f="name" value="${esc(a.name)}"></label>
   <label>Omschrijving<textarea class="inp" data-f="desc" rows="3" placeholder="Wat is het, waar let je op, wat hoort erbij?">${esc(a.desc||'')}</textarea></label>
   <div class="two"><label>Gewicht (kg)<input class="inp" data-f="kg" inputmode="decimal" placeholder="bv. 2,5" value="${a.kg==null?'':esc(String(a.kg).replace('.',','))}"></label>
   <label>Afmeting<input class="inp" data-f="dim" placeholder="bv. 60 × 40 × 30 cm" value="${esc(a.dim||'')}"></label></div>
   <div class="two"><label>Categorie<input class="inp" data-f="cat" list="cats" value="${esc(a.cat||'')}"></label>
   <label>Type<select class="inp" data-f="type">${Object.entries(TYPES).map(([k,v])=>`<option value="${k}"${a.type===k?' selected':''}>${v}</option>`).join('')}</select></label></div>
   <div class="two"><label>Eenheid <small>(waarin je de aantallen telt)</small>${unitSel(a,'data-f="unit"')}</label><span></span></div>
   ${isHuur(a)?`<div class="two"><label>Verhuurder<input class="inp" data-f="verh" list="verhs" placeholder="bv. Verhuurbedrijf De Vries" value="${esc(a.verh||'')}"></label><label>Contact verhuurder<input class="inp" data-f="vcon" placeholder="telefoon of e-mail" value="${esc(a.vcon||'')}"></label></div>`:''}
   <div class="two"><label>Locatie<input class="inp" data-f="loc" value="${esc(a.loc||'')}"></label>
   ${isLoods(a)?`<div class="lc"><span class="lct">Plek in de loods</span>${codeSel(a,true)}</div>`:'<span></span>'}</div>
   <div class="lc"><span class="lct">Alleen voor deze eventsoorten <small>(niets aangevinkt = voor alle events)</small></span>
    ${kindGroups().map(({b,ks})=>`<div class="kg"><span class="kgh">${b?logo(b.id,16):'<span class="dim">Zonder label</span>'}</span><div class="kset">${ks.map(k=>`<label class="chk"><input type="checkbox" class="kk" value="${esc(k)}"${onlyOf(a).includes(k)?' checked':''}> ${kImg(k,16)}${esc(k)}</label>`).join('')}</div></div>`).join('')||'<span class="dim">Nog geen eventsoorten.</span>'}
    ${adm?`<div class="bar-row" style="margin:4px 0 0"><input class="inp grow" id="newkind" placeholder="Nieuwe eventsoort"><select class="inp" id="newbrand" aria-label="Label">${brandOpts('')}</select><button class="btn" data-act="addkind">Toevoegen en aanvinken</button></div>`:''}</div>
   <div class="two"><label>Totaal in bezit<input class="inp" data-f="stock" inputmode="numeric" placeholder="nog tellen" value="${ok?st:''}"></label><span></span></div>
   ${used.length?`<p class="help">Staat op de lijst van: ${used.map(P=>`<a class="back" href="#p-${esc(P.id)}">${esc(P.name)}</a>`).join(', ')}</p>`:''}
  </div></div>`;
 if(!adm)L.querySelectorAll('.afl input,.afl select,.afl textarea').forEach(x=>{x.disabled=true})}
function listKinds(){const use=k=>[projects.filter(P=>P.kind===k).length,Object.values(cat).filter(a=>onlyOf(a).includes(k)).length];
 const row=k=>{const[e,a]=use(k),bs=brandsOf(k),has=!!klId(k),up=kbusy===k;return`<div class="krow"><div class="kname">${has?kImg(k,36):`<span class="klw empty">Geen logo</span>`}<div><b>${esc(k)}</b><small class="dim">${e} event(s) · ${a} artikel(en)</small>
  ${assets?`<span class="kup"><label class="lnk"${up?' aria-disabled="true"':''}><input type="file" class="klup" data-k="${esc(k)}" accept="image/png,image/svg+xml,image/webp,image/jpeg" hidden${up?' disabled':''}>${up?'Logo uploaden…':has?'Ander logo uploaden':'Logo uploaden'}</label>${has&&!up?`<button class="lnk" data-act="kldel" data-k="${esc(k)}">logo verwijderen</button>`:''}</span>`:''}</div></div>
  <div class="ktg">${BRANDS.map(b=>`<button class="bfb${bs.includes(b.id)?' on':''}" data-act="kb" data-k="${esc(k)}" data-b="${b.id}" aria-pressed="${bs.includes(b.id)}" title="${bs.includes(b.id)?'Losmaken van':'Koppelen aan'} ${b.name}">${logo(b.id,16)}</button>`).join('')}
  ${e||a?'':`<button class="x" data-act="kdel" data-k="${esc(k)}" title="Verwijderen" aria-label="Verwijder ${esc(k)}">×</button>`}</div></div>`};
 if(ready&&!kinds.length){$('#list').innerHTML='<div class="empty">Nog geen eventsoorten.</div>';return}
 $('#list').innerHTML=BRANDS.map(b=>{const ks=kinds.filter(k=>brandsOf(k).includes(b.id));return`<section class="grp"><h2 class="bh">${logo(b.id,30)}<small>${ks.length} soort(en)</small></h2>${ks.map(row).join('')||'<p class="dim">Nog geen eventsoorten bij dit label.</p>'}</section>`}).join('')
  +(()=>{const ks=kinds.filter(k=>!brandsOf(k).length);return ks.length?`<section class="grp"><h2>Zonder label<small>${ks.length}</small></h2>${ks.map(row).join('')}</section>`:''})()}
async function logoShrink(file){if(file.type==='image/svg+xml')return file;const url=URL.createObjectURL(file);
 try{const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});const sc=Math.min(1,160/img.naturalHeight,600/img.naturalWidth),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.naturalWidth*sc));c.height=Math.max(1,Math.round(img.naturalHeight*sc));c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return await new Promise(r=>c.toBlob(b=>r(b||file),'image/webp',.9))}catch(e){return file}finally{URL.revokeObjectURL(url)}}
async function setKindLogo(k,file){if(!assets||!db)return;kbusy=k;renderDyn();
 try{const blob=await logoShrink(file),ty=['image/png','image/webp','image/jpeg','image/svg+xml'].includes(blob.type)?blob.type:null;const r=await assets.upload(blob,ty?{type:ty}:undefined);const old=klId(k);
  await saveCfg({klogo:{[k]:r.id}});if(old&&old!==r.id)assets.delete(old).catch(()=>{});toast('Logo van '+k+' opgeslagen')}
 catch(e){const c=e&&e.code;toast(c==='too_large'?'Het bestand is te groot.':c==='unsupported_type'?'Gebruik een PNG-, SVG-, WebP- of JPG-bestand.':'Uploaden mislukt, probeer het opnieuw.')}
 finally{kbusy='';renderDyn()}}
function setOnly(id,only){if(!db)return;
 saveItems({[id]:{only}}).then(()=>{const c=conflicts(id,only);
  toast(only.length?'Alleen voor: '+only.join(', '):'Weer beschikbaar voor alle events');
  if(c.length)dialog(`<h2>Ook van andere lijsten halen?</h2><p>“${esc(cat[id]?.name||'')}” staat nog op de lijst van events die er nu niet meer bij mogen:</p><ul>${c.map(P=>`<li>${esc(P.name)} (${esc(P.kind||'Algemeen')})</li>`).join('')}</ul><p>Wat daar al gepickt is, blijft staan.</p>`,()=>removeLines(c,id))})}
async function shrink(file){const url=URL.createObjectURL(file);
 try{const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});
  const M=1600,sc=Math.min(1,M/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.round(img.naturalWidth*sc);c.height=Math.round(img.naturalHeight*sc);c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return await new Promise(r=>c.toBlob(b=>r(b||file),'image/jpeg',.82))}catch(e){return file}finally{URL.revokeObjectURL(url)}}
async function setPhoto(id,file){if(!assets||!cat[id])return;busy=id;renderDyn();
 try{const blob=await shrink(file),ty=['image/jpeg','image/png','image/webp','image/gif'].includes(blob.type)?blob.type:null;
  const r=await assets.upload(blob,ty?{type:ty}:undefined);const old=cat[id].foto;
  await saveItems({[id]:{foto:r.id}});if(old&&old!==r.id)assets.delete(old).catch(()=>{});toast('Foto opgeslagen')}
 catch(e){const c=e&&e.code;toast(c==='too_large'?'De foto is te groot.':c==='unsupported_type'?'Dit bestandstype wordt niet ondersteund. Gebruik JPG of PNG.':c==='quota_or_state'?'De opslag voor foto\'s is vol.':'Uploaden mislukt, probeer het opnieuw.')}
 finally{busy=null;renderDyn()}}
const locOf=a=>(a.loc||'').trim()||'Loods';
function lineFilter(ids){
 if(floc)ids=ids.filter(id=>locOf(art(id))===floc);
 if(fstel)ids=ids.filter(id=>fstel==='-'?isLoods(art(id))&&!stelOf(art(id)):stelOf(art(id))===fstel);
 if(fcat)ids=ids.filter(id=>(art(id).cat||'')===fcat);
 if(ftype)ids=ids.filter(id=>art(id).type===ftype);
 return ids}
function renderFilters(P){const F=$('#flt');if(!F)return;const all=Object.keys(P.lines||{}).filter(id=>!hiddenLine(P,id));
 const locs=[...new Set(all.map(id=>locOf(art(id))))].sort((a,b)=>a.localeCompare(b,'nl'));
 const cats=[...new Set(all.map(id=>art(id).cat||''))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'nl'));
 const act=floc||fstel||fcat||ftype,shown=lineFilter(all).length;
 const sel=(id,label,opts,cur)=>`<select class="inp${cur?' fon':''}" id="${id}" aria-label="${label}"><option value="">${label}</option>${opts.map(([v,t])=>`<option value="${esc(v)}"${cur===v?' selected':''}>${esc(t)}</option>`).join('')}</select>`;
 F.innerHTML=`<span class="fl-l">Filter</span>${sel('fl','Alle locaties',locs.map(l=>[l,l]),floc)}
  ${!floc||floc==='Loods'?sel('fs','Alle stellingen',[...STL.map(x=>[x,'Stelling '+x]),['-','Nog geen vak']],fstel):''}
  ${sel('fc','Alle categorieën',cats.map(c=>[c,c]),fcat)}${sel('ft','Alle typen',Object.entries(TYPES),ftype)}
  ${act?`<span class="dim">${shown} van ${all.length} regels</span><button class="lnk" data-act="fclr">Filters wissen</button>`:''}`}
/* ---------- laadplanning ---------- */
const FILL=0.75;
const VKIND={bus:'Bus / bestelwagen',dicht:'Aanhanger gesloten',open:'Aanhanger open'};
const FRAG=new Set(['EHBO (Kantoor)','Kantoor en diversen','Geluid','Verlichting','Box (loods)']);
const OPENOK=new Set(['Hardware','Basecamp','Productie','Ligt in Duitsland']);
const DEF_UNLOAD=['EHBO (Kantoor)','Kantoor en diversen','Basecamp','Hardware','Basecamp keuken','Keukengereedschap','Pannen','Verlichting','Geluid','Productie','Aankleding','Games','Box (loods)'];
const EST=[[/heavy/i,60,200],[/basecamp ?tent.*6x3/i,45,150],[/basecamp ?tent/i,25,80],[/biertafel groot banken/i,7,30],[/biertafel klein bankjes/i,5,20],[/biertafel groot/i,15,60],[/biertafel klein/i,10,40],[/werktafel/i,15,60],[/veldbed/i,8,40],[/trekkingstent/i,3,15],
 [/vuurton 120|halve ton 120/i,14,130],[/vuurton|halve ton/i,9,70],[/bbq nieuw/i,20,120],[/bbq ladder/i,10,60],[/fondue/i,5,20],[/pan groot/i,8,110],[/pan medium 50/i,5,60],[/pan medium/i,4,40],[/pan klein|bakpan|pannenkoek/i,2,12],[/braadslede/i,3,20],[/gamel/i,2,20],[/thermoskan/i,1,5],[/vergiet/i,1,8],[/waterkoker/i,1.5,5],
 [/jerrycan/i,1.5,30],[/igloo 10/i,6,45],[/igloo/i,3,25],[/gasfles/i,20,40],[/brander/i,4,15],[/kooktafel/i,15,60],[/kruiwagen/i,20,150],[/steekwagen/i,15,80],[/speciekuip/i,3,90],[/ladder/i,10,80],[/schop|handschep/i,2,10],[/moker|kloofbijl/i,4,5],[/bijl|hamer/i,1.5,3],[/grondboor/i,6,20],
 [/camouflage/i,8,40],[/afdekzeil groot/i,8,40],[/afdekzeil/i,4,20],[/bivakset/i,5,20],[/picket/i,1,2],[/palen/i,5,20],[/fakkel/i,0.5,2],[/banner/i,2,8],[/vlag/i,1,6],[/ibc slang/i,5,20],[/\bibc\b/i,60,1000],[/haspel groot/i,10,30],[/haspel/i,5,15],[/bouwlamp/i,3,10],[/prikkabel|verlengsnoer/i,2,8],
 [/geluidsset|speakers/i,14,60],[/megafoon/i,1.5,6],[/teamkrat|klapkrat/i,1.5,40],[/munitiekist/i,6,20],[/pvc buizen/i,2,10],[/balk/i,10,30],[/zandzak/i,1,2],[/jute/i,0.3,1],[/vuurpannen/i,4,20],[/vuurstenen/i,8,10],[/driepoot/i,3,15],[/touw-trek|touw/i,3,10],[/pionnen/i,0.3,3],[/binnenband/i,0.5,2],[/voetbal/i,0.5,6],[/bokshandschoen/i,0.5,3],
 [/bosmaaier/i,8,40],[/kettingzaag/i,7,25],[/sjorband/i,0.5,1],[/brandhout/i,40,150],[/kolen/i,10,25],[/brandblusser/i,6,8],[/blusdeken/i,1,2],[/aed/i,3,6],[/ehbo-kist|ehbo kist/i,8,30],[/brancard/i,8,40],[/ehbo/i,2,6],[/emmer/i,0.5,12],[/dienblad/i,0.4,2],[/snijplank/i,0.5,2],[/polo/i,0.25,1],
 [/badges|teamtags|breaklights|pennen|pijlkaart|enveloppen|formulieren|rode boekjes|marsmallow/i,0.02,0.05],[/portofoon/i,0.4,1],[/accupack/i,8,10],[/battery/i,0.03,0.02]];
const CATDEF={'Kantoor en diversen':[0.1,0.5],'Box (loods)':[0.3,1],'Games':[1,5],'Productie':[1,3],'Keukengereedschap':[0.3,1],'Basecamp keuken':[0.5,2],'Verlichting':[2,8],'EHBO (Kantoor)':[3,15],'Aankleding':[1,5],'Hardware':[4,15],'Pannen':[3,20],'Basecamp':[8,40]};
let vehs={},unload=[];
function dimL(t){if(!t)return null;const m=String(t).replace(/,/g,'.').match(/\d+(\.\d+)?/g);if(!m||m.length<3)return null;let v=m.slice(0,3).map(Number).reduce((a,b)=>a*b,1);if(/mm/i.test(t))v/=1e6;else if(/\bm\b/i.test(t)&&!/cm/i.test(t))v*=1000;else v/=1000;return v>0?v:null}
function est(a){let kg=a.kg!=null&&a.kg!==''?+a.kg:null,L=dimL(a.dim);let e=false;
 if(kg==null||L==null){const hit=EST.find(([r])=>r.test(a.name||''));const d=hit?[hit[1],hit[2]]:(CATDEF[a.cat]||[1,5]);if(kg==null){kg=d[0];e=true}if(L==null){L=d[1];e=true}}
 return{kg,L,est:e}}
const unloadRank=c=>{const u=unload.length?unload:DEF_UNLOAD;const i=u.indexOf(c);return i<0?u.length:i};
const vehList=()=>Object.entries(vehs).filter(([,v])=>v&&v.name).map(([id,v])=>Object.assign({id},v));
const vCapL=v=>(+v.L||0)*(+v.B||0)*(+v.H||0)/1000*FILL;
function eventVehicles(P){const out=[];for(const v of vehList()){const q=v.aid&&P.lines?.[v.aid]?lv(P,v.aid,'q'):0;for(let i=1;i<=q;i++)out.push({slot:v.id+'#'+i,name:v.name+(q>1?' '+i:''),v})}return out}
function planLoad(P,V){const slots={};for(const s of V)slots[s.slot]={s,kg:0,L:0,items:[]};const left=[];const vaid=new Set(vehList().map(v=>v.aid));
 const units=[];for(const id in P.lines||{}){const a=art(id);if(a.cat==='Transport'||vaid.has(id))continue;const q=Math.max(lv(P,id,'q'),lv(P,id,'p'));if(!q)continue;const e=est(a);
  units.push({id,a,q,kg:e.kg,L:e.L,est:e.est,rank:unloadRank(a.cat),frag:FRAG.has(a.cat),open:OPENOK.has(a.cat),pin:P.lines[id].veh||''})}
 units.sort((x,y)=>(y.kg*y.q)-(x.kg*x.q)||(y.L*y.q)-(x.L*x.q));
 for(const u of units){let rest=u.q;const heavy=u.kg>=15||u.L>=100;
  let cand=V.filter(s=>u.pin&&slots[u.pin]?s.slot===u.pin:(s.v.kind!=='open'||u.open));
  const score=s=>{const sl=slots[s.slot],k=s.v.kind;let sc=0;if(u.frag&&k==='bus')sc-=3;if(heavy&&k!=='bus')sc-=2;if(!heavy&&!u.frag&&k==='open')sc+=1;
   const fr=Math.max(sl.kg/(+s.v.kg||1),sl.L/(vCapL(s.v)||1));return sc+fr};
  cand.sort((a,b)=>score(a)-score(b));
  for(const s of cand){if(!rest)break;const sl=slots[s.slot];const fitKg=Math.floor(((+s.v.kg||0)-sl.kg)/(u.kg||0.001)),fitL=Math.floor((vCapL(s.v)-sl.L)/(u.L||0.001));
   const n=Math.max(0,Math.min(rest,fitKg,fitL));if(!n)continue;sl.items.push({u,n});sl.kg+=n*u.kg;sl.L+=n*u.L;rest-=n}
  if(rest)left.push({u,n:rest})}
 const big=u=>u.kg>=15||u.L>=60;
 for(const k in slots)slots[k].items.sort((x,y)=>(big(y.u)-big(x.u))||y.u.rank-x.u.rank||y.u.kg-x.u.kg||y.u.L-x.u.L);
 return{slots,left,units}}
function bar(label,v,max,unit){const p=max?Math.min(100,Math.round(100*v/max)):0,over=max&&v>max;return`<div class="pb vb${over?' over':''}"><span>${label}</span><i><s style="width:${p}%"></s></i><em>${unit(v)} / ${unit(max)}</em></div>`}
function renderLoad(P){const L=$('#list');const V=eventVehicles(P),vl=vehList();
 const vrow=`<section class="vpick"><h2>Voertuigen voor dit event${isAdmin()?`<small><button class="lnk" data-act="ladenset">Voertuigen en losvolgorde instellen</button></small>`:''}</h2>
  ${vl.length?`<div class="vchips">${vl.map(v=>{const q=v.aid&&P.lines?.[v.aid]?lv(P,v.aid,'q'):0;return`<div class="vchip${q?' on':''}" data-vid="${esc(v.id)}"><b>${esc(v.name)}</b><small>${esc(VKIND[v.kind]||'')} · ${+v.kg||0} kg · ${(vCapL(v)/1000).toFixed(1)} m³</small>${P.closed||!v.aid||!cat[v.aid]?`<span class="ro">${q}</span>`:`<div class="stp"><button type="button" data-act="vdec" aria-label="${esc(v.name)} min">−</button><span class="ro" style="width:44px">${q}</span><button type="button" data-act="vinc" aria-label="${esc(v.name)} plus">+</button></div>`}</div>`}).join('')}</div>`:'<p class="dim">Nog geen voertuigen ingesteld.</p>'}</section>`;
 if(!V.length){L.innerHTML=vrow+`<div class="empty">Kies hierboven met + welke bussen en aanhangers meegaan. Dan maakt de app een verdeling en een laadvolgorde.</div>`;return}
 const pl=planLoad(P,V),nEst=pl.units.filter(u=>u.est).length;
 let h=vrow+`<p class="help">Gewicht en volume zijn ${nEst?`<b>bij ${nEst} van ${pl.units.length} artikelen geschat</b> (vul gewicht en afmeting in bij het artikel voor een betere planning)`:'bij alle artikelen ingevuld'}. Volume rekent met ${Math.round(FILL*100)}% vulgraad van de laadruimte.</p>`;
 if(pl.left.length)h+=`<section class="hpanel left"><h2>Past niet meer<small>${pl.left.length} regel(s)</small></h2><ul>${pl.left.map(x=>`<li>${x.n} × ${esc(x.u.a.name)} <span class="dim">· ${Math.round(x.n*x.u.kg)} kg</span></li>`).join('')}</ul><p class="dim">Voeg een voertuig toe, of verplaats artikelen naar een ander voertuig.</p></section>`;
 h+='<div class="vgrid">';
 for(const k in pl.slots){const sl=pl.slots[k],v=sl.s.v,n=sl.items.length;
  h+=`<section class="veh"><h2>${esc(sl.s.name)}<small>${esc(VKIND[v.kind]||'')}</small></h2>${bar('Gewicht',sl.kg,+v.kg||0,x=>Math.round(x)+' kg')}${bar('Volume',sl.L/1000,vCapL(v)/1000,x=>x.toFixed(1)+' m³')}
  ${n?(()=>{const steps=[];for(const it of sl.items){const bg=it.u.kg>=15||it.u.L>=60,last=steps[steps.length-1];if(!bg&&last&&!last.big&&last.cat===it.u.a.cat)last.items.push(it);else steps.push({big:bg,cat:it.u.a.cat||'',items:[it]})}
   const m=steps.length;return`<ol class="load">${steps.map((st,i)=>{const pos=i<m/3?'voorin · onderop':i<2*m/3?'midden':'achterin · bij de deur';const ids=st.items.map(it=>it.u.id),dn=ids.every(id=>P.lines[id]?.ld);
    const kg=st.items.reduce((t,it)=>t+it.n*it.u.kg,0),est=st.items.some(it=>it.u.est),one=st.items.length===1;const pin=P.lines[ids[0]]?.veh||'';
    return`<li class="${dn?'done':''}" data-ids="${esc(ids.join(','))}"><button class="tick${dn?' on':''}" data-act="ld" aria-pressed="${dn}" aria-label="Stap ${i+1} geladen"><i></i></button><span class="stepn">${i+1}</span>${one?thumb(st.items[0].u.a,st.items[0].u.id,'lth'):''}<span class="nm"><b>${one?`${st.items[0].n} × ${codeTag(st.items[0].u.a)}${esc(st.items[0].u.a.name)}`:esc(st.cat)}</b>${one?'':`<span class="sub">${st.items.map(it=>`${it.n}× ${esc(it.u.a.name)}`).join(' · ')}</span>`}<small>${pos} · ${Math.round(kg*10)/10} kg${est?' (geschat)':''}${one?' · '+esc(st.cat):''}</small></span>
    ${P.closed?'':`<select class="inp vsel" aria-label="Voertuig voor stap ${i+1}"><option value="">Automatisch</option>${V.map(s2=>`<option value="${esc(s2.slot)}"${pin===s2.slot?' selected':''}>${esc(s2.name)}</option>`).join('')}</select>`}</li>`}).join('')}</ol>`})():'<p class="dim">Nog leeg.</p>'}</section>`}
 L.innerHTML=h+'</div>'}
function listLaden(){const vl=vehList(),u=(unload.length?unload:DEF_UNLOAD).slice();for(const c of new Set(Object.values(cat).map(a=>a.cat)))if(c&&c!=='Transport'&&!u.includes(c))u.push(c);
 $('#list').innerHTML=`<section class="grp"><h2>Voertuigen<small>maten in cm, laadvermogen in kg</small></h2>
  <div class="vtab">${vl.map(v=>`<div class="vrow" data-vid="${esc(v.id)}"><label>Naam<input class="inp" data-vf="name" value="${esc(v.name)}"></label>
   <label>Soort<select class="inp" data-vf="kind">${Object.entries(VKIND).map(([k,t])=>`<option value="${k}"${v.kind===k?' selected':''}>${t}</option>`).join('')}</select></label>
   <label>Artikel in de picklist<select class="inp" data-vf="aid"><option value="">—</option>${Object.entries(cat).filter(([,a])=>a.cat==='Transport').map(([id,a])=>`<option value="${esc(id)}"${v.aid===id?' selected':''}>${esc(a.name)}</option>`).join('')}</select></label>
   <label>Lengte<input class="inp" data-vf="L" inputmode="numeric" value="${esc(v.L??'')}"></label><label>Breedte<input class="inp" data-vf="B" inputmode="numeric" value="${esc(v.B??'')}"></label><label>Hoogte<input class="inp" data-vf="H" inputmode="numeric" value="${esc(v.H??'')}"></label>
   <label>Max. kg<input class="inp" data-vf="kg" inputmode="numeric" value="${esc(v.kg??'')}"></label><button class="x" data-act="vdel" title="Verwijderen" aria-label="Verwijder ${esc(v.name)}">×</button></div>`).join('')}</div>
  <div class="bar-row"><button class="btn" data-act="vadd">+ Voertuig toevoegen</button></div></section>
  <section class="grp"><h2>Losvolgorde<small>bovenaan = als eerste nodig op de bestemming</small></h2><p class="help">Wat bovenaan staat, wordt als laatste geladen (achterin, bij de deur). Zwaar en groot gaat binnen elke groep eerst, onderop.</p>
  <ol class="uord">${u.map((c,i)=>`<li><span>${esc(c)}</span><span><button class="x" data-act="uup" data-i="${i}" aria-label="${esc(c)} omhoog"${i?'':' disabled'}>↑</button><button class="x" data-act="udown" data-i="${i}" aria-label="${esc(c)} omlaag"${i<u.length-1?'':' disabled'}>↓</button></span></li>`).join('')}</ol></section>`;
 return u}
function listLines(P){const ro=!!P.closed,L=$('#list');if(mode==='laden')return renderLoad(P);
 let ids=lineFilter(Object.keys(P.lines||{}).filter(id=>!hiddenLine(P,id)).filter(match));
 if(onlyHuur&&mode!=='terug')ids=ids.filter(id=>isHuur(art(id)));
 if(mode==='plan'&&onlyOpen)ids=ids.filter(id=>{const c=check(id,P);return c&&c.lvl});
 if(mode==='pick')ids=ids.filter(id=>lv(P,id,'q')||lv(P,id,'p')).filter(id=>!onlyOpen||lv(P,id,'p')<lv(P,id,'q'));
 if(mode==='terug')ids=ids.filter(id=>lv(P,id,'p')).filter(id=>!onlyOpen||lv(P,id,'l')>0||rv(P,id)+lv(P,id,'l')!==lv(P,id,'p'));
 if(!ids.length){L.innerHTML=`<div class="empty">${floc||fstel||fcat||ftype?'Geen regels met deze filters.':mode==='terug'?(onlyOpen?'Geen afwijkingen: alles komt compleet terug.':'Nog niets gepickt, dus ook niets om terug te zetten.'):mode==='pick'&&onlyOpen?'Alles is gepickt.':mode==='plan'&&onlyOpen?'Geen knelpunten: alles is op tijd beschikbaar.':'Geen regels. Voeg hierboven een artikel toe.'}</div>`;return}
 const sk=SORT_EVENT[mode].some(x=>x[0]===srt.event)?srt.event:'cat',G=sk==='cat'?groupBy(sortIds(ids,(id,k)=>lineVal(P,id,'name'),'name',sdir.event),false):sk==='loc'?groupBy(sdir.event>0?ids:[...ids].reverse(),true):new Map([['',sortIds(ids,(id,k)=>lineVal(P,id,k),sk,sdir.event)]]);
 let h='';for(const[c,list]of G){h+=`<section class="grp">${c?`<h2>${esc(c)}<small>${list.length}</small></h2>`:''}`;
  for(const id of list){const a=art(id),ln=P.lines[id]||{},q=lv(P,id,'q'),p=lv(P,id,'p'),r=rv(P,id),l=lv(P,id,'l');
   const bad=!allowed(a,P);const decTag=ln.dec==='afw'?` <span class="only bad">Aangepast door de beheerder: ${n(ln.req)} gevraagd, ${q} toegekend${ln.dn?' · '+esc(ln.dn):''}</span>`:'';
   const rl=relOf(a),miss=rl.filter(x=>!P.lines?.[x]||(!lv(P,x,'q')&&!lv(P,x,'p'))),rnm=l=>l.map(x=>esc(cat[x].name)).join(', ');
   const relTag=!rl.length?'':miss.length?` <span class="only bad">Hoort erbij, staat niet op de lijst: ${rnm(miss)}</span>${mode==='plan'&&!ro?` <button type="button" class="btn rfix" data-act="relfix">Toevoegen</button>`:''}`:mode!=='plan'?` <span class="only">Hoort erbij: ${rnm(rl)}</span>`:'';
   const sub=[TYPES[a.type]||'',isHuur(a)&&mode==='terug'?'terug naar '+(a.verh?esc(a.verh):'verhuurder'):'',ln.n?esc(ln.n):''].filter(Boolean).join(' · ')+(bad?` <span class="only bad">Hoort alleen bij ${onlyOf(a).map(esc).join(', ')}</span>`:'')+decTag+relTag+(mode==='terug'?(n(ln.def&&ln.def.n)?` <span class="only bad">Kapot gemeld: ${n(ln.def.n)}${ln.def.note?' · '+esc(ln.def.note):''}</span>`:'')+(ro?'':` <button type="button" class="btn rfix" data-act="ldef">${n(ln.def&&ln.def.n)?'Wijzigen':'Kapot melden'}</button>`):'');
   let mid='',acts='',done=false,dev=bad,lvl='';
   if(mode==='plan'){
    if(!P.template&&isHuur(a)){const o=!!ln.ord;mid=`<div class="meta huur"><span class="hv">${a.verh?esc(a.verh):'Verhuurder nog onbekend'}</span>${a.vcon?`<span class="why">${esc(a.vcon)}</span>`:''}${o?`<span class="why">besteld op ${esc(fmtS(ln.ord))}</span>`:''}</div>`;
     if(!o)lvl='hu'}
    else if(!P.template){const ck=check(id,P);
     if(ck){lvl=ck.lvl;const why=ck.lvl==='red'?`tekort ${ck.q-ck.av}${ck.ow.length?' · bij '+ck.ow.map(o=>esc(o.name)).join(', '):''}${ck.x?' · '+ck.x:''}`:ck.lvl==='or'?`${ck.before} nog bij ${ck.bw.map(o=>esc(o.name)+' (t/m '+fmtS(o.end||o.start)+')').join(', ')}`:ck.block?`${ck.block} elders`:'';
      mid=`<div class="meta lv-${ck.lvl||'ok'}"><span class="num">${ck.av}</span>${unitOf(a)==='stuks'?'':unitOf(a)+' '}vrij${why?`<span class="why">${why}</span>`:''}</div>`}
     else{const u=usage(id,P),av=n(a.stock)-u.block,ok=counted(a);
      mid=ok?`<div class="meta${q>av?' warn':''}"><span class="num">${av}</span>vrij${u.block?` (${u.block} elders)`:''}</div>`:`<div class="meta"><span class="num">—</span>niet geteld</div>`}}
    acts=(isHuur(a)&&!P.template?`<button class="ordb${ln.ord?' on':''}" data-act="ord"${ro?' disabled':''} aria-pressed="${!!ln.ord}">${ln.ord?'Besteld':'Nog niet besteld'}</button>`:'')+stepper('q',q,ro,'Aantal'+uSuf(a))+(ro?'':`<button class="x" data-act="rm" title="Van de lijst halen" aria-label="Verwijder ${esc(a.name)}">×</button>`)}
   else if(mode==='pick'){const ck=check(id,P);lvl=ck?ck.lvl:(isHuur(a)&&!ln.ord?'hu':'');done=q>0&&p>=q;mid=`<div class="meta"><span class="num">${q}</span>${unitOf(a)==='stuks'?'':unitOf(a)+' '}nodig${isHuur(a)?`<span class="why">huur · ${a.verh?esc(a.verh):'verhuurder onbekend'} · ${ln.ord?'besteld':'nog niet besteld'}</span>`:''}</div>`;
    acts=stepper('p',p,ro,'Gepickt'+uSuf(a))+(ro?'':`<button class="tick${done?' on':''}" data-act="all" aria-pressed="${done}" title="${done?'Terugzetten op 0':'Alles gepickt'}" aria-label="${esc(a.name)} compleet"><i></i></button>`)}
   else{const over=r+l>p,miss=r+l<p;dev=l>0||over||miss;mid=`<div class="meta${over||miss?' warn':''}"><span class="num">${p}</span>${over?'te veel':miss?(p-r-l)+' onbekend':'mee'}</div>`;
    acts=stepper('r',r,ro,'Terug'+uSuf(a))+stepper('l',l,ro,a.type==='verbruik'?'Verbruikt':'Kapot/zoek')}
   h+=`<div class="row${done?' done':''}${dev?' dev':''}${lvl?' lv-'+lvl:''}" data-aid="${esc(id)}"><div class="nm">${thumb(a,id,'pth')}<b>${codeTag(a)}${esc(a.name)}</b>${mode==='plan'&&!ro?`<small>${esc(TYPES[a.type]||'')}${bad?` <span class="only bad">Hoort alleen bij ${onlyOf(a).map(esc).join(', ')}</span>`:''}${decTag}${relTag}</small><input class="inp ni" data-f="n" value="${esc(ln.n||'')}" placeholder="Opmerking" aria-label="Opmerking">`:`<small>${sub}</small>`}</div>${mid||'<div></div>'}<div class="acts">${acts}</div></div>`}
  h+='</section>'}
 L.innerHTML=h}

/* ---------- foto schermvullend bekijken ----------
   Tik op een foto: hij vult het scherm. Dubbeltik of knijp met twee vingers om in te zoomen, veeg om te schuiven. */
let zw=100;
function zoomTo(w,cx,cy){const st=$('#zst'),im=$('#zim');if(!st||!im)return;w=Math.max(100,Math.min(500,w));const r=st.getBoundingClientRect();cx=cx===undefined?r.width/2:cx-r.left;cy=cy===undefined?r.height/2:cy-r.top;
 const fx=(st.scrollLeft+cx)/(st.scrollWidth||1),fy=(st.scrollTop+cy)/(st.scrollHeight||1);zw=w;im.style.width=w+'%';im.style.maxHeight=w>100?'none':'';st.classList.toggle('in',w>100);
 st.scrollLeft=fx*st.scrollWidth-cx;st.scrollTop=fy*st.scrollHeight-cy}
function openZoom(aid){const a=cat[aid];if(!a||!a.foto)return;const z=$('#zv');zw=100;
 z.innerHTML=`<div class="zbar"><b>${esc(a.name)}</b><button type="button" class="zx" data-zx aria-label="Foto sluiten">×</button></div><div class="zst" id="zst"><img id="zim" src="${BLOB}${esc(a.foto)}" alt="Foto van ${esc(a.name)}" draggable="false"></div><div class="zft"><span>${a.desc?esc(a.desc):'Dubbeltik of knijp om in te zoomen'}</span><a href="#a-${esc(aid)}" data-zx>Artikel openen</a></div>`;
 z.classList.add('on');document.documentElement.style.overflow='hidden';setTimeout(()=>z.querySelector('.zx')?.focus(),30)}
function closeZoom(){const z=$('#zv');if(!z.classList.contains('on'))return;z.classList.remove('on');z.innerHTML='';document.documentElement.style.overflow=''}
(()=>{const z=$('#zv');if(!z)return;let d0=0,w0=100,lastTap=0,moved=false;const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
 z.addEventListener('click',e=>{if(e.target.closest('[data-zx]')){closeZoom();return}if(e.target.id==='zst'&&zw===100)closeZoom()});
 z.addEventListener('dblclick',e=>{if(e.target.id!=='zim')return;e.preventDefault();zoomTo(zw>100?100:250,e.clientX,e.clientY)});
 z.addEventListener('touchstart',e=>{if(e.touches.length===2){d0=dist(e.touches);w0=zw;moved=true}else moved=false},{passive:true});
 z.addEventListener('touchmove',e=>{if(e.touches.length===2&&d0){e.preventDefault();zoomTo(w0*dist(e.touches)/d0,(e.touches[0].clientX+e.touches[1].clientX)/2,(e.touches[0].clientY+e.touches[1].clientY)/2)}else moved=true},{passive:false});
 z.addEventListener('touchend',e=>{if(e.touches.length<2)d0=0;if(e.touches.length||moved||e.target.id!=='zim')return;const now=Date.now(),t=e.changedTouches[0];if(now-lastTap<320){e.preventDefault();lastTap=0;zoomTo(zw>100?100:250,t.clientX,t.clientY)}else lastTap=now},{passive:false});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeZoom()});window.addEventListener('hashchange',closeZoom)})();

/* ---------- zoeksuggesties vanaf 3 tekens ----------
   Vervangt de suggesties van de browser bij elk zoekveld met een keuzelijst: dezelfde werking op telefoon en computer. */
(()=>{const MIN=3,MAX=12;let box=null,inp=null,items=[],idx=0;
 const close=()=>{if(box){box.remove();box=null}inp=null;items=[]};
 const place=()=>{if(!box||!inp)return;const r=inp.getBoundingClientRect();box.style.left=r.left+'px';box.style.width=r.width+'px';const below=window.innerHeight-r.bottom,up=below<220&&r.top>below;
  box.style.top=up?'':r.bottom+'px';box.style.bottom=up?(window.innerHeight-r.top)+'px':'';box.style.maxHeight=Math.max(140,(up?r.top:below)-12)+'px'};
 const pick=v=>{const el=inp;close();if(!el)return;el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))};
 function show(el){const dl=document.getElementById(el.dataset.acl||''),q=el.value.trim().toLowerCase();if(!dl||!q){close();return}
  if(!box){box=document.createElement('div');box.className='acp';box.setAttribute('role','listbox');document.body.appendChild(box);
   box.addEventListener('pointerdown',e=>e.preventDefault());box.addEventListener('mousedown',e=>e.preventDefault());
   box.addEventListener('click',e=>{const o=e.target.closest('[data-v]');if(o)pick(o.dataset.v)})}
  inp=el;const strict=!['cats','verhs'].includes(el.dataset.acl);idx=strict?0:-1;
  if(q.length<MIN){items=[];box.innerHTML=`<div class="ach">Typ minstens ${MIN} tekens</div>`;place();return}
  const tk=q.split(/\s+/),all=[...dl.options].map(o=>o.value).filter(v=>{const l=v.toLowerCase();return tk.every(t=>l.includes(t))});
  all.sort((a,b)=>(a.toLowerCase().startsWith(q)?0:1)-(b.toLowerCase().startsWith(q)?0:1)||cmpv(a,b));items=all.slice(0,MAX);
  box.innerHTML=items.length?items.map((v,i)=>{const k=v.lastIndexOf(' · ');return`<button type="button" role="option" class="aco${i===idx?' on':''}" data-v="${esc(v)}"><b>${esc(k>0?v.slice(0,k):v)}</b>${k>0?`<small>${esc(v.slice(k+3))}</small>`:''}</button>`}).join('')+(all.length>MAX?`<div class="ach">nog ${all.length-MAX} meer, typ verder</div>`:''):'<div class="ach">Niets gevonden</div>';place()}
 document.addEventListener('focusin',e=>{const t=e.target;if(t.tagName!=='INPUT')return;if(t.hasAttribute('list')){t.dataset.acl=t.getAttribute('list');t.removeAttribute('list');t.setAttribute('autocomplete','off')}if(t.dataset.acl)show(t)});
 document.addEventListener('input',e=>{if(e.target.dataset&&e.target.dataset.acl)show(e.target)});
 document.addEventListener('focusout',e=>{if(e.target===inp)setTimeout(()=>{if(document.activeElement!==inp)close()},120)});
 document.addEventListener('keydown',e=>{if(!box||e.target!==inp)return;if(e.key==='Escape'){e.stopPropagation();close();return}if(!items.length)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();idx=idx<0?(e.key==='ArrowDown'?0:items.length-1):(idx+(e.key==='ArrowDown'?1:items.length-1))%items.length;[...box.querySelectorAll('.aco')].forEach((o,i)=>o.classList.toggle('on',i===idx));box.querySelectorAll('.aco')[idx]?.scrollIntoView({block:'nearest'})}
  else if(e.key==='Enter'&&idx>=0){e.preventDefault();pick(items[idx])}},true);
 window.addEventListener('resize',place);window.addEventListener('scroll',place,true);window.addEventListener('hashchange',close)})();

/* ---------- dialogs ---------- */
let onOk=null;
function dialog(html,fn){$('#dlgf').innerHTML=html+`<div class="bar-row" style="justify-content:flex-end;margin:4px 0 0"><button type="button" class="btn" data-act="cancel">Annuleren</button><button class="btn pri" type="submit">OK</button></div>`;onOk=fn;$('#dlg').classList.add('on');setTimeout(()=>$('#dlgf').querySelector('input,select,button')?.focus(),30)}
function closeDlg(){$('#dlg').classList.remove('on');onOk=null}
$('#dlgf').addEventListener('submit',e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target));const f=onOk;closeDlg();f&&f(fd)});
$('#dlg').addEventListener('click',e=>{if(e.target.closest('[data-zgo]')){closeDlg();return}if(e.target.id==='dlg'||e.target.dataset.act==='cancel')closeDlg()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#dlg').classList.contains('on'))closeDlg()});

function dates(fd){let a=fd.start||'',b=fd.end||'';if(!a)a=b;if(!b)b=a;if(a&&b<a)return null;return{start:a,end:b}}
function projForm(P,withCopy){return`<label>Naam<input class="inp" name="name" required value="${esc(P?.name||'')}"></label>
 <div class="two"><label>Van <small>(mag later)</small><input class="inp" type="date" name="start" value="${esc(P?.start||'')}"></label><label>Tot en met <small>(mag later)</small><input class="inp" type="date" name="end" value="${esc(P?.end||'')}"></label></div>
 <label>Soort event<select class="inp" name="kind"><option value="">Algemeen (geen soort)</option>${kindOpts(P?.kind||'')}</select></label>
 <div class="two"><label>Of een nieuwe soort<input class="inp" name="nkind" placeholder="bv. Arise Veluwe"></label><label>Label van de nieuwe soort<select class="inp" name="nbrand">${brandOpts('')}</select></label></div>
 <label>Bestemming <small>(mag later)</small><input class="inp" name="place" value="${esc(P?.place||'')}"></label>
 ${withCopy?`<label>Picklist kopiëren van<select class="inp" name="src"><option value="">Lege lijst</option>${projects.map(o=>`<option value="${esc(o.id)}"${(o.main||(o.template&&!projects.some(x=>x.main)))?' selected':''}>${esc(o.name)}</option>`).join('')}</select></label>`:''}`}

function artForm(a,isNew){return`<label>Naam<input class="inp" name="name" required value="${esc(a.name||'')}"></label>
 <label>Categorie<input class="inp" name="cat" list="cats" required value="${esc(a.cat||'')}"></label>
 <div class="two"><label>Locatie<input class="inp" name="loc" value="${esc(a.loc||'')}"></label><span></span></div>
 <div class="lc"><span class="lct">Plek in de loods (mag later)</span><span class="cs big3"><label>Stelling<select class="inp" name="cs_s">${opt(STL,'','–')}</select></label><label>Vak<select class="inp" name="cs_v">${opt(VAK,'','–')}</select></label><label>Laag<select class="inp" name="cs_l">${opt(LAAG,'','–')}</select></label></span></div>
 <div class="two"><label>Type<select class="inp" name="type">${Object.entries(TYPES).map(([k,v])=>`<option value="${k}"${a.type===k?' selected':''}>${v}</option>`).join('')}</select></label>
 ${isNew?`<label>Aantal in bezit<input class="inp" name="stock" inputmode="numeric" placeholder="nog tellen"></label>`:'<span></span>'}</div>
 <div class="two"><label>Eenheid${unitSel(a,'name="unit"')}</label><span></span></div>`}
function needDb(){if(!db){toast('Opslaan is hier niet beschikbaar.');return false}return true}
const artByLabel=v=>Object.keys(cat).find(k=>cat[k].name+' · '+cat[k].cat===v);

/* ---------- events ---------- */
document.addEventListener('click',e=>{const go=e.target.closest('a[data-go]');
 if(go&&(route==='voorraad'||route==='artikelen')){back={route,aid:go.dataset.go,y:scrollY,st:{search,ftype,fstel,fkind,onlyOpen,srt:Object.assign({},srt),sdir:Object.assign({},sdir)}}}
 const m=e.target.closest('[data-mode]');if(m){e.preventDefault();mode=m.dataset.mode;onlyOpen=false;shell();return}
 const b=e.target.closest('[data-act]');if(!b||b.closest('#dlgf'))return;const act=b.dataset.act;
 if(ADMIN_ACT.has(act)&&!isAdmin()){toast('Dit kan alleen een beheerder.');return}
 if(act==='zoom'){const a=cat[b.dataset.aid];if(!a?.foto)return;e.preventDefault();e.stopPropagation();openZoom(b.dataset.aid);return}
 const row=b.closest('[data-aid]'),aid=row?.dataset.aid;let P=proj(pid);if(P&&!canSee(P))P=null;
 /* overzicht */
 if(act==='ovcell'){if(!needDb())return;const E=proj(b.dataset.pid),a=cat[aid];if(!E||!a||!E.lines?.[aid])return;const ln=E.lines[aid],q=lv(E,aid,'q'),c=check2(aid,E),req=ln.dec==='afw'?n(ln.req):q,def=c&&c.lvl==='red'?Math.max(0,Math.min(q,c.av)):q;
  dialog(`<h2>Aantal toekennen</h2><p><b>${esc(a.name)}</b> voor ${esc(E.name)}.</p><p>Gevraagd: <b>${req}</b> · in bezit: ${isHuur(a)?'huur':counted(a)?n(a.stock):'niet geteld'}${c?` · vrij voor dit event: <b>${c.av}</b>`:''}</p>
  <label>Toekennen <small>(0 = afwijzen)</small><input class="inp" name="q" inputmode="numeric" value="${def}"></label><label>Reden <small>(de facilitair leider ziet dit bij het artikel)</small><input class="inp" name="dn" value="${esc(ln.dn||'')}"></label><label>Opmerking voor beheerders <small>(komt bij Opmerkingen, de facilitair leider ziet dit niet)</small><input class="inp" name="nt"></label>${(()=>{const h=noteList().filter(x=>x.pid===E.id&&x.aid===aid).slice(0,3);return h.length?`<div class="nprev"><b>Eerder over dit artikel</b>${h.map(x=>`<p><span class="dim">${esc(pname(x.by||''))}, ${esc(fmtAt(x.at))}:</span> ${esc(x.t)}</p>`).join('')}</div>`:''})()}${E.sheet?'<p class="dim" style="font-size:14px">Het nieuwe aantal komt ook in de picklist van de productiesheet te staan.</p>':''}`,fd=>{
   const nq=n(fd.q),dn=(fd.dn||'').trim(),nt=(fd.nt||'').trim(),same=nq===q;
      if(!same||nt)addNote((same?'':nq===req?`Weer op het gevraagde aantal gezet (${req}).`:nq?`Toegekend: ${nq} van ${req}.`:`Afgewezen (gevraagd: ${req}).`)+(!same&&nq!==req&&dn?' Reden: '+dn+(/[.!?]$/.test(dn)?'':'.'):'')+(nt?(same?'':' ')+nt:''),E.id,aid,same?'':'dec');
      saveLine(E.id,aid,nq===req?{q:nq,dec:'',req:0,dn:''}:{q:nq,dec:'afw',req,dn}).then(()=>{toast(nq===req?'Aantal staat weer op wat gevraagd is.':nq?`Toegekend: ${nq} van ${req}.`:'Afgewezen.');kickSync(E.id,800)})});return}
 if(act==='buy'){if(!needDb()||!cat[aid])return;const D=ovData(),r=D.rows.find(x=>x.id===aid),sh=r?r.short:0;
  dialog(`<h2>Op de bijkooplijst</h2><p><b>${esc(cat[aid].name)}</b>: in bezit ${counted(cat[aid])?n(cat[aid].stock):'niet geteld'}, op het drukste moment ${r?r.peak:0} nodig.</p><label>Aantal bijkopen<input class="inp" name="n" inputmode="numeric" value="${sh||1}"></label>`,fd=>{saveItems({[aid]:{buy:n(fd.n)}}).then(()=>toast('Op de bijkooplijst gezet.'))});return}
 if(act==='bought'){if(!needDb()||!cat[aid])return;const k=n(cat[aid].buy);saveItems({[aid]:{stock:n(cat[aid].stock)+k,cnt:today,buy:0}}).then(()=>toast(k+' bij de voorraad opgeteld.'));return}
 if(act==='buyx'){if(!needDb()||!cat[aid])return;saveItems({[aid]:{buy:0}});return}
 if(act==='ovcopy'){const t=ovTsv();(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('Gekopieerd. Plak het in Google Sheets of Excel.')).catch(()=>toast('Kopiëren lukt in deze weergave niet.'));return}
 /* profielen */
 if(act==='radd'){if(!needDb())return;const em=($('#pem').value||'').trim().toLowerCase(),nm=($('#pnm').value||'').trim();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))return toast('Vul een geldig e-mailadres in.');if(roles[em])return toast('Dit e-mailadres heeft al een profiel.');saveRole(em,{role:'fl',events:[],name:nm}).then(()=>{$('#pem').value='';$('#pnm').value='';toast('Profiel toegevoegd. Vink aan welk weekend erbij hoort en stuur de link van de app door.')});return}
 if(act==='relfix'){const rid=b.closest('[data-aid]')?.dataset.aid,P=proj(pid);if(!db||!P||!canSee(P)||!cat[rid])return;addRel(P.id,relMissing(P,rid));return}
 if(act==='relx'){if(!needDb()||!cat[pid])return;saveItems({[pid]:{rel:relOf(cat[pid]).filter(x=>x!==b.dataset.rid)}});return}
 if(act==='lnew'){if(!needDb())return;loanDialog(route==='artikel'?pid:'');return}
 if(act==='dnew'){if(!needDb())return;defDialog(route==='artikel'?pid:'');return}
 if(act==='lback'||act==='lx'){if(!needDb())return;const id=b.closest('[data-lid]').dataset.lid,l=(ledger.loans||{})[id];if(!l)return;const nm=cat[l.aid]?cat[l.aid].name:'artikel';
  if(act==='lx'){dialog(`<h2>Uitleen verwijderen?</h2><p>${n(l.n)} × ${esc(nm)}, ${esc(l.who||'')}. Gebruik dit alleen voor een vergissing; kies anders Terug.</p>`,()=>saveLedger({loans:{[id]:{x:true}}}));return}
  dialog(`<h2>Terug in de loods</h2><p>${esc(nm)}, meegenomen door ${esc(l.who||'')}.</p><label>Aantal terug <small>(van ${n(l.n)})</small><input class="inp" name="k" inputmode="numeric" value="${n(l.n)}"></label>`,fd=>{const k=Math.min(n(fd.k),n(l.n));if(!k)return;
   saveLedger({loans:{[id]:k>=n(l.n)?{back:today}:{n:n(l.n)-k}}}).then(()=>toast(k>=n(l.n)?'Terug gezet.':k+' terug, '+(n(l.n)-k)+' nog uit.'))});return}
 if(act==='drep'||act==='dweg'||act==='dx'){if(!needDb())return;const id=b.closest('[data-did]').dataset.did,d=(ledger.defs||{})[id];if(!d)return;const a=cat[d.aid],nm=a?a.name:'artikel';
  if(act==='dx'){dialog(`<h2>Melding verwijderen?</h2><p>${n(d.n)} × ${esc(nm)}. Gebruik dit alleen voor een vergissing.</p>`,()=>saveLedger({defs:{[id]:{x:true}}}));return}
  if(act==='drep'){dialog(`<h2>Gerepareerd?</h2><p>${n(d.n)} × ${esc(nm)} telt daarna weer mee als vrij.</p>`,()=>saveLedger({defs:{[id]:{st:'rep',done:today}}}).then(()=>toast('Weer beschikbaar.')));return}
  dialog(`<h2>Afschrijven?</h2><p>${n(d.n)} × ${esc(nm)} gaat van de voorraad af${a&&counted(a)?`: van ${n(a.stock)} naar ${Math.max(0,n(a.stock)-n(d.n))}`:''}.</p>`,()=>{saveLedger({defs:{[id]:{st:'weg',done:today}}}).then(()=>{if(a&&counted(a))saveItems({[d.aid]:{stock:Math.max(0,n(a.stock)-n(d.n))}});toast('Afgeschreven.')})});return}
 if(act==='alerts'){alOpen=!alOpen;renderDyn();return}
 if(act==='regone'){const P=proj(pid);if(!db||!P||!canSee(P)||!P.sheet)return;const g=sst(P.id).gone.filter(k=>P.lines?.[k]);if(!g.length)return;const patch={};for(const k of g)patch[k]={sk:''};
  queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).update({lines:patch,syncReq:new Date().toISOString()})).then(()=>toast('Wordt bij de volgende ronde in de sheet gezet.'));return}
 if(act==='kmore'){kAll=!kAll;renderDyn();return}
 if(act==='clstog'){showClosed=!showClosed;renderDyn();return}
 if(act==='flmore'){flMore=!flMore;if(!flMore)alOpen=false;shell();return}
 if(act==='ldef'){const P=proj(pid),did=b.closest('[data-aid]')?.dataset.aid;if(!db||!P||!canSee(P)||P.closed||!cat[did])return;const cur=(P.lines?.[did]||{}).def||{},mx=lv(P,did,'p');
  dialog(`<h2>Kapot melden</h2><p><b>${esc(cat[did].name)}</b>: voor iets dat wel mee terugkomt, maar kapot is. Het komt op de kapotlijst van kantoor. Is het zoek of weggegooid, vul dat dan in bij Kapot/zoek.</p><label>Aantal kapot <small>(0 = melding intrekken)</small><input class="inp" name="k" inputmode="numeric" value="${n(cur.n)||1}"></label><label>Wat is er mis<input class="inp" name="note" value="${esc(cur.note||'')}"></label>`,fd=>{
   const k=Math.min(n(fd.k),mx||n(fd.k)),note=(fd.note||'').trim().slice(0,300);if(k&&!note)return toast('Vul in wat er mis is.');
   saveLine(P.id,did,{def:{n:k,note:k?note:'',by:me.id,at:new Date().toISOString(),imp:false}}).then(()=>toast(k?'Gemeld als kapot.':'Melding ingetrokken.'))});return}
 if(act==='resetback'){const P=proj(pid);if(!db||!P||!canSee(P)||P.closed)return;const patch={};for(const k in P.lines||{})if(lv(P,k,'p')>0&&(lv(P,k,'l')>0||P.lines[k].rc))patch[k]={r:0,rc:false,l:0};
  for(const k in pend)if(k.startsWith(P.id+'|'))delete pend[k];if(Object.keys(patch).length)queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).update({lines:patch})).then(()=>toast('Alles staat weer op compleet terug.'));return}
 if(act==='nadd'){if(!needDb())return;const tx=$('#ntx'),t=(tx.value||'').trim();if(!t){tx.focus();return toast('Typ eerst een opmerking.')}addNote(t,$('#npid').value,'','').then(()=>{tx.value='';toast('Opmerking geplaatst.')});return}
 if(act==='ndel'){if(!needDb())return;const id=b.closest('[data-nid]').dataset.nid,x=notes[id];if(!x||(x.by!==me.id&&!isSuper()))return;dialog(`<h2>Opmerking verwijderen?</h2><p>${esc(x.t.slice(0,200))}</p>`,()=>{saveNote(id,{x:true,t:''})});return}
 if(act==='rdel'){if(!needDb())return;const uid=b.closest('[data-uid]').dataset.uid;if(uid===me.id)return toast('Je eigen profiel kun je niet intrekken.');dialog(`<h2>Profiel intrekken?</h2><p>${esc(pname(uid))} ziet daarna geen weekenden meer in deze app.</p>`,()=>{queue('roles/'+uid,()=>db.collection('roles').doc(uid).delete())});return}
 if(act==='newproj'){if(!needDb())return;dialog(`<h2>Nieuw event</h2>`+projForm(null,true),fd=>{
  const d=dates(fd);if(!d)return toast('De einddatum ligt vóór de begindatum.');
  const id='p'+Date.now().toString(36),src=proj(fd.src),lines={};
  (fd.nkind&&fd.nkind.trim()?ensureKind(fd.nkind,fd.nbrand):Promise.resolve(fd.kind||'')).then(kind=>{let skip=0;
  if(src)for(const k in src.lines||{}){if(cat[k]&&!allowed(cat[k],{kind})){skip++;continue}const s=src.lines[k];lines[k]={q:n(s.q),p:0,r:0,l:0,n:s.n||''}}
  return db.collection('projects').doc(id).set({name:fd.name.trim(),kind,start:d.start,end:d.end,place:fd.place.trim(),template:false,closed:false,created:today,lines})
   .then(()=>{mode='plan';location.hash='p-'+id;if(skip)toast(skip+' artikel(en) niet overgenomen: die horen bij een andere eventsoort.')})}).catch(e=>toast(errMsg(e)))});return}
 if(act==='newart'){if(!needDb())return;dialog(`<h2>Nieuw artikel</h2>`+artForm({loc:'Loods',type:'duurzaam'},true),fd=>{
  let id=slug(fd.name),i=2;const base=id;while(cat[id])id=base+'-'+i++;
  const it={name:fd.name.trim(),cat:fd.cat.trim()||'Overig',type:fd.type,loc:fd.loc.trim(),code:fd.cs_s&&fd.cs_v&&fd.cs_l&&isLoods({loc:fd.loc})?`${fd.cs_s}-${fd.cs_v}-${fd.cs_l}`:'',stock:n(fd.stock)};if(fd.stock!=='')it.cnt=today;if(UNITS.includes(fd.unit)&&fd.unit!=='stuks')it.unit=fd.unit;
  saveItems({[id]:it}).then(()=>{toast('Artikel toegevoegd');location.hash='a-'+id})});return}
 if(act==='rencat'){if(!needDb())return;const old=b.dataset.cat;
  dialog(`<h2>Categorie hernoemen</h2><p>Alle artikelen in “${esc(old)}” krijgen de nieuwe categorie. Kies een bestaande naam om twee categorieën samen te voegen.</p><label>Nieuwe naam<input class="inp" name="cat" list="cats" required value="${esc(old)}"></label>`,fd=>{
   const nw=fd.cat.trim();if(!nw||nw===old)return;const patch={};for(const k in cat)if(cat[k].cat===old)patch[k]={cat:nw};
   saveItems(patch).then(()=>toast('Categorie hernoemd'))});return}
 if(act==='addkind'&&route==='artikel'&&cat[pid]){const v=$('#newkind').value;if(!v.trim())return toast('Typ eerst een naam.');const id=pid,br=$('#newbrand').value;ensureKind(v,br).then(k=>{const only=[...new Set([...onlyOf(cat[id]),k])];setOnly(id,only)});return}
 if(act==='kinds'){location.hash='soorten';return}
 if(act==='kldel'){if(!needDb())return;const k=b.dataset.k,old=klId(k);dialog(`<h2>Logo verwijderen?</h2><p>Het logo van “${esc(k)}” wordt verwijderd.</p>`,()=>{saveCfg({klogo:{[k]:''}}).then(()=>{if(old&&assets)assets.delete(old).catch(()=>{});toast('Logo verwijderd')})});return}
 if(act==='ld'&&route==='project'){const P0=P,ids=(b.closest('[data-ids]')?.dataset.ids||'').split(',').filter(Boolean);if(!P0||P0.closed||!ids.length)return;const on=!ids.every(id=>P0.lines[id]?.ld);const patch={};for(const id of ids)patch[id]={ld:on};queue('projects/'+P0.id,()=>db.collection('projects').doc(P0.id).update({lines:patch}));return}
 if(act==='ladenset'){lastEv=pid;location.hash='laden';return}
 if(act==='vadd'){if(!needDb())return;const id='v'+Date.now().toString(36);saveCfg({veh:{[id]:{name:'Nieuw voertuig',kind:'bus',L:300,B:170,H:180,kg:1000,aid:''}}});return}
 if(act==='vdel'){if(!needDb())return;const id=b.closest('[data-vid]').dataset.vid;dialog(`<h2>Voertuig verwijderen?</h2><p>“${esc(vehs[id]?.name||'')}” wordt uit de laadplanning gehaald.</p>`,()=>{saveCfg({veh:{[id]:{name:''}}})});return}
 if(act==='uup'||act==='udown'){if(!needDb())return;const u=listLaden(),i=+b.dataset.i,j=act==='uup'?i-1:i+1;if(j<0||j>=u.length)return;[u[i],u[j]]=[u[j],u[i]];saveCfg({unload:u});return}
 if((act==='vinc'||act==='vdec')&&route==='project'){const P0=P,v=vehs[b.closest('[data-vid]').dataset.vid];if(!P0||P0.closed||!v||!v.aid||!cat[v.aid])return;const cur=P0.lines?.[v.aid]?lv(P0,v.aid,'q'):0,nq=Math.max(0,cur+(act==='vinc'?1:-1));
  if(P0.lines?.[v.aid])setField(P0.id,v.aid,'q',nq);else if(nq)saveLine(P0.id,v.aid,{q:nq,p:0,r:0,l:0,n:''}).then(()=>kickSync(P0.id));return}
 if(act==='fclr'){floc=fstel=fcat=ftype='';renderDyn();return}
 if(act==='sdir'){const c=b.dataset.ctx;sdir[c]=-sdir[c];shell();return}
 if(act==='sortcol'){const k=b.dataset.k;if(srt.voorraad===k)sdir.voorraad=-sdir.voorraad;else{srt.voorraad=k;sdir.voorraad=1}renderDyn();return}
 if(act==='fb'){fbrand=b.dataset.b;shell();return}
 if(act==='kb'){if(!needDb())return;const k=b.dataset.k,br=b.dataset.b,cur=brandsOf(k);saveKB(k,cur.includes(br)?cur.filter(x=>x!==br):[...cur,br]);return}
 if(act==='kdel'){if(!needDb())return;const k=b.dataset.k;saveKinds(kinds.filter(x=>x!==k)).then(()=>toast('Eventsoort '+k+' verwijderd'));return}
 if(act==='addk'){if(!needDb())return;const v=$('#nkName').value,br=$('#nkBrand').value;if(!v.trim())return toast('Typ eerst een naam.');ensureKind(v,br).then(k=>{if(br&&!brandsOf(k).includes(br))saveKB(k,[...brandsOf(k),br]);$('#nkName').value='';toast('Eventsoort '+k+' toegevoegd')});return}
 if(act==='rmphoto'&&route==='artikel'&&cat[pid]?.foto){const id=pid,old=cat[id].foto;dialog(`<h2>Foto verwijderen?</h2><p>De foto van “${esc(cat[id].name)}” wordt definitief verwijderd.</p>`,()=>{saveItems({[id]:{foto:null}}).then(()=>assets&&assets.delete(old).catch(()=>{})).then(()=>toast('Foto verwijderd'))});return}
 if(!P)return;
 /* koppeling productiesheet */
 if(act==='linksheet'){if(!needDb())return;dialog(`<h2>Productiesheet koppelen</h2><p>Plak de link van de productiesheet van dit weekend. De app zoekt zelf het tabblad met de picklist. Daarna lopen de aantallen in de sheet en in de app gelijk.</p>
  <label>Link van de productiesheet<input class="inp" name="url" required placeholder="https://docs.google.com/spreadsheets/d/…"></label>
  <label>Tabblad <small>(leeg = automatisch het tabblad met “picklist” in de naam)</small><input class="inp" name="tab"></label>
  <label>Als sheet en app bij het koppelen verschillen<select class="inp" name="prefer"><option value="sheet">De productiesheet geldt</option><option value="app">De app geldt</option></select></label>`,fd=>{const m=/\/d\/([A-Za-z0-9_-]{20,})/.exec(fd.url)||/^([A-Za-z0-9_-]{20,})$/.exec(fd.url.trim());if(!m)return toast('Plak de link van de productiesheet uit je browser.');
   syncSet(P,{sheet:{id:m[1],tab:(fd.tab||'').trim(),prefer:fd.prefer==='app'?'app':'sheet',k:Date.now().toString(36)},sync:{at:'',err:'',addErr:0,unm:[],conf:[],gone:[]},syncReq:new Date().toISOString()}).then(()=>toast('Gekoppeld. De picklist wordt binnen een paar minuten gelijkgezet.'))});return}
 if(act==='unlinksheet'){dialog(`<h2>Koppeling verbreken?</h2><p>De aantallen in de app en in de productiesheet blijven staan, maar lopen daarna niet meer gelijk.</p>`,()=>{syncSet(P,{sheet:null,syncReq:''}).then(()=>toast('Koppeling verbroken'))});return}
 if(act==='syncnow'){syncSet(P,{syncReq:new Date().toISOString()}).then(()=>toast('Aangevraagd. Binnen een paar minuten staan sheet en app gelijk.'));return}
 if(act==='cfs'||act==='cfa'){const st=sst(P.id),c=st.conf.find(x=>x.aid===aid);if(!c||!P.sheet)return;
  /* sheet geldt: app neemt het aantal over. App geldt: de sheet-stand wordt de nieuwe basis, zodat het script het app-aantal terugschrijft. */
  syncSet(P,{lines:{[aid]:act==='cfs'?{q:n(c.Sn),sv:c.S,sq:n(c.Sn),sk:P.sheet.k}:{sv:c.S,sk:P.sheet.k}},sync:{conf:st.conf.filter(x=>x.aid!==aid)},syncReq:new Date().toISOString()});return}
 if(act==='uign'||act==='unew'){const key=b.closest('[data-key]').dataset.key,st=sst(P.id),u=st.unm.find(x=>x.key===key);if(!u)return;
  const setMap=v=>syncSet(P,{map:{[key]:v},sync:{unm:st.unm.filter(x=>x.key!==key)},syncReq:new Date().toISOString()});
  if(act==='uign'){setMap('-');return}
  let id=slug(u.name),i=2;const base=id;while(cat[id])id=base+'-'+i++;
  const cn=Object.values(cat).map(a=>a.cat).find(c=>c&&c.toLowerCase()===(u.cat||'').toLowerCase())||(u.cat?u.cat.charAt(0).toUpperCase()+u.cat.slice(1).toLowerCase():'Overig');
  saveItems({[id]:{name:u.name,cat:cn,type:'duurzaam',loc:'Loods',code:'',stock:0}}).then(()=>setMap(id)).then(()=>toast('Artikel “'+u.name+'” aangemaakt in '+cn+'.'));return}
 if(act==='editproj'){dialog(`<h2>Gegevens wijzigen</h2>`+projForm(P,false),fd=>{
  const d=dates(fd);if(!d)return toast('De einddatum ligt vóór de begindatum.');
  queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).update({name:fd.name.trim(),start:d.start,end:d.end,place:fd.place.trim()}))
   .then(()=>fd.nkind&&fd.nkind.trim()?ensureKind(fd.nkind,fd.nbrand):(fd.kind||'')).then(kind=>queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).update({kind})))
   .then(()=>{const Q=proj(P.id),n=Q?Object.keys(Q.lines||{}).filter(k=>cat[k]&&!allowed(cat[k],Q)).length:0;if(n)toast(n+' regel(s) horen niet bij deze eventsoort; ze staan in het rood.')})});return}
 if(act==='delproj'){dialog(`<h2>Event verwijderen?</h2><p>“${esc(P.name)}” en de hele picklist worden verwijderd. Dit kan niet ongedaan worden gemaakt.${P.sheet?' De productiesheet zelf blijft bestaan.':''}</p>`,()=>{
  db.collection('projects').doc(P.id).delete().then(()=>{location.hash='events'}).catch(e=>toast(errMsg(e)))});return}
 if(act==='close'){const ids=Object.keys(P.lines||{}).filter(k=>lv(P,k,'p')>0);
  const over=ids.filter(k=>rv(P,k)+lv(P,k,'l')>lv(P,k,'p'));
  if(over.length){toast('Bij '+over.length+' regel(s) is meer teruggemeld dan er mee is. Pas dat eerst aan.');onlyOpen=true;shell();return}
  const rows=ids.map(k=>{const p=lv(P,k,'p'),r=rv(P,k),l=lv(P,k,'l');return{k,r,l,gone:p-r}});
  const back=rows.reduce((t,x)=>t+x.r,0),dev=rows.filter(x=>x.gone>0);
  dialog(`<h2>Retour doorvoeren</h2><p><b>${back}</b> stuks gaan terug op voorraad (${rows.length} regels).</p>${dev.length?`<p>Deze aantallen gaan van de voorraad af:</p><ul>${dev.map(x=>`<li>${x.gone} × ${esc(art(x.k).name)}${x.gone>x.l?' (niet teruggemeld)':''}</li>`).join('')}</ul>`:'<p>Alles komt compleet terug.</p>'}<p>Daarna is het event afgesloten en alleen nog te bekijken.</p>`,()=>{
   const lines={},patch={};for(const x of rows){lines[x.k]={r:x.r,l:x.gone,rc:true};if(x.gone>0&&cat[x.k])patch[x.k]={stock:Math.max(n(cat[x.k].stock)-x.gone,0)}}
   for(const k in pend)if(k.startsWith(P.id+'|')){clearTimeout(timers[k]);delete pend[k]}
   queue('projects/'+P.id,()=>db.closeEvent(P.id,lines,today).then(()=>toast('Retour doorgevoerd, event afgesloten')))});return}
 if(!aid||P.closed)return;
 if(act==='inc'||act==='dec'){const f=b.dataset.f,cur=f==='r'?rv(P,aid):lv(P,aid,f),d=act==='inc'?1:-1;
  if(f==='l'&&!(P.lines[aid]?.rc)&&!((P.id+'|'+aid+'|r') in pend)){setField(P.id,aid,'l',Math.max(0,cur+d));return}
  setField(P.id,aid,f,Math.max(0,cur+d));return}
 if(act==='ord'){const was=!!P.lines[aid]?.ord;saveLine(P.id,aid,{ord:was?'':today}).then(()=>toast(was?'Teruggezet naar nog niet besteld':'Gemarkeerd als besteld bij de verhuurder'));return}
 if(act==='all'){const q=lv(P,aid,'q'),p=lv(P,aid,'p');setField(P.id,aid,'p',q>0&&p>=q?0:q);return}
 if(act==='allback'){setField(P.id,aid,'r',Math.max(lv(P,aid,'p')-lv(P,aid,'l'),0));return}
 if(act==='rm'){
  /* gekoppeld aan een sheet: de regel blijft bestaan met aantal 0, zodat de 0 ook in de sheet komt */
  if(P.sheet&&synced(P,P.lines[aid])){if(lv(P,aid,'p')>0)return toast('Dit artikel is al gepickt. Zet eerst Gepickt op 0.');saveLine(P.id,aid,{q:0}).then(()=>{toast(art(aid).name+' van de lijst gehaald; in de sheet komt 0 te staan.');kickSync(P.id,800)});return}
  const d=structuredClone(P);delete d.id;delete d.lines[aid];
  queue('projects/'+P.id,()=>db.collection('projects').doc(P.id).set(d)).then(()=>toast(art(aid).name+' van de lijst gehaald'))}
});
document.addEventListener('click',e=>{if(e.target.closest('[data-alo]'))alNext=true;const bm=$('#t-beheer');if(bm){const on=e.target.closest('#bbtn')?!bm.classList.contains('open'):false;bm.classList.toggle('open',on);$('#bbtn').setAttribute('aria-expanded',String(on))}},true);
document.addEventListener('change',e=>{const t=e.target;
 if(t.id==='nflt'){nfilter=t.value;renderDyn();return}
 if(t.id==='aflt'){afilter=t.value;renderDyn();return}
 if(t.id==='lall'){ledAll=t.checked;renderDyn();return}
 if(t.id==='reladd'){const a=cat[pid],x=artByLabel(t.value);t.value='';if(!isAdmin()||!a||route!=='artikel')return;if(!x||x===pid)return toast('Kies een ander artikel uit de lijst.');t.blur();saveItems({[pid]:{rel:[...new Set([...relOf(a),x])]}}).then(()=>toast(cat[x].name+' gekoppeld.'));return}
 const admOnly=t.classList.contains('rsup')||t.classList.contains('klup')||t.classList.contains('cam')||!!t.dataset.vf||t.classList.contains('kk')||(t.dataset.p&&t.closest('.cs'))||((route==='artikel'||route==='voorraad')&&!!t.dataset.f)||!!t.dataset.rf||t.classList.contains('rev');
 if(admOnly&&!isAdmin())return;
 if(t.classList.contains('rsup')){const uid=t.closest('[data-uid]').dataset.uid,cur=roles[uid];if(!cur||uid===me.id||!isSuper())return;saveRole(uid,{role:'beheerder',events:cur.events,super:t.checked});return}
 if(t.dataset.rf||t.classList.contains('rev')){const rowEl=t.closest('[data-uid]');if(!rowEl||!db)return;const uid=rowEl.dataset.uid,cur=roles[uid]||{role:'fl',events:[]};
  if(uid===me.id)return;if(t.dataset.rf)saveRole(uid,{role:t.value,events:cur.events});else saveRole(uid,{role:cur.role,events:[...rowEl.querySelectorAll('.rev:checked')].map(x=>x.value)});return}
 if(t.classList.contains('umap')){const P=proj(pid),key=t.closest('[data-key]')?.dataset.key,id=artByLabel(t.value);if(!P||!canSee(P)||!key)return;if(!id){if(t.value)toast('Kies een artikel uit de lijst.');return}
  const st=sst(P.id);syncSet(P,{map:{[key]:id},sync:{unm:st.unm.filter(x=>x.key!==key)},syncReq:new Date().toISOString()});return}
 if(t.classList.contains('klup')){const fl=t.files&&t.files[0],k=t.dataset.k;t.value='';if(fl&&k)setKindLogo(k,fl);return}
 if(t.classList.contains('cam')){const fl=t.files&&t.files[0];t.value='';if(fl&&pid)setPhoto(pid,fl);return}
 if(t.id==='ft'){ftype=t.value;renderDyn();return}
 if(t.id==='oo'){onlyOpen=t.checked;renderDyn();return}
 if(t.id==='oall'){ovAll=t.checked;renderDyn();return}
 if(t.id==='bl'){byLoc=t.checked;renderDyn();return}
 if(t.id==='fs'){fstel=t.value;renderDyn();return}
 if(t.id==='fk'){fkind=t.value;renderDyn();return}
 if(t.id==='oh'){onlyHuur=t.checked;renderDyn();return}
 if(t.classList.contains('vsel')){const P0=proj(pid),ids=(t.closest('[data-ids]')?.dataset.ids||'').split(',').filter(Boolean);if(!P0||!canSee(P0)||P0.closed||!ids.length)return;const patch={};for(const id of ids)patch[id]={veh:t.value};queue('projects/'+P0.id,()=>db.collection('projects').doc(P0.id).update({lines:patch}));return}
 if(t.dataset.vf){const id=t.closest('[data-vid]').dataset.vid,f=t.dataset.vf;let v=t.value.trim();if(['L','B','H','kg'].includes(f))v=n(v);if(f==='name'&&!v){t.value=vehs[id]?.name||'';return}saveCfg({veh:{[id]:{[f]:v}}});return}
 if(t.id==='fl'){floc=t.value;if(floc&&floc!=='Loods')fstel='';renderDyn();return}
 if(t.id==='fc'){fcat=t.value;renderDyn();return}
 if(t.id==='srt'){srt[t.dataset.ctx]=t.value;sdir[t.dataset.ctx]=1;shell();return}
 if(t.classList.contains('kk')&&route==='artikel'&&cat[pid]){for(const x of document.querySelectorAll('.kk'))if(x.value===t.value)x.checked=t.checked;const id=pid,only=[...new Set([...document.querySelectorAll('.kk:checked')].map(x=>x.value))];setOnly(id,only);return}
 if(t.dataset.p&&t.closest('.cs')){const cs=t.closest('.cs'),row=t.closest('[data-aid]');if(!row||!db)return;
  const g=k=>cs.querySelector(`[data-p="${k}"]`).value,S=g('s'),V=g('v'),L=g('l');
  if(!S&&!V&&!L){saveItems({[row.dataset.aid]:{code:''}});return}
  if(S&&V&&L){saveItems({[row.dataset.aid]:{code:`${S}-${V}-${L}`}}).then(()=>toast('Plek opgeslagen: stelling '+S+', vak '+V+', laag '+L));return}
  return}
 if(t.id==='add'){const v=t.value;const id=artByLabel(v);t.value='';const P=proj(pid);
  if(!id||!P||!canSee(P))return toast('Kies een artikel uit de lijst, of laat het eerst aanmaken bij Voorraad.');
  if(P.lines?.[id]&&!hiddenLine(P,id))return toast('Staat al op de lijst');
  if(!allowed(cat[id],P))return toast('Dit artikel hoort alleen bij: '+onlyOf(cat[id]).join(', '));
  saveLine(P.id,id,P.lines?.[id]?{q:1}:{q:1,p:0,r:0,l:0,n:''}).then(()=>{toast(cat[id].name+' toegevoegd');kickSync(P.id)});
  const ms=relMissing(P,id);if(ms.length)dialog(`<h2>Hoort er ook bij</h2><p>Wie <b>${esc(cat[id].name)}</b> meeneemt, heeft deze ook nodig. Vink uit wat je niet wilt toevoegen.</p>${ms.map(x=>`<label class="chk" style="color:var(--ink);font-size:16px;display:flex"><input type="checkbox" name="r_${esc(x)}" checked> ${esc(cat[x].name)}</label>`).join('')}`,fd=>addRel(P.id,ms.filter(x=>fd['r_'+x])));
  return}
 const f=t.dataset.f,row=t.closest('[data-aid]');if(!f||!row||!db)return;const aid=row.dataset.aid;
 if(f==='loc'&&(route==='artikel'||route==='voorraad')){const v=t.value.trim(),l=v.toLowerCase();const lc=t.closest('.two')?.querySelector('.lc');if(lc)lc.style.display=(!l||l==='loods')?'':'none';saveItems({[aid]:(!l||l==='loods')?{loc:v}:{loc:v,code:''}});return}
 if(route==='artikel'){let v=t.value.trim();
  if(f==='name'&&!v){t.value=cat[aid]?.name||'';return toast('Naam mag niet leeg zijn.')}
  if(f==='kg'){v=v===''?null:Math.round(parseFloat(v.replace(',','.'))*1000)/1000;if(v!==null&&!isFinite(v)){t.value='';return toast('Vul een getal in, bv. 2,5')}}
  if(f==='stock'){saveItems({[aid]:v===''?{stock:0,cnt:null}:{stock:n(v),cnt:today}});return}
  if(f==='cat')v=v||'Overig';
  saveItems({[aid]:{[f]:v}});return}
 if(route==='voorraad'){const patch=f==='stock'?(t.value.trim()===''?{stock:0,cnt:null}:{stock:n(t.value),cnt:today}):{[f]:t.value.trim()};saveItems({[aid]:patch});return}
 const P=proj(pid);if(!P||!canSee(P)||P.closed)return;
 if(f==='n'){saveLine(P.id,aid,{n:t.value.trim()});return}
 setField(P.id,aid,f,n(t.value))});
let psT;
document.addEventListener('input',e=>{if(e.target.name==='loc'&&e.target.closest('#dlgf')){const lc=$('#dlgf .lc');if(lc)lc.style.display=isLoods({loc:e.target.value})?'':'none'}
 if(e.target.id==='q'){search=e.target.value;renderDyn()}});
document.addEventListener('focusout',()=>{if(needRender)setTimeout(()=>{if(!editing())renderDyn()},0)});
window.addEventListener('hashchange',()=>{const old=pid,oldR=route;parseHash();let rs=null;autoKey='';
 if(back&&oldR==='artikel'&&route===back.route){rs=back;back=null;({search,ftype,fstel,fkind,onlyOpen}=rs.st);srt=rs.st.srt;sdir=rs.st.sdir}
 else{if(route!=='artikel')back=null;if(pid!==old||route!==oldR){alOpen=alNext;alNext=false;search='';onlyOpen=route==='overzicht';ftype='';fstel='';floc='';fcat='';if(route==='project'&&pid!==old&&myRole()==='fl'){const P=proj(pid);if(P)mode=stepFor(P)}}}
 shell();
 if(rs)requestAnimationFrame(()=>requestAnimationFrame(()=>{const el=document.querySelector(`#list [data-aid="${CSS.escape(rs.aid)}"]`);
  if(el){el.scrollIntoView({block:'center'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),2200)}else scrollTo(0,rs.y)}))
 else if(route!==oldR||pid!==old)scrollTo(0,0)});
/* ---------- start ---------- */
parseHash();shell();
(async()=>{
 const c=window.claude,use=k=>c&&c.use?c.use(k).catch(()=>null):Promise.resolve(null);
 [db,user,assets]=await Promise.all([use('db'),use('user'),use('assets')]);
 if(user){try{const m=await user.me();me={id:m.id,isOwner:!!m.isOwner,canEdit:!!m.canEdit}}catch(e){}}
 if(!db){note('Opslaan is in deze weergave niet beschikbaar. Open de app ingelogd via claude.ai.');return}
 let got=0;const t=setTimeout(()=>note('De gegevens zijn nog niet bereikbaar. Even geduld…'),10000);
 const done=fc=>{if(!fc&&++got>=1){clearTimeout(t);note('')}};
 const auth=()=>{const was=authReady,r0=was?myRole()+'|'+myEvents().join(','):'';return()=>{authReady=true;if(!was||r0!==myRole()+'|'+myEvents().join(','))shell();else refresh()}};
 db.collection('roles').onSnapshot(s=>{const fin=auth();roles={};for(const d of s.docs)roles[d.id]=d.data();fin()},()=>{const fin=auth();roles={};fin()});
 db.doc('catalog/main').onSnapshot(s=>{catExists=s.exists;const it=(s.exists&&s.data().items)||{};cat={};for(const k in it)if(it[k]&&it[k].name)cat[k]=it[k];ready=true;done(s.metadata.fromCache);reconcile();refresh()},
  e=>{clearTimeout(t);note('De catalogus kan niet geladen worden.')});
 db.doc('config/main').onSnapshot(s=>{cfgExists=s.exists;const k=s.exists&&s.data().kinds;kinds=Array.isArray(k)?k.filter(x=>typeof x==='string'&&x):[];const m=s.exists&&s.data().kb;kb=m&&typeof m==='object'?m:{};const kl=s.exists&&s.data().klogo;klogo=kl&&typeof kl==='object'?kl:{};const vv=s.exists&&s.data().veh;vehs=vv&&typeof vv==='object'?vv:{};const uu=s.exists&&s.data().unload;unload=Array.isArray(uu)?uu.filter(x=>typeof x==='string'):[];refresh()},()=>{});
 db.doc('ledger/main').onSnapshot(s=>{ledgerExists=s.exists;const d=s.exists?s.data():{};ledger={loans:(d&&d.loans)||{},defs:(d&&d.defs)||{}};ledgerLoaded=true;reconcile();if(route==='uitleen')refresh()},()=>{});
 db.doc('notes/main').onSnapshot(s=>{notesExists=s.exists;const it=s.exists&&s.data().items;notes=it&&typeof it==='object'?it:{};if(route==='opmerkingen')refresh()},()=>{});
 db.collection('projects').onSnapshot(s=>{projects=s.docs.map(d=>Object.assign({id:d.id},d.data()));ready=true;projLoaded=true;done(s.metadata.fromCache);reconcile();refresh()},
  e=>{clearTimeout(t);note('De events kunnen niet geladen worden.')});
})();
}

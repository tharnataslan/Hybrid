/* Fitness Tracker — autenticação e sincronização (Supabase, offline-first) */
const CFG=window.FIT_CONFIG||{},ALL=['profiles','workout_splits','exercises','workout_logs','workout_log_items','food_entries','water_entries','runs','body_measurements'];
let sb=null,UID=null,EMAIL='',base={},Q=[],busy=false,syncErr='';
const LS=(k,v)=>v===undefined?localStorage.getItem(k):v===null?localStorage.removeItem(k):localStorage.setItem(k,v),qk=()=>'fit_q_'+UID,ck=()=>'fit_c_'+UID,persist=()=>LS(qk(),JSON.stringify(Q)),cacheSave=()=>{if(UID)LS(ck(),JSON.stringify(S))};
const BMAP=[['weight','weight'],['abd','abdomen'],['arm','arm'],['chest','chest'],['waist','waist'],['leg','leg'],['fat','body_fat']];
/* estado da interface -> linhas do banco */
function rows(s){const o={};ALL.forEach(t=>o[t]={});const z=s.set;
o.profiles[UID]={id:UID,name:z.name,weight:z.weight,water_goal:z.water,kcal_goal:z.kcal,protein_goal:z.p,carbs_goal:z.c,fat_goal:z.f,goal:z.goal,accent:z.acc};
s.splits.forEach((sp,i)=>{o.workout_splits[sp.id]={id:sp.id,name:sp.name,position:i};sp.ex.forEach((e,j)=>o.exercises[e.id]={id:e.id,split_id:sp.id,name:e.name,muscle_group:e.group,sets:e.sets,reps:e.reps,load_kg:e.load,rest_s:e.rest,done:!!e.done,position:j})});
s.log.forEach(l=>{o.workout_logs[l.id]={id:l.id,log_date:l.date,split_name:l.split,volume:l.vol};l.items.forEach(i=>o.workout_log_items[i.id]={id:i.id,log_id:l.id,name:i.name,load_kg:i.load,volume:i.vol})});
s.food.forEach(x=>o.food_entries[x.id]={id:x.id,entry_date:x.date,meal:x.meal,name:x.name,qty:x.qty,unit:x.unit,kcal:x.kcal,protein:x.p,carbs:x.c,fat:x.f});
s.water.forEach(x=>o.water_entries[x.id]={id:x.id,entry_date:x.date,ml:x.ml});
s.runs.forEach(x=>o.runs[x.id]={id:x.id,run_date:x.date,km:x.km,duration_s:x.sec,run_type:x.type,notes:x.notes||null});
s.body.forEach(x=>{const r={id:x.id,measured_on:x.date};BMAP.forEach(([a,b])=>r[b]=x[a]??null);o.body_measurements[x.id]=r});return o}
/* linhas do banco -> estado da interface */
function fromRows(R,p){const s=emptyS(),g=t=>R[t]||[],pos=(a,b)=>a.position-b.position,ex=g('exercises').sort(pos),it=g('workout_log_items');
if(p)s.set={name:p.name,weight:p.weight,water:p.water_goal,kcal:p.kcal_goal,p:p.protein_goal,c:p.carbs_goal,f:p.fat_goal,goal:p.goal,acc:p.accent};
s.splits=g('workout_splits').sort(pos).map(x=>({id:x.id,name:x.name,ex:ex.filter(e=>e.split_id==x.id).map(e=>({id:e.id,name:e.name,group:e.muscle_group,sets:e.sets,reps:e.reps,load:e.load_kg,rest:e.rest_s,done:e.done}))}));
s.log=g('workout_logs').map(l=>({id:l.id,date:l.log_date,split:l.split_name,vol:l.volume,items:it.filter(i=>i.log_id==l.id).map(i=>({id:i.id,name:i.name,load:i.load_kg,vol:i.volume}))}));
s.food=g('food_entries').map(x=>({id:x.id,date:x.entry_date,meal:x.meal,name:x.name,qty:x.qty,unit:x.unit,kcal:x.kcal,p:x.protein,c:x.carbs,f:x.fat}));
s.water=g('water_entries').map(x=>({id:x.id,date:x.entry_date,ml:x.ml}));
s.runs=g('runs').map(x=>({id:x.id,date:x.run_date,km:x.km,sec:x.duration_s,type:x.run_type,notes:x.notes||''}));
s.body=g('body_measurements').map(x=>{const b={id:x.id,date:x.measured_on};BMAP.forEach(([a,c])=>{if(x[c]!=null)b[a]=x[c]});return b});return s}
/* compara o estado atual com o último estado conhecido e enfileira as mudanças */
function track(){if(!UID)return;const n=rows(S);for(const t of ALL){const a=base[t]||{},b=n[t];
for(const id in b)if(JSON.stringify(a[id])!=JSON.stringify(b[id]))enq({op:'u',t,id,row:b[id]});
for(const id in a)if(!(id in b))enq({op:'d',t,id})}base=n;persist();flush()}
function enq(o){const i=Q.findIndex(q=>q.t==o.t&&q.id==o.id);i>=0?Q[i]=o:Q.push(o)}
async function flush(){if(busy||!sb||!UID||!Q.length||!navigator.onLine)return;busy=true;syncErr='';let rej='',ok=0,rf=0;render();
try{while(Q.length){const o=Q[0],r=o.op=='u'?await sb.from(o.t).upsert(o.t=='profiles'?o.row:{...o.row,user_id:UID}):await sb.from(o.t).delete().eq('id',o.id);
if(r.error){const m=r.error.message||'';
if(r.status==401||/jwt|token/i.test(m)){if(rf++||(await sb.auth.refreshSession()).error){showLogin('Sessão expirada. Entre novamente — suas alterações pendentes foram mantidas.');break}continue}
if(r.status===0||/fetch|network|load failed|timeout/i.test(m)){syncErr='sem conexão com o servidor';break}
rej=m+' ('+o.t+')';Q.shift();persist();continue}
Q.shift();persist();ok++}}catch(e){syncErr=e.message||String(e)}
busy=false;if(rej){await pull();syncErr='Registro rejeitado pelo servidor: '+rej}else if(!Q.length&&ok&&!syncErr)toast('Sincronizado com a nuvem ✓');render()}
async function fetchAll(t){let out=[],i=0;for(;;){const{data,error}=await sb.from(t).select('*').order('id').range(i,i+999);if(error)throw error;out=out.concat(data);if(data.length<1000)return out;i+=1000}}
async function pull(){if(!sb||!UID||!navigator.onLine||$('#m').classList.contains('on'))return;await flush();if(Q.length)return;
try{const R={};await Promise.all(ALL.map(async t=>R[t]=await fetchAll(t)));const p=R.profiles.find(x=>x.id==UID);S=fromRows(R,p);base=rows(S);if(p)cacheSave();else{base.profiles={};track();cacheSave()}syncErr='';render()}catch(e){syncErr='não foi possível carregar da nuvem: '+(e.message||e);render()}}
const syncBar=()=>{const n=Q.length;const m=!navigator.onLine?`📡 Você está offline. ${n?n+' alteração(ões) aguardando sincronização.':'Dados em cache.'} Nada se perde.`:syncErr?`⚠️ Falha de sincronização: ${esc(syncErr)}. ${n} pendente(s). <a href=# style="color:var(--a)" onclick="flush().then(pull);return false">Tentar novamente</a>`:busy||n?`☁️ Sincronizando ${n} alteração(ões)…`:'';return m?`<div class=ban>${m}</div>`:''};
/* autenticação */
const A=()=>$('#auth'),tr=x=>/invalid login/i.test(x)?'E-mail ou senha incorretos.':/already registered/i.test(x)?'Este e-mail já está cadastrado.':/fetch|network/i.test(x)?'Sem conexão. Tente novamente online.':x;
function authBox(h){A().innerHTML=`<div class=ab><div class=lg style="justify-content:center;margin:0;font-size:26px"><i>${ic('bolt',18)}</i><span>FITNESS <b>TRACKER</b></span></div>${h}</div>`;A().classList.add('on')}
const hideAuth=()=>{A().classList.remove('on');A().innerHTML=''},am=x=>$('#au_msg').textContent=x;
function showLogin(msg=''){authBox(`<p class=mt style="text-align:center">Seus dados ficam salvos na nuvem, só para você.</p><input id=au_email type=email autocomplete=username placeholder="E-mail"><input id=au_pass type=password autocomplete=current-password placeholder="Senha (mín. 8 caracteres)"><div class=er id=au_msg>${esc(msg)}</div><button class=bt style="justify-content:center" onclick="doAuth('in')">Entrar</button><button class="bt o" style="justify-content:center" onclick="doAuth('up')">Criar conta</button><a href=# class=mt style="text-align:center" onclick="doAuth('rec');return false">Esqueci minha senha</a>`)}
function showSetup(){authBox(`<div class=c><h3>Configuração necessária</h3><p class=mt>Preencha <b>SUPABASE_URL</b> e <b>SUPABASE_ANON_KEY</b> no arquivo <b>config.js</b> (veja o README). Sem isso o app não se conecta a nenhum banco.</p></div>`)}
function showReset(){authBox(`<p class=mt style="text-align:center">Defina sua nova senha.</p><input id=au_pass type=password autocomplete=new-password placeholder="Nova senha (mín. 8 caracteres)"><div class=er id=au_msg></div><button class=bt style="justify-content:center" onclick="doReset()">Salvar senha</button>`)}
async function doAuth(k){const e=$('#au_email').value.trim(),p=$('#au_pass').value;if(!/^\S+@\S+\.\S+$/.test(e))return am('Informe um e-mail válido.');
if(k=='rec'){const{error}=await sb.auth.resetPasswordForEmail(e,{redirectTo:location.origin});return am(error?tr(error.message):'Enviamos um link de recuperação para o seu e-mail.')}
if(p.length<8)return am('A senha precisa ter ao menos 8 caracteres.');am('Aguarde…');
const r=k=='in'?await sb.auth.signInWithPassword({email:e,password:p}):await sb.auth.signUp({email:e,password:p,options:{emailRedirectTo:location.origin}});
if(r.error)return am(tr(r.error.message));if(!r.data.session)return am('Conta criada. Confirme seu e-mail pelo link enviado e depois entre.');start(r.data.session)}
async function doReset(){const p=$('#au_pass').value;if(p.length<8)return am('A senha precisa ter ao menos 8 caracteres.');const{error}=await sb.auth.updateUser({password:p});if(error)return am(tr(error.message));const{data}=await sb.auth.getSession();history.replaceState(null,'',location.pathname);start(data.session)}
async function logout(){if(Q.length&&!confirm('Há '+Q.length+' alteração(ões) ainda não sincronizadas que serão perdidas. Sair mesmo?'))return;await sb.auth.signOut();LS(qk(),null);LS(ck(),null);LS('fit_last',null);UID=null;Q=[];S=emptyS();showLogin()}
function loadLocal(){try{S=JSON.parse(LS(ck()))||emptyS()}catch(e){S=emptyS()}Q=JSON.parse(LS(qk())||'[]');base=rows(S)}
async function start(ses){UID=ses.user.id;EMAIL=ses.user.email;LS('fit_last',UID+'|'+EMAIL);loadLocal();hideAuth();V.an=1;render();await pull()}
async function boot(){if(!CFG.SUPABASE_URL||!CFG.SUPABASE_ANON_KEY)return showSetup();
if(!sb){sb=supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
sb.auth.onAuthStateChange((ev)=>{if(ev=='PASSWORD_RECOVERY')showReset();else if(ev=='SIGNED_OUT'&&UID)showLogin('Sessão encerrada. Entre novamente.')})}
const{data}=await sb.auth.getSession();if(data.session)return start(data.session);
const last=LS('fit_last');if(last&&!navigator.onLine){const[u,e]=last.split('|');UID=u;EMAIL=e;loadLocal();hideAuth();V.an=1;return render()}
if(!/type=recovery/.test(location.hash))showLogin()}
addEventListener('online',()=>UID?pull():boot());addEventListener('offline',()=>render());
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&UID)pull()});
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
boot();

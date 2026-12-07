'use strict';
const q=id=>document.getElementById(id);
const form=q('config'), editor=q('configEditor'), field=name=>form.elements.namedItem(name);
const api=window.dock;
document.documentElement.classList.toggle('mac-titlebar',api.macTitlebar);
let selectedId, keyToken, session, current, connecting=false, busy=false, request=0, endpoint='';
let savedProfiles=[],verifiedHosts=[];
const icon=name=>{
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  const use=document.createElementNS(ns,'use');
  svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#i-'+name);svg.append(use);return svg;
};
const term=new Terminal({cursorBlink:true,fontSize:13,scrollback:3000,
  fontFamily:'SF Mono, Menlo, Monaco, monospace',
  theme:{background:'#101725',foreground:'#e3ecf8',cursor:'#63e39a',selectionBackground:'#35506e'}});
const fit=new FitAddon.FitAddon();
term.loadAddon(fit);
term.open(q('terminal'));
fit.fit();
term.writeln('CloudDock SSH · 选择服务器后连接');
const message=(m,bad=false)=>{q('notice').textContent=m;q('notice').title=m;q('notice').classList.toggle('error',bad);};
const error=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'');
const guard=fn=>async(...args)=>{try {await fn(...args);}catch(e){message(error(e),true);}};
const sessionRequest=(fn,...args)=>fn(...args).catch(()=>{});
term.onData(d=>{if(session?.shell)sessionRequest(api.input,session.id,d);});
term.onResize(({rows,cols})=>{if(session?.shell)sessionRequest(api.resize,session.id,rows,cols);});
new ResizeObserver(()=>fit.fit()).observe(q('terminal'));
api.onData(({id,chunk})=>{
  if(session?.id!==id && !connecting)return;
  term.write(new Uint8Array(chunk),()=>sessionRequest(api.ack,id,chunk.byteLength));
});
api.onExit(({id})=>{
  if(session?.id!==id)return;
  session.shell=false;
  q('terminalState').textContent='终端已退出';
  term.writeln('\r\n[终端已退出]');
});
api.onStatus(({id,message:m})=>{
  if(session?.id!==id)return;
  session=null;current=null;request++;busy=false;
  document.title='CloudDock SSH';
  q('fileRows').replaceChildren();q('path').value='';
  term.writeln('\r\n['+m+']');controls();message(m);
});
api.onProgress(({id,name,bytes,total})=>{
  if(session?.id!==id)return;
  const percent=total ? Math.min(100,Math.floor(bytes/total*100)) : 100;
  q('progress').hidden=false;q('progress').value=percent;
  message('上传 '+name+' · '+percent+'%');
});

function controls(){
  q('dot').className=connecting?'wait':session?'live':'';
  q('status').textContent=connecting?'正在连接…':session?'已连接':'未连接';
  q('endpoint').hidden=!session&&!connecting;q('endpoint').textContent=endpoint;
  if(!busy)q('progress').hidden=true;
  q('connect').disabled=!!session||connecting;
  q('disconnect').disabled=!session&&!connecting;
  q('terminalState').textContent=session?.shell?'SSH · 已连接':session?'终端不可用':'SSH · 未连接';
  q('fileState').textContent=session?.sftp?'SFTP · 已连接':session?'SFTP 不可用':'SFTP · 未连接';
  for(const name of ['parent','path','refresh','mkdir','upload'])q(name).disabled=!session?.sftp||busy;
  if(!session?.sftp){
    q('empty').hidden=false;q('fileCount').hidden=true;
    q('emptyTitle').textContent=session?'远程文件不可用':'还未连接服务器';
    q('emptyHint').textContent=session?'服务器未提供 SFTP，仍可使用 SSH 终端。':'连接后可浏览、下载或上传远程文件。';
  }
  q('dropTip').hidden=!session?.sftp;
  credentialControls();
}
function auth(){
  const key=field('auth').value==='key';
  q('keyrow').hidden=!key;
  q('secretLabel').textContent=key?'私钥口令（如有）':'密码';
  q('secret').required=false;
  q('secret').value='';
  credentialControls();
}
function readForm(){return {id:selectedId,label:field('label').value,host:field('host').value,
  port:field('port').value,username:field('username').value,auth:field('auth').value};}
function credentialControls(){
  const p=savedProfiles.find(p=>p.id===selectedId);
  const input=readForm();
  const matches=!!p?.remembered&&p.host===input.host.trim().toLowerCase()&&p.port===Number(input.port)&&
    p.username===input.username.trim()&&p.auth===input.auth;
  q('rememberRow').hidden=!api.macTitlebar;
  q('savedAuthActions').hidden=!matches;
  q('forgetCredential').disabled=connecting;
  q('editProfile').disabled=!p;
}
for(const name of ['host','port','username'])field(name).addEventListener('input',credentialControls);
const editorMessage=(text,bad=false)=>{
  q('configNotice').textContent=text;q('configNotice').classList.toggle('error',bad);
};
const editorAction=fn=>async(...args)=>{
  try{await fn(...args);}catch(e){editorMessage(error(e),true);message(error(e),true);}
};
q('forgetCredential').onclick=editorAction(async()=>{
  const id=selectedId;
  if(!id)return;
  await api.forgetCredential(id);
  if(selectedId===id)q('rememberCredential').checked=false;
  editorMessage('已忘记认证信息，服务器配置仍保留。');
});
function select(p){
  selectedId=p?.id;keyToken=undefined;q('keyname').textContent='未选择';
  q('rememberCredential').checked=api.macTitlebar;
  for(const [name,value] of Object.entries({label:'',host:'',port:22,username:'',auth:'password',...p})){
    if(name!=='id' && field(name))field(name).value=value;
  }
  q('remove').disabled=!selectedId;auth();
  q('configTitle').textContent=selectedId?'编辑服务器':'添加服务器';
  setSelected();
}
function edit(p,{login=false}={}){
  if(editor.open)editor.close();
  select(p);
  q('connect').hidden=!login;
  q('save').hidden=false;
  editorMessage(login?'可在此连接一次，或先保存认证信息再双击。':'保存不会连接服务器。');
  editor.showModal();
  (login&&p?.auth==='password'?q('secret'):field(p?.host?'username':'label')).focus();
}
function setSelected(){
  document.querySelectorAll('.server').forEach(b=>{
    const yes=b.dataset.id===selectedId;
    b.classList.toggle('selected',yes);
    if(yes)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  });
}
function renderProfiles(){
  const query=q('serverSearch').value.trim().toLocaleLowerCase();
  const entries=savedProfiles.filter(p=>[p.label,p.username,p.host].join(' ').toLocaleLowerCase().includes(query));
  const nav=q('profiles');
  q('searchBox').hidden=!savedProfiles.length;
  nav.replaceChildren();
  for(const p of entries){
    const row=document.createElement('div'), open=document.createElement('button');
    const button=document.createElement('button'), title=document.createElement('strong');
    const text=document.createElement('span'), addr=document.createElement('small');
    title.textContent=p.label;addr.textContent=p.username+'@'+p.host+':'+p.port;
    text.className='server-text';text.append(title,addr);
    button.type='button';button.className='server';button.dataset.id=p.id;
    button.title=p.label+' · '+addr.textContent+(p.remembered?' · 双击连接':' · 双击在新窗口打开');
    if(p.remembered){
      const badge=document.createElement('span');
      badge.className='remembered-dot';badge.title='已记住认证信息';
      badge.setAttribute('aria-label','已记住认证信息');
      button.append(badge);
    }
    button.append(icon('server'),text);
    button.onclick=()=>{selectedId=p.id;setSelected();credentialControls();};
    button.ondblclick=guard(()=>api.newWindow(p.id,true));
    open.type='button';open.className='server-window';
    open.title='在新窗口打开 '+p.label;
    open.setAttribute('aria-label',open.title);
    open.append(icon('window'));
    open.onclick=guard(()=>api.newWindow(p.id));
    row.className='server-row';
    row.append(button,open);
    nav.append(row);
  }
  if(!entries.length){
    const note=document.createElement('p');note.className='hint';
    note.textContent=savedProfiles.length?'找不到匹配的服务器。':'还没有服务器。点「添加服务器」来保存第一台。';
    nav.append(note);
  }
  setSelected();
  renderRecent();
}
function renderRecent(){
  const container=q('recentHosts');
  container.replaceChildren();
  q('recentBox').hidden=!verifiedHosts.length;
  for(const item of verifiedHosts){
    const button=document.createElement('button');
    button.type='button';button.className='recent-server';
    const address=(item.host.includes(':')?'['+item.host+']':item.host)+':'+item.port;
    const label=document.createElement('span');label.textContent=address;
    button.title='使用 '+address;
    button.append(icon('server'),label);
    button.onclick=()=>{
      edit({host:item.host,port:item.port});
      field('username').focus();
      message('已填入主机和端口，请填写用户名和认证方式。');
    };
    container.append(button);
  }
}
async function profiles(){
  [savedProfiles,verifiedHosts]=await Promise.all([api.profiles(),api.recentHosts()]);
  if(!savedProfiles.length)q('serverSearch').value='';
  renderProfiles();
}
q('serverSearch').oninput=renderProfiles;
q('newWindow').onclick=guard(()=>api.newWindow());
api.onProfilesChanged((entries,recent)=>{
  savedProfiles=entries;verifiedHosts=recent;
  if(selectedId && !entries.some(p=>p.id===selectedId)){
    selectedId=undefined;
    q('remove').disabled=true;
    q('configTitle').textContent='添加服务器';
  }
  if(!entries.length)q('serverSearch').value='';
  renderProfiles();credentialControls();
});
q('new').onclick=()=>edit();
q('editProfile').onclick=()=>{
  const p=savedProfiles.find(p=>p.id===selectedId);
  if(p)edit(p);
};
q('cancelConfig').onclick=()=>editor.close();
editor.onclose=()=>{if(!editor.open){q('secret').value='';keyToken=undefined;q('keyname').textContent='未选择';}};
field('auth').onchange=auth;
q('key').onclick=editorAction(async()=>{
  const selected=await api.key();
  if(selected){keyToken=selected.token;q('keyname').textContent=selected.name;}
});
form.onsubmit=editorAction(async e=>{
  e.preventDefault();
  if(q('save').disabled)return;
  q('save').disabled=true;
  try{
    const p=await api.save(readForm(),{remember:q('rememberCredential').checked,secret:q('secret').value,keyToken});
    selectedId=p.id;q('serverSearch').value='';
    await profiles();credentialControls();
    editor.close();
    q('profiles').querySelector('[aria-current=true]')?.focus();
    message(p.remembered?'配置已保存，双击即可连接。':'配置已保存；双击后填写认证信息。');
  }finally{q('save').disabled=false;}
});
q('remove').onclick=editorAction(async()=>{
  if(!selectedId || !window.confirm('删除本机保存的连接配置？不会修改服务器。'))return;
  await api.remove(selectedId);select();await profiles();editor.close();message('连接配置已删除。');
});
async function startConnection(p,action,manualState){
  if(connecting||session)return;
  endpoint=p.username+'@'+p.host+':'+p.port;
  connecting=true;controls();term.reset();fit.fit();
  message('正在连接 '+p.host+'…');
  try{session=await action({cols:term.cols,rows:term.rows});}
  finally{connecting=false;controls();}
  if(session.savedProfile && manualState && JSON.stringify(manualState)===JSON.stringify(readForm())){
    selectedId=session.savedProfile.id;
    q('remove').disabled=false;
    q('configTitle').textContent='编辑服务器';
    setSelected();
    credentialControls();
  }
  if(session.profileSaveFailed)message('已连接，但未能保存配置。可重试「保存配置」。',true);
  else if(session.credentialSaveFailed)message('已连接，但钥匙串未能保存凭据，下次仍需手动连接。',true);
  else message('已连接 '+p.host+(session.savedProfile?.remembered?' · 已记住认证信息':session.savedProfile?' · 已在服务器列表中':''));
  document.title=p.label+' · CloudDock SSH';
  if(session.shell)term.focus();
  if(session.sftp)await refresh('.');
}
q('connect').onclick=editorAction(async()=>{
  if(connecting||session||!form.reportValidity())return;
  const p=readForm(), secret=q('secret').value;
  if(p.auth==='key'&&!keyToken) throw Error('请先选择本机私钥。');
  if(p.auth==='password'&&!secret)throw Error('请输入密码。');
  const token=keyToken, rememberCredential=q('rememberCredential').checked;
  await startConnection(p,size=>api.connect(p,secret,token,{...size,rememberCredential}),p);
  editor.close();
  if(session?.shell)term.focus();
});
q('disconnect').onclick=guard(()=>api.disconnect());

function bytes(n){
  if(!Number.isFinite(n))return '—';
  if(n<1024)return n+' B';
  if(n<1048576)return (n/1024).toFixed(1)+' KB';
  if(n<1073741824)return (n/1048576).toFixed(1)+' MB';
  return (n/1073741824).toFixed(1)+' GB';
}
const join=(p,n)=>p.replace(/\/$/,'')+'/'+n;
async function refresh(dir=current||'.'){
  if(!session?.sftp)return;
  const id=session.id, cursor=++request;
  const data=await api.list(id,dir);
  if(id!==session?.id || cursor!==request)return;
  current=data.current;q('path').value=current;
  q('fileRows').replaceChildren();
  for(const file of data.files){
    const row=q('fileRows').insertRow(), name=row.insertCell();
    const glyph=file.kind==='dir'?'folder':file.kind==='file'?'file':'link';
    if(file.kind==='dir'){
      const b=document.createElement('button');b.type='button';b.className='link';
      const label=document.createElement('span');label.textContent=file.name;b.append(icon(glyph),label);b.title=file.name;b.onclick=guard(()=>refresh(join(data.current,file.name)));name.append(b);
    } else {name.append(icon(glyph),document.createTextNode(file.name));name.title=file.name;}
    row.insertCell().textContent=file.kind==='file'?bytes(file.size):'—';
    row.insertCell().textContent=file.mtime ? new Date(file.mtime*1000).toLocaleString() : '—';
    const action=row.insertCell();
    if(file.kind==='file'){
      const b=document.createElement('button');b.type='button';b.className='link';
      b.textContent='下载';b.setAttribute('aria-label','下载 '+file.name);
      b.onclick=guard(async()=>{if(await api.download(id,data.current,file.name))message('已下载 '+file.name);});action.append(b);
    }
  }
  q('empty').hidden=!!data.files.length;
  q('emptyTitle').textContent='当前目录为空';
  q('emptyHint').textContent='拖入文件或点击「上传」，也可以新建目录。';
  q('fileCount').textContent=data.files.length+' 项';q('fileCount').hidden=false;
}
q('parent').onclick=guard(()=>refresh(current?.replace(/\/[^/]+\/?$/,'')||'/'));
q('refresh').onclick=guard(()=>refresh());
q('pathbar').onsubmit=guard(async e=>{e.preventDefault();await refresh(q('path').value.trim());});
const folder=q('folderDialog');
q('mkdir').onclick=()=>{
  if(!current||!session?.sftp||busy)return;
  folder.target={id:session.id,dir:current};
  q('folderName').value='';folder.returnValue='';folder.showModal();
};
folder.onclose=guard(async()=>{
  if(folder.returnValue!=='create'||!folder.target)return;
  const {id,dir}=folder.target;
  const name=q('folderName').value.trim();
  await api.mkdir(id,dir,name);
  if(session?.id===id && current===dir)await refresh(dir);
  message('已创建目录 '+name);
});
async function transfer(files){
  if(!session?.sftp || !current || busy)return;
  const {id}=session, dir=current;
  busy=true;controls();q('progress').hidden=true;
  try{
    const results=await (files?api.dropUpload(id,dir,files):api.pickUpload(id,dir));
    if(!results.length || session?.id!==id)return;
    const failed=results.filter(r=>!r.ok);
    if(current===dir)await refresh(dir);
    message('已上传 '+(results.length-failed.length)+' 个文件'+(failed.length?'；'+failed.map(r=>r.name+'：'+r.error).join('；'):''),!!failed.length);
  }finally{
    if(session?.id===id){busy=false;controls();}
  }
}
q('upload').onclick=guard(()=>transfer());
const isFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
window.addEventListener('dragover',e=>{if(isFiles(e))e.preventDefault();});
window.addEventListener('drop',e=>{if(isFiles(e))e.preventDefault();});
for(const event of ['dragenter','dragover'])q('drop').addEventListener(event,e=>{
  if(!isFiles(e))return;e.preventDefault();
  const ok=!!session?.sftp && !!current && !busy;
  e.dataTransfer.dropEffect=ok?'copy':'none';q('drop').classList.toggle('drag',ok);
});
q('drop').addEventListener('dragleave',e=>{if(!q('drop').contains(e.relatedTarget))q('drop').classList.remove('drag');});
q('drop').addEventListener('drop',guard(async e=>{
  if(!isFiles(e))return;e.preventDefault();q('drop').classList.remove('drag');
  if(!session?.sftp||!current){message('先连接支持 SFTP 的服务器。',true);return;}
  await transfer(Array.from(e.dataTransfer.files));
}));
select();controls();
guard(async()=>{
  await profiles();
  const p=await api.initialProfile();
  if(p){
    select(p);
    document.title=p.label+' · CloudDock SSH';
    if(p.autoConnect&&p.remembered){
      try{await startConnection(p,size=>api.connectSaved(p.id,size));}
      catch(e){edit(p,{login:true});editorMessage(error(e),true);message(error(e),true);}
    }else edit(p,{login:true});
  }
})();

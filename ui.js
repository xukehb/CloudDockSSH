'use strict';
const q=id=>document.getElementById(id);
const form=q('config'), editor=q('configEditor'), field=name=>form.elements.namedItem(name);
const api=window.dock;
document.documentElement.classList.toggle('mac-titlebar',api.macTitlebar);
let selectedId,keyToken,tab;
let savedProfiles=[],verifiedHosts=[],openingProfile=false;
const tabs=[];
const serverPageSize=5;
let serverPage=0;
const connectionDialog=q('connectionDialog');
connectionDialog.addEventListener('cancel',e=>{e.preventDefault();if(!tab.connecting)dismissConnectionError();});
const icon=name=>{
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
  svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#i-'+name);svg.append(use);return svg;
};
const message=(m,bad=false,target=tab)=>{
  if(target)target.notice={text:m,bad};
  if(target!==tab)return;
  q('notice').textContent=m;q('notice').title=m;q('notice').classList.toggle('error',bad);
};
const error=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'');
const guard=fn=>async(...args)=>{const target=tab;try{await fn(...args);}catch(e){message(error(e),true,target);}};
const sessionRequest=(fn,...args)=>fn(...args).catch(()=>{});
function describeConnectionError(e){
  const detail=error(e);
  if(/Connection lost before handshake|handshake|握手/i.test(detail))return {message:'SSH 握手未完成，连接已中断',hint:'请检查网络、主机地址及 SSH 端口，并确认服务器的 SSH 服务可用。',detail};
  if(/timed out|timeout|超时/i.test(detail))return {message:'连接服务器超时',hint:'请检查网络、服务器是否在线，以及防火墙是否允许当前 SSH 端口。',detail};
  if(/All configured authentication methods failed|authentication|passphrase|口令|认证|密码|私钥/i.test(detail))return {message:'身份认证未完成',hint:'请核对用户名、密码或私钥及其口令。已连接的其他标签不会受影响。',detail};
  if(/ECONNREFUSED/i.test(detail))return {message:'服务器拒绝了连接',hint:'请确认主机和端口正确，且服务器已启动 SSH 服务。',detail};
  if(/ENOTFOUND|EAI_AGAIN/i.test(detail))return {message:'无法解析服务器地址',hint:'请检查域名拼写和当前网络的 DNS 配置。',detail};
  return {message:'未能连接到服务器',hint:'请核对连接配置；技术详情中保留了原始错误。其他标签的连接不会断开。',detail};
}
function dismissConnectionError(){
  tab.connectionError=null;controls();
}
q('connectionDismiss').onclick=dismissConnectionError;
q('connectionEdit').onclick=()=>{
  const p=tab.connectionProfile;dismissConnectionError();
  if(p)edit(p,{login:true});
};
q('connectionRetry').onclick=guard(async()=>{
  const p=savedProfiles.find(p=>p.id===tab.profileId&&p.remembered);
  if(!p)return;
  dismissConnectionError();await startConnection(p,size=>api.connectSaved(p.id,size));
});
api.onConnectionPhase(({tabId,message:phase})=>{
  const target=tabs.find(t=>t.id===tabId&&t.connecting);if(!target)return;
  target.connectionPhase=phase;if(target===tab)q('connectionHint').textContent=phase;
});

function createTab(p={}){
  const target={id:crypto.randomUUID(),label:p.label||p.host||'新连接',profileId:p.id,
    session:null,current:null,connecting:false,busy:false,request:0,endpoint:'',data:null,progress:null,
    notice:{text:'选择服务器后连接。',bad:false}};
  target.node=document.createElement('div');target.node.className='terminal-instance';target.node.hidden=true;
  q('terminal').append(target.node);
  target.term=new Terminal({cursorBlink:true,fontSize:13,scrollback:3000,
    fontFamily:'SF Mono, Menlo, Monaco, monospace',
    theme:{background:'#101725',foreground:'#e3ecf8',cursor:'#63e39a',selectionBackground:'#35506e'}});
  target.fit=new FitAddon.FitAddon();target.term.loadAddon(target.fit);target.term.open(target.node);
  target.term.writeln('CloudDock SSH · 选择服务器后连接');
  target.term.onData(d=>{if(target.session?.shell)sessionRequest(api.input,target.session.id,d);});
  target.term.onResize(({rows,cols})=>{if(target.session?.shell)sessionRequest(api.resize,target.session.id,rows,cols);});
  tabs.push(target);return target;
}
function renderTabs(){
  const bar=q('sessionTabs');bar.replaceChildren();
  for(const target of tabs){
    const item=document.createElement('div'),button=document.createElement('button'),close=document.createElement('button');
    item.className='session-tab'+(target===tab?' active':'');
    button.type='button';button.role='tab';button.id='tab-'+target.id;
    button.setAttribute('aria-selected',String(target===tab));button.setAttribute('aria-controls','sessionPanels');
    button.tabIndex=target===tab?0:-1;button.className='tab-select';
    const dot=document.createElement('span');dot.className='tab-dot'+(target.connecting?' wait':target.session?' live':'');
    button.append(dot,document.createTextNode(target.label));button.title=target.endpoint||target.label;
    button.onclick=()=>activateTab(target);
    button.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
      const index=tabs.indexOf(target),next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      activateTab(tabs[next]);q('tab-'+tabs[next].id).focus();
    };
    close.type='button';close.className='tab-close';close.textContent='×';close.title='关闭 '+target.label;
    close.setAttribute('aria-label',close.title);close.disabled=target.connecting;
    close.onclick=guard(()=>closeTab(target));item.append(button,close);bar.append(item);
  }
}
function activateTab(target){
  q('reconnectSSH').hidden=!!target.session||!target.disconnectedProfile;
  if(!tabs.includes(target))return;
  tab=target;for(const item of tabs)item.node.hidden=item!==target;
  renderTabs();q('sessionPanels').setAttribute('aria-labelledby','tab-'+target.id);controls();renderFiles(target);
  message(target.notice.text,target.notice.bad);target.fit.fit();
  if(target.session?.shell)target.term.focus();
}
async function closeTab(target){
  if(target.connecting)return;
  if(target.busy&&!window.confirm('此标签仍在传输文件，关闭会中断传输，是否继续？'))return;
  if(target.session)await api.disconnect(target.session.id);
  const index=tabs.indexOf(target);if(index<0)return;
  tabs.splice(index,1);target.term.dispose();target.node.remove();
  if(target===tab)activateTab(tabs[Math.min(index,tabs.length-1)]||createTab());else renderTabs();
}
new ResizeObserver(()=>tab?.fit.fit()).observe(q('terminal'));
api.onData(({id,chunk,tabId})=>{
  const target=tabs.find(t=>t.session?.id===id||(t.id===tabId&&t.connecting));
  if(!target)return;
  target.term.write(new Uint8Array(chunk),()=>sessionRequest(api.ack,id,chunk.byteLength));
});
api.onExit(({id})=>{
  const target=tabs.find(t=>t.session?.id===id);if(!target)return;
  target.session.shell=false;target.term.writeln('\r\n[终端已退出]');
  if(target===tab)controls();
});
api.onStatus(({id,message:m})=>{
  const target=tabs.find(t=>t.session?.id===id);if(!target)return;
  if(target.connecting)target.connectionError={message:'连接建立后已中断',hint:'服务器在连接完成前关闭了会话，请稍后重试或检查服务器的 SSH 服务。',detail:m};
  target.disconnectedProfile=target.connectionProfile||savedProfiles.find(p=>p.id===target.profileId);
  target.session=null;target.current=null;target.data=null;target.request++;target.busy=false;target.progress=null;
  target.term.writeln('\r\n['+m+']');message(m,false,target);renderTabs();
  if(target===tab){controls();renderFiles(target);if(target.disconnectedProfile){q('reconnectSSH').hidden=false;q('reconnectSSH').title=m+'；仅恢复连接，不重放命令';}}
});
api.onProgress(({id,name,bytes,total})=>{
  const target=tabs.find(t=>t.session?.id===id);if(!target)return;
  const percent=total?Math.min(100,Math.floor(bytes/total*100)):100;target.progress=percent;
  message('上传 '+name+' · '+percent+'%',false,target);
  if(target===tab){q('progress').hidden=false;q('progress').value=percent;}
});
function controls(){
  const failure=tab.connectionError;
  q('connectionEndpoint').textContent=tab.endpoint;
  q('connectionTitle').textContent=failure?failure.message:'正在连接服务器…';
  q('connectionHint').textContent=failure?failure.hint:tab.connectionPhase||'正在建立安全连接，请稍候';
  connectionDialog.classList.toggle('connection-failed',!!failure);
  q('connectionActions').hidden=tab.connecting||!failure;q('connectionDiagnostics').hidden=!failure;
  q('connectionDetail').textContent=failure?.detail||'';
  q('connectionRetry').hidden=!savedProfiles.some(p=>p.id===tab.profileId&&p.remembered);
  if((tab.connecting||failure)&&!connectionDialog.open)connectionDialog.showModal();
  else if(!tab.connecting&&!failure&&connectionDialog.open)connectionDialog.close();
  q('terminal').setAttribute('aria-busy',String(tab.connecting));
  q('dot').className=tab.connecting?'wait':tab.session?'live':'';
  q('status').textContent=tab.connecting?'正在连接…':tab.session?'已连接':'未连接';
  q('endpoint').hidden=!tab.session&&!tab.connecting;q('endpoint').textContent=tab.endpoint;
  q('progress').hidden=!tab.busy||tab.progress===null;if(tab.progress!==null)q('progress').value=tab.progress;
  q('connect').disabled=tab.connecting;
  q('disconnect').disabled=!tab.session;
  q('terminalState').textContent=tab.connecting?'SSH · 正在连接':tab.session?.shell?'SSH · 已连接':tab.session?'终端不可用':'SSH · 未连接';
  q('fileState').textContent=tab.session?.sftp?'SFTP · 已连接':tab.session?'SFTP 不可用':'SFTP · 未连接';
  for(const name of ['parent','path','refresh','mkdir','upload'])q(name).disabled=!tab.session?.sftp||tab.busy;
  if(!tab.session?.sftp){
    q('empty').hidden=false;q('fileCount').hidden=true;
    q('emptyTitle').textContent=tab.session?'远程文件不可用':'还未连接服务器';
    q('emptyHint').textContent=tab.session?'服务器未提供 SFTP，仍可使用 SSH 终端。':'连接后可浏览、下载或上传远程文件。';
  }
  q('dropTip').hidden=!tab.session?.sftp;
  document.title=tab.endpoint?tab.label+' · CloudDock SSH':'CloudDock SSH';
  credentialControls();
}
function auth(){
  window.dockDropdowns?.refresh();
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
  q('rememberRow').hidden=false;
  q('savedAuthActions').hidden=!matches;
  q('forgetCredential').disabled=tab.connecting;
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
  q('rememberCredential').checked=true;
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
function renderProfiles({revealSelected=false}={}){
  const query=q('serverSearch').value.trim().toLocaleLowerCase();
  const entries=savedProfiles.filter(p=>[p.label,p.username,p.host].join(' ').toLocaleLowerCase().includes(query));
  const pageCount=Math.max(1,Math.ceil(entries.length/serverPageSize));
  if(revealSelected){const index=entries.findIndex(p=>p.id===selectedId);if(index>=0)serverPage=Math.floor(index/serverPageSize);}
  serverPage=Math.max(0,Math.min(serverPage,pageCount-1));
  q('serverPagination').hidden=!savedProfiles.length;
  q('serverPrev').disabled=serverPage===0;
  q('serverNext').disabled=serverPage>=pageCount-1;
  q('serverPageInfo').textContent=(entries.length?serverPage+1:0)+' / '+(entries.length?pageCount:0)+' 页 · '+entries.length+' 台';
  const nav=q('profiles');
  nav.scrollTop=0;
  q('searchBox').hidden=!savedProfiles.length;
  nav.replaceChildren();
  for(const p of entries.slice(serverPage*serverPageSize,(serverPage+1)*serverPageSize)){
    const row=document.createElement('div'), open=document.createElement('button');
    const button=document.createElement('button'), title=document.createElement('strong');
    const text=document.createElement('span'), addr=document.createElement('small');
    title.textContent=p.label;addr.textContent=p.username+'@'+p.host+':'+p.port;
    text.className='server-text';text.append(title,addr);
    button.type='button';button.className='server';button.dataset.id=p.id;
    button.title=p.label+' · '+addr.textContent+(p.remembered?' · 双击在当前窗口连接':' · 双击填写认证信息');
    if(p.remembered){
      const badge=document.createElement('span');
      badge.className='remembered-dot';badge.title='已记住认证信息';
      badge.setAttribute('aria-label','已记住认证信息');
      button.append(badge);
    }
    button.append(icon('server'),text);
    button.onclick=()=>{selectedId=p.id;setSelected();credentialControls();};
    button.ondblclick=guard(()=>openProfile(p));
    open.type='button';open.className='server-tab';
    open.title='新建标签页并连接 '+p.label;
    open.setAttribute('aria-label',open.title);
    open.textContent='新标签';
    open.onclick=guard(()=>openProfile(p,{newTab:true}));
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
async function profiles({revealSelected=false}={}){
  [savedProfiles,verifiedHosts]=await Promise.all([api.profiles(),api.recentHosts()]);
  if(!savedProfiles.length)q('serverSearch').value='';
  renderProfiles({revealSelected});
}
q('serverSearch').oninput=()=>{serverPage=0;renderProfiles();};
q('serverPrev').onclick=()=>{serverPage--;renderProfiles();};
q('serverNext').onclick=()=>{serverPage++;renderProfiles();};
q('newWindow').onclick=guard(()=>api.newWindow());
q('newTab').onclick=()=>{const target=createTab();target.newConnection=true;activateTab(target);message('双击左侧服务器，在此标签连接。');};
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
    await profiles({revealSelected:true});credentialControls();
    editor.close();
    q('profiles').querySelector('[aria-current=true]')?.focus();
    message(p.remembered?'配置已保存，双击即可连接。':'配置已保存；双击后填写认证信息。');
  }finally{q('save').disabled=false;}
});
q('remove').onclick=editorAction(async()=>{
  if(!selectedId || !window.confirm('删除本机保存的连接配置？不会修改服务器。'))return;
  await api.remove(selectedId);select();await profiles();editor.close();message('连接配置已删除。');
});
async function openProfile(p,{newTab=false}={}){
  if(tab.connecting||openingProfile)return;
  const existing=!newTab&&!tab.newConnection&&tabs.find(t=>t.profileId===p.id&&t.session);
  if(existing){activateTab(existing);return;}
  openingProfile=true;
  try{
    if(newTab)activateTab(createTab(p));
    select(p);
    if(!p.remembered){edit(p,{login:true});return;}
    await startConnection(p,size=>api.connectSaved(p.id,size));
  }finally{openingProfile=false;}
}
async function startConnection(p,action,manualState){
  if(tab.connecting)return;
  if(tab.session)activateTab(createTab(p));
  const target=tab;
  target.label=p.label||p.host;target.profileId=p.id;target.newConnection=false;
  target.endpoint=p.username+'@'+p.host+':'+p.port;
  if(editor.open)editor.close();
  target.connectionError=null;target.connectionPhase='正在准备安全连接…';target.connectionProfile={...p};
  q('connectionDiagnostics').open=false;
  target.connecting=true;renderTabs();controls();target.term.reset();target.fit.fit();
  message('正在连接 '+p.host+'…');
  const shownAt=performance.now();
  // Allow the central indicator to paint before starting IPC; hidden windows cannot stall it.
  await new Promise(resolve=>{
    const timer=setTimeout(resolve,100);
    requestAnimationFrame(()=>setTimeout(()=>{clearTimeout(timer);resolve();},0));
  });
  try{target.session=await action({cols:target.term.cols,rows:target.term.rows,tabId:target.id});}
  catch(e){
    target.connectionError=describeConnectionError(e);
    message(target.connectionError.message,true,target);
  }finally{
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,350-(performance.now()-shownAt))));
    target.connecting=false;renderTabs();if(tab===target)controls();
  }
  if(!target.session&&!target.connectionError){target.connectionError={message:'连接已中断',hint:'请重试或检查服务器的 SSH 服务。',detail:'Connection closed before session became available'};if(tab===target)controls();}
  if(target.connectionError){message(target.connectionError.message,true,target);return null;}
  if(target.session.savedProfile && manualState && JSON.stringify(manualState)===JSON.stringify(readForm())){
    selectedId=target.session.savedProfile.id;
    q('remove').disabled=false;
    q('configTitle').textContent='编辑服务器';
    setSelected();
    credentialControls();
  }
  if(target.session.profileSaveFailed)message('已连接，但未能保存配置。可重试「保存配置」。',true);
  else if(target.session.credentialSaveFailed)message('已连接，但系统安全存储未能保存凭据，下次仍需手动连接。',true);
  else message('已连接 '+p.host+(target.session.savedProfile?.remembered?' · 已记住认证信息':target.session.savedProfile?' · 已在服务器列表中':''));
  if(tab===target)controls();
  if(target.session.shell)target.term.focus();
  if(target.session.sftp)await refresh('.',target);
}
q('connect').onclick=editorAction(async()=>{
  if(tab.connecting||!form.reportValidity())return;
  const p=readForm(), secret=q('secret').value;
  if(p.auth==='key'&&!keyToken) throw Error('请先选择本机私钥。');
  if(p.auth==='password'&&!secret)throw Error('请输入密码。');
  const token=keyToken, rememberCredential=q('rememberCredential').checked;
  await startConnection(p,size=>api.connect(p,secret,token,{...size,rememberCredential}),p);
});
q('disconnect').onclick=guard(()=>tab.session&&api.disconnect(tab.session.id));

function bytes(n){
  if(!Number.isFinite(n))return '—';
  if(n<1024)return n+' B';
  if(n<1048576)return (n/1024).toFixed(1)+' KB';
  if(n<1073741824)return (n/1048576).toFixed(1)+' MB';
  return (n/1073741824).toFixed(1)+' GB';
}
const join=(p,n)=>p.replace(/\/$/,'')+'/'+n;
async function refresh(dir=tab.current||'.',target=tab){
  if(!target.session?.sftp)return;
  const id=target.session.id,cursor=++target.request;
  const data=await api.list(id,dir);
  if(id!==target.session?.id||cursor!==target.request||!tabs.includes(target))return;
  target.current=data.current;target.data=data;
  if(target===tab)renderFiles(target);
}
function renderFiles(target=tab){
  q('path').value=target.current||'';
  const data=target.data,id=target.session?.id;
  if(!data||!target.session?.sftp){
    q('fileRows').replaceChildren();q('fileCount').hidden=true;q('empty').hidden=false;
    q('emptyTitle').textContent=target.session?'远程文件不可用':'还未连接服务器';
    q('emptyHint').textContent=target.session?'服务器未提供 SFTP，仍可使用 SSH 终端。':'连接后可浏览、下载或上传远程文件。';
    return;
  }
  q('fileRows').replaceChildren();
  for(const file of data.files){
    const row=q('fileRows').insertRow(), name=row.insertCell();
    const glyph=file.kind==='dir'?'folder':file.kind==='file'?'file':'link';
    const label=document.createElement('button');label.type='button';label.className='link file-name';
    const text=document.createElement('span');text.textContent=file.name;
    label.append(icon(glyph),text);label.title=file.name+' · 双击重命名';name.append(label);
    let clickTimer;
    label.onclick=()=>{
      clearTimeout(clickTimer);
      if(file.kind==='dir'||file.kind==='link')clickTimer=setTimeout(()=>{
        if(target===tab&&target.current===data.current&&!target.busy)guard(()=>refresh(join(data.current,file.name),target))();
      },280);
    };
    label.ondblclick=e=>{e.preventDefault();clearTimeout(clickTimer);editRemote('rename',target,data.current,file);};
    row.insertCell().textContent=file.kind==='file'?bytes(file.size):'—';
    row.insertCell().textContent=file.mtime ? new Date(file.mtime*1000).toLocaleString() : '—';
    const action=row.insertCell();action.className='file-actions';
    const add=(title,fn)=>{
      const button=document.createElement('button');button.type='button';button.className='link';
      button.textContent=title;button.setAttribute('aria-label',title+' '+file.name);
      button.onclick=guard(fn);action.append(button);return button;
    };
    if(file.kind==='file'||file.kind==='dir'){
      add('下载',()=>fileTask(target,async()=>{if(await api.download(id,data.current,file.name))message('已下载 '+file.name,false,target);}));
      const out=add('拖出',()=>message('按住「拖出」拖到 系统文件管理器；首次需等待下载准备完成。',false,target));
      out.draggable=true;out.title='拖到 系统文件管理器 下载（首次需等待准备）';
      let tokenPromise;
      const prepare=()=>{
        if(!tokenPromise)tokenPromise=api.prepareDrag(id,data.current,file.name).catch(e=>{tokenPromise=null;throw e;});
        return tokenPromise;
      };
      // Do not download just by hovering. Pointer-down starts preparation only on explicit intent.
      out.onpointerdown=e=>{if(e.button===0&&!target.busy)prepare().catch(e=>message(error(e),true,target));};
      out.ondragstart=guard(async e=>{
        e.preventDefault();e.stopPropagation();
        if(target.busy)return;
        message('正在准备拖出 '+file.name+'，请保持按住鼠标…',false,target);
        const token=await prepare();
        if(target.session?.id!==id)return;
        await api.startDrag(id,token);
        message('拖出已准备好；可放到 系统文件管理器。若已松开鼠标，请再次拖动。',false,target);
      });
    }
    add('改名',()=>editRemote('rename',target,data.current,file));
    add('移动',()=>editRemote('move',target,data.current,file));
    add('删除',()=>fileTask(target,async()=>{
      if(await api.removeRemote(id,data.current,file.name)){
        await refresh(target.current,target);message('已删除 '+file.name,false,target);
      }
    }));
    row.draggable=true;
    row.ondragstart=e=>{
      clearTimeout(clickTimer);
      if(target.busy){e.preventDefault();return;}
      e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData(remoteMime,JSON.stringify({id,dir:data.current,name:file.name}));
      message('拖到远程文件夹或「上一级」移动；拖到 系统文件管理器 请使用「拖出」。',false,target);
    };
    if(file.kind==='dir')bindRemoteDrop(row,()=>join(data.current,file.name),target);
  }
  q('empty').hidden=!!data.files.length;
  q('emptyTitle').textContent='当前目录为空';
  q('emptyHint').textContent='拖入文件或点击「上传」，也可以新建目录。';
  q('fileCount').textContent=data.files.length+' 项';q('fileCount').hidden=false;
}
q('parent').onclick=guard(()=>refresh(tab.current?.replace(/\/[^/]+\/?$/,'')||'/'));
q('refresh').onclick=guard(()=>refresh());
q('pathbar').onsubmit=guard(async e=>{e.preventDefault();await refresh(q('path').value.trim());});
const folder=q('folderDialog');
q('mkdir').onclick=()=>{
  if(!tab.current||!tab.session?.sftp||tab.busy)return;
  folder.target={id:tab.session.id,dir:tab.current,tabId:tab.id};
  q('folderName').value='';folder.returnValue='';folder.showModal();
};
folder.onclose=guard(async()=>{
  if(folder.returnValue!=='create'||!folder.target)return;
  const {id,dir}=folder.target;
  const name=q('folderName').value.trim();
  await api.mkdir(id,dir,name);
  const target=tabs.find(t=>t.id===folder.target.tabId&&t.session?.id===id);
  if(target?.current===dir)await refresh(dir,target);
  if(target)message('已创建目录 '+name,false,target);
});
const remoteMime='application/x-clouddock-remote';
async function fileTask(target,fn){
  if(!target.session?.sftp||target.busy)return;
  const id=target.session.id;
  target.busy=true;if(target===tab)controls();
  try {return await fn();}
  finally {if(target.session?.id===id){target.busy=false;if(target===tab)controls();}}
}
const remoteDialog=q('remoteDialog');
function editRemote(mode,target,dir,file){
  if(target.busy||!target.session?.sftp)return;
  remoteDialog.target={mode,target,id:target.session.id,dir,name:file.name};
  q('remoteTitle').textContent=mode==='rename'?'重命名「'+file.name+'」':'移动「'+file.name+'」';
  q('remoteLabel').textContent=mode==='rename'?'新名称':'目标目录（绝对路径）';
  q('remoteValue').value=mode==='rename'?file.name:dir;
  q('remoteError').textContent='';remoteDialog.showModal();q('remoteValue').select();
}
q('remoteForm').onsubmit=guard(async e=>{
  e.preventDefault();
  if(e.submitter?.value==='cancel'){remoteDialog.close();return;}
  const op=remoteDialog.target;
  if(op.target.session?.id!==op.id){remoteDialog.close();return;}
  const button=q('remoteSave');button.disabled=true;
  try{
    await fileTask(op.target,async()=>{
      const value=q('remoteValue').value;
      if(op.mode==='rename')await api.rename(op.id,op.dir,op.name,value);
      else await api.move(op.id,op.dir,op.name,value);
      remoteDialog.close();await refresh(op.target.current,op.target);
      message(op.mode==='rename'?'已重命名 '+op.name:'已移动 '+op.name,false,op.target);
    });
  }catch(e){q('remoteError').textContent=error(e);}
  finally {button.disabled=false;}
});
function bindRemoteDrop(element,destination,fixedTarget){
  element.addEventListener('dragover',e=>{
    const target=fixedTarget||tab;
    if(!Array.from(e.dataTransfer?.types||[]).some(t=>t===remoteMime||t==='Files'))return;
    e.preventDefault();e.stopPropagation();
    e.dataTransfer.dropEffect=target.busy?'none':isFiles(e)?'copy':'move';
    element.classList.toggle('drop-target',!target.busy);
  });
  element.addEventListener('dragleave',()=>element.classList.remove('drop-target'));
  element.addEventListener('drop',guard(async e=>{
    const target=fixedTarget||tab;
    e.preventDefault();e.stopPropagation();element.classList.remove('drop-target');q('drop').classList.remove('drag');
    if(target.busy||!target.session?.sftp)return;
    const dest=destination();
    if(isFiles(e)){await transfer(Array.from(e.dataTransfer.files),dest,target);return;}
    const raw=e.dataTransfer.getData(remoteMime);if(!raw)return;
    const item=JSON.parse(raw);
    if(item.id!==target.session.id)throw Error('只能在同一远程会话内移动。跨服务器请先下载再上传。');
    await fileTask(target,async()=>{
      await api.move(item.id,item.dir,item.name,dest);
      await refresh(target.current,target);message('已移动 '+item.name,false,target);
    });
  }));
}
bindRemoteDrop(q('parent'),()=>tab.current?.replace(/\/[^/]+\/?$/,'')||'/');
async function transfer(files,destination,target=tab){
  if(!target.session?.sftp || !target.current || target.busy)return;
  const {id}=target.session, dir=destination||target.current;
  target.busy=true;controls();q('progress').hidden=true;
  try{
    const results=await (files?api.dropUpload(id,dir,files):api.pickUpload(id,dir));
    if(!results.length || target.session?.id!==id)return;
    const failed=results.filter(r=>!r.ok);
    await refresh(target.current,target);
    message('已上传 '+(results.length-failed.length)+' 个文件'+(failed.length?'；'+failed.map(r=>r.name+'：'+r.error).join('；'):''),!!failed.length,target);
  }finally{
    if(target.session?.id===id){target.busy=false;target.progress=null;if(target===tab)controls();}
  }
}
q('upload').onclick=guard(()=>transfer());
const isFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
window.addEventListener('dragover',e=>{if(isFiles(e))e.preventDefault();});
window.addEventListener('drop',e=>{if(isFiles(e))e.preventDefault();});
for(const event of ['dragenter','dragover'])q('drop').addEventListener(event,e=>{
  if(!isFiles(e))return;e.preventDefault();
  const ok=!!tab.session?.sftp && !!tab.current && !tab.busy;
  e.dataTransfer.dropEffect=ok?'copy':'none';q('drop').classList.toggle('drag',ok);
});
q('drop').addEventListener('dragleave',e=>{if(!q('drop').contains(e.relatedTarget))q('drop').classList.remove('drag');});
q('drop').addEventListener('drop',guard(async e=>{
  if(!isFiles(e))return;e.preventDefault();q('drop').classList.remove('drag');
  if(!tab.session?.sftp||!tab.current){message('先连接支持 SFTP 的服务器。',true);return;}
  await transfer(Array.from(e.dataTransfer.files));
}));
activateTab(createTab());select();controls();
guard(async()=>{
  await profiles();
  const p=await api.initialProfile();
  if(p){
    select(p);
    document.title=p.label+' · CloudDock SSH';
    if(p.autoConnect&&p.remembered){
      await startConnection(p,size=>api.connectSaved(p.id,size));
    }else edit(p,{login:true});
  }
})();

q('reconnectSSH').onclick=guard(async()=>{
  const p=savedProfiles.find(p=>p.id===tab.profileId)||tab.disconnectedProfile;
  if(!p)throw Error('原服务器配置已删除，请重新选择。');
  if(tab.session||tab.connecting)return;
  const target=tab;
  if(p.remembered)await startConnection(p,size=>api.connectSaved(p.id,size));else edit(p,{login:true});
  if(target.session)q('reconnectSSH').hidden=true;
});

'use strict';
(()=>{
  const el=id=>document.getElementById(id),api=window.dock;
  let settings,drafts={},current='deepseek',busy=false,settingsBusy=false,connectingServer=false,lockedTarget='';
  let targetSignature='',sendAccepted=false,runStarted=0,runPhase='',stopping=false,runError='',eventError='';
  const dialog=el('aiSettingsDialog');
  const err=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'');
  function status(text,bad=false){el('aiSettingsStatus').textContent=text;el('aiSettingsStatus').style.color=bad?'var(--error)':'var(--green)';}
  function read(){return {provider:current,url:el('aiURL').value,protocol:el('aiProtocol').value,key:el('aiKey').value,model:el('aiModel').value,rules:el('aiRules').value};}
  function render(){
    const c=drafts[current]||settings.entries[current];
    el('aiProvider').value=current;el('aiURL').value=c.url;el('aiProtocol').value=c.protocol;
    el('aiModel').value=c.model;el('aiRules').value=c.rules;el('aiKey').value=c.key||'';el('aiKeyState').textContent=settings.entries[current].hasKey?'已安全保存 Key · 留空可保留':'未保存 Key · 填写后点击保存';el('aiDeleteKey').disabled=!settings.entries[current].hasKey;
    el('aiKey').placeholder=settings.entries[current].hasKey?'已保存 · 留空保留（修改 URL/协议须重新填写）':'输入 API Key';
    el('aiModelOptions').replaceChildren();window.dockDropdowns?.refresh();status('');
  }
  function syncAutoApprove(value){
    const on=value!==false;
    const box=el('aiAutoApprove');
    if(box)box.checked=on;
    el('aiModeHint').textContent=on?'自动执行 · 勿发密码/私钥':'逐条弹窗确认 · 勿发密码/私钥';
    document.querySelector('.ai-mode-bar')?.classList.toggle('manual',!on);
  }
  function activeLabel(){const c=settings?.entries[settings.provider];el('aiActiveModel').textContent=c?.hasKey&&c.model?'模型已配置：'+settings.provider+' · '+c.model:'模型未配置 · 请在设置中保存模型和 Key';syncAutoApprove(settings?.autoApprove);}
  el('aiAutoApprove').onchange=async()=>{
    const on=el('aiAutoApprove').checked;syncAutoApprove(on);
    try{if(api.aiSetAutoApprove)settings=await api.aiSetAutoApprove(on);}catch(e){append('system',err(e));}
  };
  async function openSettings(){
    if(dialog.open)return;
    try{settings=await api.aiSettings();drafts={};current=settings.provider;render();activeLabel();dialog.showModal();el(settings.entries[current]?.hasKey?'aiModel':'aiKey')?.focus();}
    catch(e){append('system',err(e));}
  }
  el('openSettings').onclick=openSettings;el('aiConfigure').onclick=openSettings;
  const closeSettings=()=>{if(!settingsBusy){dialog.close();el('aiKey').value='';drafts={};}};
  el('closeAISettings').onclick=closeSettings;
  if(el('cancelAISettings'))el('cancelAISettings').onclick=closeSettings;
  dialog.addEventListener('cancel',e=>{if(settingsBusy)e.preventDefault();else{el('aiKey').value='';drafts={};}});
  el('aiProvider').onchange=()=>{drafts[current]=read();current=el('aiProvider').value;render();};
  function lock(value){settingsBusy=value;for(const x of el('aiSettingsForm').querySelectorAll('input,select,textarea,button'))x.disabled=value;}
  async function task(fn){if(settingsBusy)return;lock(true);status('正在请求模型服务…');try{await fn();}catch(e){status(err(e),true);}finally{lock(false);el('aiDeleteKey').disabled=!settings?.entries[current]?.hasKey;}}
  el('fetchAIModels').onclick=()=>task(async()=>{
    const list=await api.aiModels(read());el('aiModelOptions').replaceChildren();
    for(const id of list){const option=document.createElement('option');option.value=id;el('aiModelOptions').append(option);}
    if(!el('aiModel').value&&list.length)el('aiModel').value=list[0];
    status(list.length?`获取到 ${list.length} 个模型，点击模型输入框选择。`:'没有可用模型，请检查权限或手动输入。');
  });
  el('testAIModel').onclick=()=>task(async()=>{const r=await api.aiTest(read());status(`模型测试成功 · ${r.ms} ms（实际对话请求）`);});
  el('aiSettingsForm').onsubmit=e=>{e.preventDefault();task(async()=>{settings=await api.aiSave(read());drafts={};render();activeLabel();dialog.close();el('aiKey').value='';});};
  el('aiDeleteKey').onclick=()=>{
    if(!settings.entries[current].hasKey)return;
    task(async()=>{settings=await api.aiDeleteKey(current);drafts={};render();activeLabel();status(settings.entries[current].hasKey?'已保留保存的 Key。':'Key 已删除。请重新填写并保存后使用对话。');});
  };
  const welcomeMarkup=el('aiMessages').querySelector('.ai-welcome')?.cloneNode(true);
  function copyButton(getText,label='复制'){
    const btn=document.createElement('button');btn.type='button';btn.className='ai-copy-btn';btn.textContent=label;
    btn.onclick=async()=>{
      try{await navigator.clipboard.writeText(getText());btn.textContent='已复制';btn.classList.add('copied');setTimeout(()=>{btn.textContent=label;btn.classList.remove('copied');},1400);}
      catch{btn.textContent='复制失败';setTimeout(()=>{btn.textContent=label;},1400);}
    };
    return btn;
  }
  function renderInline(parent,text){
    const token=/`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;let last=0,m;
    while((m=token.exec(text))){
      if(m.index>last)parent.append(document.createTextNode(text.slice(last,m.index)));
      const node=document.createElement(m[1]!==undefined?'code':'strong');
      node.textContent=m[1]!==undefined?m[1]:m[2];
      parent.append(node);last=m.index+m[0].length;
    }
    if(last<text.length)parent.append(document.createTextNode(text.slice(last)));
  }
  function renderMarkdown(text){
    const wrap=document.createElement('div');wrap.className='ai-md';
    const lines=String(text||'').replace(/\r\n/g,'\n').split('\n');
    let i=0;
    while(i<lines.length){
      const line=lines[i];
      const fence=/^```([\w.+-]*)\s*$/.exec(line);
      if(fence){
        const lang=fence[1]||'code';const codeLines=[];i++;
        while(i<lines.length&&!/^```\s*$/.test(lines[i])){codeLines.push(lines[i]);i++;}
        if(i<lines.length)i++;
        const codeText=codeLines.join('\n');
        const block=document.createElement('div');block.className='ai-code-block';
        const bar=document.createElement('div');bar.className='ai-code-head';
        const tag=document.createElement('span');tag.textContent=lang;
        bar.append(tag,copyButton(()=>codeText));
        const pre=document.createElement('pre');const code=document.createElement('code');code.textContent=codeText;pre.append(code);
        block.append(bar,pre);wrap.append(block);continue;
      }
      if(!line.trim()){i++;continue;}
      const heading=/^(#{1,3})\s+(.+)$/.exec(line);
      if(heading){
        const h=document.createElement('div');h.className='ai-md-h ai-md-h'+heading[1].length;
        renderInline(h,heading[2]);wrap.append(h);i++;continue;
      }
      if(/^\s*[-*]\s+/.test(line)){
        const ul=document.createElement('ul');
        while(i<lines.length&&/^\s*[-*]\s+/.test(lines[i])){
          const li=document.createElement('li');renderInline(li,lines[i].replace(/^\s*[-*]\s+/,''));ul.append(li);i++;
        }
        wrap.append(ul);continue;
      }
      if(/^\s*\d+\.\s+/.test(line)){
        const ol=document.createElement('ol');
        while(i<lines.length&&/^\s*\d+\.\s+/.test(lines[i])){
          const li=document.createElement('li');renderInline(li,lines[i].replace(/^\s*\d+\.\s+/,''));ol.append(li);i++;
        }
        wrap.append(ol);continue;
      }
      const paraLines=[];
      while(i<lines.length&&lines[i].trim()&&!/^```/.test(lines[i])&&!/^#{1,3}\s+/.test(lines[i])&&!/^\s*[-*]\s+/.test(lines[i])&&!/^\s*\d+\.\s+/.test(lines[i])){
        paraLines.push(lines[i]);i++;
      }
      const p=document.createElement('p');
      paraLines.forEach((pl,idx)=>{if(idx>0)p.append(document.createElement('br'));renderInline(p,pl);});
      wrap.append(p);
    }
    return wrap;
  }
  function append(role,text,label){
    const log=el('aiMessages'),nearBottom=log.scrollHeight-log.scrollTop-log.clientHeight<70;
    const box=document.createElement('article'),title=document.createElement('h4');
    box.className='ai-message '+role+(role==='action'&&label==='自动执行'?' auto':'');
    const name=document.createElement('span'),meta=document.createElement('span'),time=document.createElement('time');
    meta.className='ai-msg-meta';
    name.textContent=label||({user:'你',assistant:'AGENT',system:'系统提示',action:'操作审批',result:'执行结果'})[role]||role;
    const now=new Date();time.dateTime=now.toISOString();time.textContent=now.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
    if(role==='action'||role==='result'){
      const copyVal=role==='action'?(text.split('\n').find(l=>l.startsWith('$ '))?.slice(2)||text):text;
      meta.append(copyButton(()=>copyVal),time);
    }else meta.append(time);
    title.append(name,meta);box.append(title);
    if(role==='user'){
      const target=document.createElement('div');target.className='ai-message-target';target.textContent='服务器 · '+lockedTarget;target.title=lockedTarget;box.append(target);
    }
    if(role==='assistant'){box.append(renderMarkdown(text));}
    else{const body=document.createElement('pre');body.textContent=text;box.append(body);}
    log.querySelector('.ai-welcome')?.remove();log.append(box);
    if(nearBottom||role==='user')log.scrollTop=log.scrollHeight;
  }
  const live=new Map();
  function liveText(role,text,step){
    const id=role+':'+step;let node=live.get(id);
    if(!node){node=document.createElement('article');node.className='ai-message '+(role==='preview'?'assistant':'result')+' ai-live';const title=document.createElement('h4');title.textContent=role==='preview'?'AGENT · 实时回复（尚未完成）':'SSH · 实时输出';const pre=document.createElement('pre');node.append(title,pre);el('aiMessages').querySelector('.ai-welcome')?.remove();el('aiMessages').append(node);live.set(id,node);}
    const log=el('aiMessages'),follow=log.scrollHeight-log.scrollTop-log.clientHeight<100;
    node.querySelector('pre').textContent=text;if(follow)log.scrollTop=log.scrollHeight;
  }
  function clearLive(role){for(const [id,node]of live)if(!role||id.startsWith(role+':')){node.remove();live.delete(id);}}
  function replyPreview(raw){
    if(!raw.trimStart().startsWith('{'))return raw;
    const match=raw.match(/"text"\s*:\s*"((?:[^"\\]|\\.)*)/s);
    if(!match)return '';
    try{return JSON.parse('"'+match[1].replace(/\\$/,'')+'"');}catch{return '';}
  }
  async function showHistory(){
    try{
      const records=await api.aiHistory();el('aiHistoryList').replaceChildren();
      for(const task of records.slice().reverse()){
        const details=document.createElement('details'),title=document.createElement('summary'),pre=document.createElement('pre');
        title.textContent=task.startedAt+' · '+task.target+' · '+({completed:'已结束',running:'进行中',interrupted:'意外中断',failed:'失败',stopped:'已停止',rejected:'已拒绝',limit:'达到步数上限'}[task.status]||task.status)+' · '+task.prompt;
        pre.textContent=task.events.map(e=>'['+e.at+'] '+e.role+'\n'+e.text).join('\n\n');
        const copy=copyButton(()=>pre.textContent,'复制原始记录');details.append(title,copy,pre);el('aiHistoryList').append(details);
      }
      if(!records.length)el('aiHistoryList').textContent='暂无本地任务记录。';
      if(!el('aiHistoryDialog').open)el('aiHistoryDialog').showModal();
    }catch(e){append('system',err(e));}
  }
  el('aiHistoryButton').onclick=showHistory;
  el('closeAIHistory').onclick=()=>el('aiHistoryDialog').close();
  el('deleteAIHistory').onclick=async()=>{if(!window.confirm('永久清除全部本地任务记录？当前对话不受影响。'))return;try{await api.aiHistoryClear();await showHistory();}catch(e){append('system',err(e));}};
  function paintRun(){
    const node=el('aiRunStatus');node.classList.toggle('running',busy);node.classList.toggle('stopping',stopping);node.classList.toggle('failed',!!runError&&!busy);
    const seconds=runStarted?Math.floor((Date.now()-runStarted)/1000):0;
    node.textContent=busy?(stopping?'正在停止，请稍候':runPhase||'准备发送…')+(seconds?' · '+seconds+' 秒':''):runError?'任务未完成 · 原文已恢复':runPhase;
    el('aiTask').placeholder=busy?'Agent 正在处理本轮任务…': '描述任务，Enter 发送，Shift+Enter 换行';
    el('sendAI').textContent=busy?'处理中…':'发送任务';
  }
  api.onAI(({role,text,label,step})=>{
    if(role==='preview'){const preview=replyPreview(text);if(preview)liveText(role,preview,step);return;}
    if(role==='output'){liveText(role,text,step);return;}
    if(role==='assistant'||role==='action')clearLive('preview');
    if(role==='result')clearLive('output');
    if(role==='user'){clearLive();sendAccepted=true;el('aiTask').value='';append(role,text,label);}
    else if(role==='status'){if(text)runPhase=text;paintRun();}
    else{
      if(role==='system')eventError=text;
      append(role,text,label);
    }
  });
  function setBusy(value){
    busy=value;el('sendAI').disabled=value;el('aiTask').disabled=value;el('stopAI').hidden=!value;el('stopAI').disabled=false;el('stopAI').textContent='停止任务';el('clearAIChat').disabled=value;el('aiAutoApprove').disabled=value;
    el('aiChatForm').setAttribute('aria-busy',String(value));paintRun();
  }
  function target(){
    const value=el('aiServer').value;
    if(value==='none')return null;
    if(value==='current')return typeof tab!=='undefined'&&tab?.session?tab:null;
    if(value.startsWith('session:'))return tabs.find(t=>t.id===value.slice(8)&&t.session)||null;
    return tabs.find(t=>t.profileId===value.slice(8)&&t.session)||null;
  }
  function selectedProfile(){
    const value=el('aiServer').value;
    if(value.startsWith('profile:'))return savedProfiles.find(p=>p.id===value.slice(8));
    if(value==='current')return savedProfiles.find(p=>p.id===tab?.profileId);
    if(value.startsWith('session:'))return savedProfiles.find(p=>p.id===tabs.find(t=>t.id===value.slice(8))?.profileId);
  }
  function selectionLabel(){
    const t=target();if(t)return t.label+' · '+t.endpoint;
    const p=selectedProfile();return p?p.label+' · '+p.username+'@'+p.host+':'+p.port:el('aiServer').value==='none'?'不指定服务器':'当前终端无 SSH 连接';
  }
  function refreshServers(){
    const signature=JSON.stringify([savedProfiles.map(p=>[p.id,p.label,p.host,p.port,p.username,p.remembered]),tabs.map(t=>[t.id,t.profileId,t.label,t.endpoint,t.session?.id])]);
    if(signature===targetSignature)return;targetSignature=signature;
    const select=el('aiServer'),value=select.value;
    const option=(value,text)=>{const o=document.createElement('option');o.value=value;o.textContent=text;return o;};
    const options=[option('current','跟随当前终端'),option('none','不指定服务器 · 仅对话 / 新增配置')];
    for(const p of savedProfiles){const online=tabs.some(t=>t.profileId===p.id&&t.session);options.push(option('profile:'+p.id,(online?'● 已连接 · ':'○ 待连接 · ')+p.label+' · '+p.username+'@'+p.host+':'+p.port));}
    for(const t of tabs.filter(t=>t.session))options.push(option('session:'+t.id,'终端会话 · '+t.label+' · '+t.endpoint));
    if(value&&!options.some(o=>o.value===value))options.push(option(value,'原目标已移除 / 会话已结束（请重新选择）'));
    select.replaceChildren(...options);select.value=value||'current';window.dockDropdowns?.refresh();
  }
  function updateTarget(){
    refreshServers();const t=target(),none=el('aiServer').value==='none';
    el('aiTarget').textContent=busy?'本轮已锁定：'+lockedTarget:t?'SSH 已连接：'+t.endpoint:none?'未指定 SSH · 可对话或新增服务器配置':selectedProfile()?'SSH 尚未连接 · 请点击「连接服务器」':'当前终端未连接 SSH · 可选择下拉中的服务器';
    el('aiTarget').title=el('aiTarget').textContent;el('aiTarget').classList.toggle('connected',!!t);
    el('aiServer').disabled=busy||connectingServer;
    el('aiConnectServer').disabled=busy||connectingServer||none||(!t&&!selectedProfile());
    el('aiConnectServer').textContent=connectingServer?'正在连接…':t?'查看终端':'连接服务器';
  }
  el('aiServer').onchange=updateTarget;
  el('aiConnectServer').onclick=async()=>{
    if(busy||connectingServer)return;
    const existing=target();if(existing){activateTab(existing);updateTarget();return;}
    const p=selectedProfile();if(!p){append('system','请先选择已保存的服务器。');return;}
    if(el('aiServer').value.startsWith('session:'))el('aiServer').value='profile:'+p.id;
    connectingServer=true;updateTarget();
    try{await openProfile(p,{newTab:true});}
    catch(e){append('system','连接未完成：'+err(e));}
    finally{connectingServer=false;updateTarget();}
  };
  el('openAI').onclick=async()=>{
    el('aiPanel').hidden=!el('aiPanel').hidden;window.dockSideResize?.sync?.();updateTarget();
    if(!el('aiPanel').hidden){
      try{settings=await api.aiSettings();activeLabel();}catch(e){el('aiActiveModel').textContent='模型配置读取失败';append('system',err(e));}
      el('aiTask').focus();
    }
  };
  api.onStatus?.(({id,message})=>{if(busy){append('system','SSH 会话状态变化：'+message+'。本轮不会自动重连或重放命令。');}updateTarget();});
  el('hideAI').onclick=()=>{el('aiPanel').hidden=true;window.dockSideResize?.sync?.();};
  el('clearAIChat').onclick=async()=>{
    try{
      await api.aiClear();
      el('aiMessages').replaceChildren();
      if(welcomeMarkup)el('aiMessages').append(welcomeMarkup.cloneNode(true));
      runPhase='';runError='';eventError='';paintRun();
    }catch(e){append('system',err(e));}
  };
  el('stopAI').onclick=async()=>{stopping=true;el('stopAI').disabled=true;el('stopAI').textContent='停止中…';paintRun();try{await api.aiStop();}catch(e){stopping=false;el('stopAI').disabled=false;el('stopAI').textContent='停止任务';append('system',err(e));paintRun();}};
  el('aiChatForm').onsubmit=async e=>{
    e.preventDefault();if(busy)return;const text=el('aiTask').value.trim();if(!text)return;
    updateTarget();const t=target(),value=el('aiServer').value;
    if(connectingServer){append('system','服务器正在连接，请等待连接完成后发送。');return;}
    if(!t&&value!=='none'&&value!=='current'){append('system','所选服务器尚未连接或会话已结束。请先点击「连接服务器」；任务内容已保留。');return;}
    if(!t&&value==='current'&&selectedProfile()){append('system','当前服务器尚未连接。请先连接，或选择「不指定服务器」进行普通对话。');return;}
    const sessionId=t?.session.id;lockedTarget=selectionLabel();sendAccepted=false;runStarted=Date.now();runPhase='检查模型配置…';runError='';eventError='';stopping=false;setBusy(true);updateTarget();
    try{
      settings=await api.aiSettings();activeLabel();
      const model=settings.entries[settings.provider];
      if(!model?.hasKey||!model.model){runPhase='等待配置模型';append('system','模型未配置完整：请在设置中填写并保存 API Key 和模型。任务内容已保留。');await openSettings();return;}
      runPhase='正在准备 Agent 任务…';paintRun();
      await api.aiSend({text,sessionId,autoApprove:el('aiAutoApprove').checked});
      if(sendAccepted)el('aiTask').value='';
      runPhase=stopping?'任务已停止':sendAccepted?'本轮已结束':'已取消发送 · 输入已保留';
    }catch(e){el('aiTask').value=text;runError=err(e);if(eventError!==runError)append('system','任务未完成：'+runError+'\n原文已恢复，可修改后重新发送。');}
    finally{stopping=false;setBusy(false);updateTarget();if(!dialog.open)el('aiTask').focus();}
  };
  el('aiTask').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();el('aiChatForm').requestSubmit();}};
  // Refresh only the visible target label; no context or terminal data is sent implicitly.
  setInterval(()=>{if(!el('aiPanel').hidden){updateTarget();if(busy)paintRun();}},1000);
})();

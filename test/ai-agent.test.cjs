'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const AI=require('../ai.cjs');
const install=require('../ai-main.cjs');
test('agent gates operations, pins session, preserves raw output, bounds turns and protects saved key endpoint',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-agent-'));
  const originalChat=AI.chat,originalExec=AI.execCommand;
  t.after(()=>{AI.chat=originalChat;AI.execCommand=originalExec;fs.rmSync(dir,{recursive:true,force:true});});
  const handlers={},events=[],approvals=[],saved=[],calls=[];
  const app=new EventEmitter();app.whenReady=()=>Promise.resolve();app.getPath=()=>dir;
  const storage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,encryptString:x=>Buffer.from(x.split('').reverse().join('')),decryptString:x=>x.toString().split('').reverse().join('')};
  const session={id:'original-session',profile:{host:'example.invalid',port:22,username:'dev'},client:{}};
  const context={win:{isDestroyed:()=>false}},windows=new Map([[1,context]]);
  let allow=true,stale=false,stopAtApproval=false;
  install({app,safeStorage:storage,register:(name,fn)=>handlers[name]=fn,emit:(_c,channel,event)=>events.push(event),windows,
    getSession:(_c,id)=>{assert.equal(id,session.id);if(stale)throw Error('已断开');return session;},
    storeProfile:p=>{saved.push(p);return p;},dialog:{showErrorBox:()=>{},showMessageBox:async(_w,options)=>{
      approvals.push(options);if(stopAtApproval&&options.title==='批准 Agent 操作')context.aiRun.abort();
      return {response:options.title==='批准 Agent 操作'?(allow?1:0):1};
    }}});
  await Promise.resolve();
  const config={provider:'custom',url:'https://example.com/v1',model:'test',rules:'检查后变更',key:'test-secret'};
  handlers['ai:save'](context,config);
  assert.equal(handlers['ai:settings']().entries.custom.hasKey,true);
  assert.equal(JSON.stringify(handlers['ai:settings']()).includes('test-secret'),false);
  assert.equal(fs.readFileSync(path.join(dir,'ai-settings.json'),'utf8').includes('test-secret'),false);
  assert.throws(()=>handlers['ai:save'](context,{...config,key:'',url:'https://another.invalid/v1'}),/重新输入/);
  AI.execCommand=async(client,command)=>{calls.push({client,command});return {stdout:'test-secret fixture output',code:0};};
  let step=0;
  AI.chat=async(c,key,system,messages)=>{
    assert.equal(key,'test-secret');assert.ok(system.includes('dev@example.invalid:22'));assert.ok(system.includes('\"ssh_connected\":true'));assert.ok(system.includes('available_tools'));
    if(step++===0)return JSON.stringify({type:'exec',reason:'check',command:'uptime'});
    assert.equal(JSON.stringify(messages).includes('test-secret'),true);
    return JSON.stringify({type:'reply',text:'done'});
  };
  await handlers['ai:send'](context,{text:'检查服务',sessionId:session.id});
  assert.equal(calls.length,1);assert.equal(calls[0].client,session.client);
  assert.equal(approvals.length,0,'default auto-approve runs without permission dialogs');
  assert.equal(JSON.stringify(events).includes('test-secret'),true);
  assert.equal(context.aiRun,null);assert.ok(context.aiHistory.messages.length>2);
  // Switching to manual approval mode still gates every action and supports rejection/abort.
  assert.equal(handlers['ai:auto-approve'](context,false).autoApprove,false);
  AI.chat=async()=>JSON.stringify({type:'exec',reason:'check',command:'whoami'});
  allow=false;
  await handlers['ai:send'](context,{text:'被拒绝',sessionId:session.id});assert.equal(calls.length,1);
  assert.equal(approvals.filter(x=>x.title==='批准 Agent 操作').length,1);
  allow=true;stopAtApproval=true;
  await assert.rejects(handlers['ai:send'](context,{text:'停止',sessionId:session.id}),/停止/);assert.equal(calls.length,1);
  stopAtApproval=false;
  assert.equal(handlers['ai:auto-approve'](context,true).autoApprove,true);
  AI.chat=async()=>{stale=true;return JSON.stringify({type:'exec',reason:'check',command:'uptime'});};
  await assert.rejects(handlers['ai:send'](context,{text:'断线',sessionId:session.id}),/断开/);assert.equal(calls.length,1);stale=false;
  AI.chat=async()=>JSON.stringify({type:'exec',reason:'check',command:'uptime'});
  await assert.rejects(handlers['ai:send'](context,{text:'未连接'}),/没有绑定 SSH/);assert.equal(calls.length,1);
  AI.chat=async()=>JSON.stringify({type:'add_server',reason:'add',profile:{host:'fixture.invalid',username:'dev',auth:'key'}});
  await handlers['ai:send'](context,{text:'重复动作上限'});assert.equal(saved.length,8);
  assert.ok(events.some(e=>e.text.includes('8 步上限')));
  handlers['ai:clear'](context);assert.equal(context.aiHistory,null);
  handlers['ai:save'](context,{...config,key:'',clearKey:true});assert.equal(handlers['ai:settings']().entries.custom.hasKey,true);
  await handlers['ai:delete-key'](context,'custom');assert.equal(handlers['ai:settings']().entries.custom.hasKey,false);
});
test('API Key persists across reload, empty saves and provider changes; only confirmed deletion removes it',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-key-persist-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let encryptions=0,confirm=false;
 const storage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,encryptString:x=>{encryptions++;return Buffer.from('encrypted:'+x.split('').reverse().join(''));},decryptString:x=>x.toString().slice(10).split('').reverse().join('')};
 const create=async()=>{
  const handlers={},app=new EventEmitter();app.whenReady=()=>Promise.resolve();app.getPath=()=>dir;
  install({app,safeStorage:storage,register:(name,fn)=>handlers[name]=fn,emit:()=>{},windows:new Map(),getSession:()=>{},storeProfile:()=>{},dialog:{showErrorBox:()=>{},showMessageBox:async()=>({response:confirm?1:0})}});
  await Promise.resolve();return handlers;
 };
 let handlers=await create();const c={provider:'custom',url:'https://example.invalid/v1',protocol:'openai',model:'fixture',rules:'',key:'persistent-secret'};
 handlers['ai:save']({},c);const file=path.join(dir,'ai-settings.json'),blob=JSON.parse(fs.readFileSync(file)).entries.custom.encryptedKey;
 handlers['ai:save']({},{...c,key:'',model:'new-model',rules:'new rules',clearKey:true});
 assert.equal(encryptions,1);assert.equal(JSON.parse(fs.readFileSync(file)).entries.custom.encryptedKey,blob);
 handlers=await create();assert.equal(handlers['ai:settings']().entries.custom.hasKey,true);
 assert.equal(handlers['ai:settings']().entries.custom.model,'new-model');
 handlers['ai:save']({},{provider:'openai',model:'fixture-openai',key:'another-secret'});
 handlers['ai:save']({},{...c,key:''});assert.equal(handlers['ai:settings']().entries.openai.hasKey,true);
 assert.throws(()=>handlers['ai:save']({},{...c,key:'',url:'https://new.invalid/v1'}),/重新输入/);
 assert.equal(JSON.parse(fs.readFileSync(file)).entries.custom.encryptedKey,blob);
 await handlers['ai:delete-key']({win:{}},'custom');assert.equal(handlers['ai:settings']().entries.custom.hasKey,true);
 confirm=true;await handlers['ai:delete-key']({win:{}},'custom');assert.equal(handlers['ai:settings']().entries.custom.hasKey,false);
 assert.equal(handlers['ai:settings']().entries.openai.hasKey,true);
 handlers=await create();assert.equal(handlers['ai:settings']().entries.openai.hasKey,true);
 assert.equal(fs.readFileSync(file,'utf8').includes('another-secret'),false);
});
test('data consent remembered per window/model/endpoint/key/target; action approval remains per command',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-consent-')),oldChat=AI.chat,oldExec=AI.execCommand;
 t.after(()=>{AI.chat=oldChat;AI.execCommand=oldExec;fs.rmSync(dir,{recursive:true,force:true});});
 const handlers={},app=new EventEmitter();app.whenReady=()=>Promise.resolve();app.getPath=()=>dir;
 const session=id=>({id,client:{},profile:{host:id==='other'?'other.invalid':'fixture.invalid',port:22,username:'dev'}});
 let privacy=0,commands=0,calls=0,permit=true,doExec=false;
 install({app,safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,encryptString:x=>Buffer.from(x),decryptString:x=>x.toString()},register:(name,fn)=>handlers[name]=fn,emit:()=>{},windows:new Map(),getSession:(_c,id)=>sessions.get(id),storeProfile:()=>{},dialog:{showErrorBox:()=>{},showMessageBox:async(_w,options)=>{
  if(options.title==='AI 运维数据确认'){privacy++;return {response:permit?1:0};}commands++;return {response:0};
 }}});
 // Reuse stable sessions, as the real application does.
 const sessions=new Map(['first','reconnected','other'].map(id=>[id,session(id)]));
 await Promise.resolve();
 const config={provider:'custom',url:'https://fixture.invalid/v1',protocol:'openai',model:'fixture',key:'fake-key',autoApprove:false};
 handlers['ai:save']({},config);
 AI.chat=async()=>{calls++;return doExec?'{"type":"exec","reason":"check","command":"uptime"}':'{"type":"reply","text":"ok"}';};
 const context={win:{isDestroyed:()=>false}},send=(ctx=context,id)=>handlers['ai:send'](ctx,{text:'hello',sessionId:id});
 await send();await send();assert.equal(privacy,1);assert.equal(calls,2);
 await send({win:{isDestroyed:()=>false}});assert.equal(privacy,2);
 handlers['ai:save']({},{...config,model:'other-model',key:''});await send();assert.equal(privacy,3);
 handlers['ai:save']({},config);await send();assert.equal(privacy,3,'returning to already-approved combination does not ask again');
 handlers['ai:save']({},{...config,key:'rotated-key'});await send();assert.equal(privacy,4);
 permit=false;handlers['ai:save']({},{...config,url:'https://new.invalid/v1'});
 const count=calls;await send();await send();assert.equal(privacy,6);assert.equal(calls,count,'decline never grants consent');
 permit=true;handlers['ai:save']({},config);const beforeTargets=privacy;
 await send(context,'first');await send(context,'reconnected');assert.equal(privacy,beforeTargets+1,'same host/user reconnect reuses data consent');
 await send(context,'other');assert.equal(privacy,beforeTargets+2,'different target requires new consent');
 doExec=true;await send(context,'first');await send(context,'first');assert.equal(commands,2,'each command still needs separate approval');assert.equal(privacy,beforeTargets+2);
});
test('damaged AI settings never prompt repeatedly or overwrite existing credentials on save',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-corrupt-settings-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const source of ['{"entries":{"custom":{"encryptedKey":"PRESERVE"}',JSON.stringify({provider:'custom',entries:[]}),JSON.stringify({provider:'custom',entries:{custom:{provider:'custom',url:'file:///bad',encryptedKey:'PRESERVE'}}})]){
  const file=path.join(dir,'ai-settings.json');fs.writeFileSync(file,source);
  const app=new EventEmitter(),handlers={};let dialogs=0,encryptions=0;app.whenReady=()=>Promise.resolve();app.getPath=()=>dir;
  install({app,safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,encryptString:()=>{encryptions++;return Buffer.from('new');}},register:(name,fn)=>handlers[name]=fn,emit:()=>{},windows:new Map(),getSession:()=>{},storeProfile:()=>{},dialog:{showErrorBox:()=>dialogs++,showMessageBox:async()=>{dialogs++;return {response:1};}}});
  await Promise.resolve();
  assert.throws(()=>handlers['ai:settings'](),/阻止覆盖/);
  assert.throws(()=>handlers['ai:save']({},{provider:'custom',url:'https://fixture.invalid/v1',key:'new-key'}),/阻止覆盖/);
  await assert.rejects(handlers['ai:delete-key']({},'custom'),/阻止覆盖/);
  assert.equal(fs.readFileSync(file,'utf8'),source);assert.equal(dialogs,0);assert.equal(encryptions,0);
 }
});

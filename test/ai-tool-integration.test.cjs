'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter,once}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{generateKeyPairSync}=require('node:crypto'),{Server,Client}=require('ssh2');
const AI=require('../ai.cjs'),install=require('../ai-main.cjs');
test('native model tool -> approved real loopback SSH exec -> native tool result -> reply',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-tool-chain-'));
 const hostKey=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'},publicKeyEncoding:{type:'pkcs1',format:'pem'}}).privateKey;
 let executions=0,approvals=0,requests=0;const peers=new Set();
 const server=new Server({hostKeys:[hostKey]},peer=>{
  peers.add(peer);peer.on('error',()=>{});peer.on('close',()=>peers.delete(peer));
  peer.on('authentication',ctx=>ctx.username==='fixture'&&ctx.password==='only-local'?ctx.accept():ctx.reject());
  peer.on('ready',()=>peer.on('session',accept=>accept().on('exec',(accept,_reject,info)=>{
   assert.equal(info.command,'fixture-status');executions++;const ch=accept();ch.write('fixture healthy');ch.exit(0);ch.end();
  })));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const client=new Client(),ready=once(client,'ready');client.connect({host:'127.0.0.1',port:server.address().port,username:'fixture',password:'only-local',hostVerifier:()=>true});await ready;
 const originalChat=AI.chat;
 t.after(()=>{AI.chat=originalChat;client.end();for(const peer of peers)peer.end();server.close();fs.rmSync(dir,{recursive:true,force:true});});
 const fetcher=async(_url,options)=>{
  requests++;const body=JSON.parse(options.body);assert.ok(body.tools.some(x=>x.function.name==='exec'));assert.ok(body.messages[0].content.includes('"ssh_connected":true'));
  if(requests===1)return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_fixture',type:'function',function:{name:'exec',arguments:'{"reason":"只读检查","command":"fixture-status"}'}}]},finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
  assert.equal(body.messages.at(-1).role,'tool');assert.ok(body.messages.at(-1).content.includes('fixture healthy'));
  return new Response(JSON.stringify({choices:[{message:{content:'{"type":"reply","text":"fixture healthy，退出码 0"}'}}]}));
 };
 AI.chat=(c,key,system,messages,signal,_fetcher,options)=>originalChat(c,key,system,messages,signal,fetcher,options);
 const handlers={},events=[],app=new EventEmitter();app.whenReady=()=>Promise.resolve();app.getPath=()=>dir;
 const context={win:{isDestroyed:()=>false}},session={id:'fixture-session',client,profile:{host:'127.0.0.1',port:server.address().port,username:'fixture'}};
 install({app,safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,encryptString:x=>Buffer.from(x),decryptString:x=>x.toString()},register:(name,fn)=>handlers[name]=fn,emit:(_ctx,_event,payload)=>events.push(payload),windows:new Map([[1,context]]),getSession:(_c,id)=>{assert.equal(id,session.id);return session;},storeProfile:()=>{},dialog:{showErrorBox:()=>{},showMessageBox:async(_w,options)=>{if(options.title==='批准 Agent 操作')approvals++;return {response:1};}}});
 await Promise.resolve();handlers['ai:save'](context,{provider:'custom',url:'https://fixture.invalid/v1',protocol:'openai',key:'test-secret',model:'fixture'});
 await handlers['ai:send'](context,{text:'检查状态',sessionId:session.id});
 assert.equal(executions,1);assert.equal(approvals,0);assert.equal(requests,2);
 assert.ok(events.some(e=>e.role==='result'&&e.text.includes('fixture healthy')));assert.ok(events.some(e=>e.role==='assistant'&&e.text.includes('退出码 0')));
});

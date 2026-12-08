'use strict';
const {app,ipcMain}=require('electron');const fs=require('node:fs');const {tmpdir}=require('node:os');const {join}=require('node:path');const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(join(tmpdir(),'clouddock-ai-target-'));app.setPath('userData',dir);
fs.writeFileSync(join(dir,'profiles.json'),JSON.stringify({profiles:[{id:'one',label:'开发服务器',host:'dev.invalid',username:'dev',port:22,auth:'password'},{id:'two',label:'生产服务器',host:'prod.invalid',username:'ops',port:2222,auth:'key'}],hosts:{}}));
app.on('will-quit',()=>require('./cleanup-fixture.cjs')(dir));const timer=setTimeout(()=>app.exit(1),20000);
const sent=[];let finish;
app.once('browser-window-created',(_e,win)=>{
 win.webContents.once('did-finish-load',async()=>{
  const run=s=>win.webContents.executeJavaScript(s);
 const wait=async check=>{for(let i=0;i<200;i++){if(await check())return;await new Promise(r=>setTimeout(r,25));}throw Error('Target test state did not settle');};
  try{
   ipcMain.removeHandler('ai:settings');ipcMain.handle('ai:settings',()=>({provider:'custom',entries:{custom:{hasKey:true,model:'fixture-model'}}}));
   ipcMain.removeHandler('ai:send');ipcMain.handle('ai:send',(_e,input)=>{sent.push(input);win.webContents.send('ai:event',{role:'user',text:input.text});return new Promise(r=>finish=r);});
   await run(`q('openAI').click()`);await wait(()=>run("q('aiActiveModel').textContent.includes('模型已配置')"));
   assert.equal(await run("q('aiActiveModel').textContent.includes('模型已配置')"),true);
   assert.equal(await run("q('aiTarget').textContent.includes('未连接 SSH')"),true);
   await run(`q('aiServer').value='profile:two';q('aiServer').dispatchEvent(new Event('change'));q('aiTask').value='检查磁盘';q('aiChatForm').requestSubmit()`);
   assert.equal(sent.length,0);assert.equal(await run("q('aiTask').value"),'检查磁盘');
   await run("q('aiConnectServer').click()");await wait(()=>run("q('configEditor').open"));
   assert.equal(await run("q('configEditor').open&&field('host').value==='prod.invalid'&&field('auth').value==='key'"),true);
   await run(`q('cancelConfig').click();window.targetOne=createTab(savedProfiles.find(p=>p.id==='one'));targetOne.endpoint='dev@dev.invalid:22';targetOne.session={id:'ssh-one',shell:false,sftp:false};window.targetTwo=createTab(savedProfiles.find(p=>p.id==='two'));targetTwo.endpoint='ops@prod.invalid:2222';targetTwo.session={id:'ssh-two',shell:false,sftp:false};activateTab(targetOne);q('aiServer').value='profile:two';q('aiServer').dispatchEvent(new Event('change'));q('aiChatForm').requestSubmit()`);
   await wait(()=>sent.length===1);assert.equal(sent[0].sessionId,'ssh-two');
   assert.equal(await run("q('aiServer').disabled&&q('aiTarget').textContent.includes('prod.invalid')"),true);
   await run("activateTab(targetOne)");finish();await wait(()=>run("!q('sendAI').disabled"));
   assert.equal(await run("q('aiTarget').textContent.includes('prod.invalid')"),true);
   // Stale explicit session may never fall back to another current server.
   await run("q('aiServer').value='session:'+targetTwo.id;q('aiServer').dispatchEvent(new Event('change'));targetTwo.session=null;q('aiTask').value='断线后检查';q('aiChatForm').requestSubmit()");
   assert.equal(sent.length,1);assert.equal(await run("q('aiTask').value"),'断线后检查');
   await run("q('aiServer').value='none';q('aiServer').dispatchEvent(new Event('change'));q('aiChatForm').requestSubmit()");await wait(()=>sent.length===2);
   assert.equal(sent[1].sessionId,undefined);finish();await wait(()=>run("!q('sendAI').disabled"));
   await run("q('aiServer').value='profile:one';q('aiServer').dispatchEvent(new Event('change'))");
   if(process.env.CLOUDDOCK_TARGET_PREVIEW){win.show();await new Promise(r=>setTimeout(r,150));fs.writeFileSync(process.env.CLOUDDOCK_TARGET_PREVIEW,(await win.webContents.capturePage()).toPNG());}
   for(const size of [[1250,800],[930,620]]){win.setSize(...size);await new Promise(r=>setTimeout(r,100));await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");const layout=await run("(()=>{const r=q('aiChatForm').getBoundingClientRect();return {bottom:r.bottom,height:innerHeight,history:q('aiMessages').clientHeight,scrollWidth:document.documentElement.scrollWidth,width:innerWidth};})()");assert.ok(layout.bottom<=layout.height-42&&layout.history>35&&layout.scrollWidth===layout.width,JSON.stringify(layout));}
   console.log('AI target smoke passed: independent model/SSH status; saved server selection; manual authentication; no send while disconnected; explicit session pinning; stale target blocks fallback; no-server chat; minimum-size layout.');clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
  }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
 });
});
require('../main.cjs');

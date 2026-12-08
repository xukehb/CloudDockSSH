'use strict';
const {app,ipcMain,dialog}=require('electron'),fs=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(join(tmpdir(),'clouddock-recovery-'));app.setPath('userData',dir);app.on('will-quit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const timer=setTimeout(()=>app.exit(1),15000);let mode='missing',requests=0,rejectPending;
app.once('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
 const run=s=>win.webContents.executeJavaScript(s);
 try{
  ipcMain.removeHandler('ai:settings');ipcMain.handle('ai:settings',()=>({provider:'custom',entries:{custom:{provider:'custom',url:'https://example.invalid/v1',protocol:'openai',model:'fixture',rules:'',hasKey:mode!=='missing'}}}));
  ipcMain.removeHandler('ai:send');ipcMain.handle('ai:send',(_e,input)=>{requests++;if(mode==='error')throw Error('fixture upstream unavailable');if(mode==='cancel')return;win.webContents.send('ai:event',{role:'user',text:input.text});if(mode==='pending'){win.webContents.send('ai:event',{role:'status',text:'Agent 正在思考 · 1/8'});return new Promise((_resolve,reject)=>rejectPending=reject);}return;});
  await run(`q('openAI').click();q('aiServer').value='none';q('aiServer').dispatchEvent(new Event('change'));window.waitRecovery=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('recovery timeout');};q('aiTask').value='请帮我检查';q('aiChatForm').requestSubmit();`);
  await run("waitRecovery(()=>q('aiSettingsDialog').open&&!q('sendAI').disabled)");
  assert.equal(requests,0);assert.equal(await run("q('aiTask').value"),'请帮我检查');
  assert.equal(await run("!!q('aiDeleteKey')&&!document.getElementById('aiClearKey')"),true);
  await run("q('closeAISettings').click()");mode='error';
  await run("q('aiChatForm').requestSubmit();waitRecovery(()=>!q('sendAI').disabled)");
  assert.equal(requests,1);assert.equal(await run("q('aiTask').value"),'请帮我检查');
  mode='cancel';await run("q('aiChatForm').requestSubmit();waitRecovery(()=>!q('sendAI').disabled)");
  assert.equal(await run("q('aiTask').value"),'请帮我检查');
  mode='success';await run("q('aiChatForm').requestSubmit();waitRecovery(()=>!q('sendAI').disabled)");
  assert.equal(await run("q('aiTask').value"),'');assert.equal(requests,3);
  mode='pending';
  await run("q('aiTask').value='检查服务状态';q('aiChatForm').requestSubmit();waitRecovery(()=>q('aiTask').value===''&&q('sendAI').disabled)");
  assert.equal(await run("q('aiTask').value===''&&q('sendAI').textContent==='处理中…'&&!q('stopAI').hidden"),true);
  assert.equal(await run("document.querySelector('.ai-message.user:last-of-type .ai-message-target')!==null"),true);
  assert.equal(await run("q('aiRunStatus').classList.contains('running')"),true);
  if(process.env.CLOUDDOCK_CHAT_PREVIEW){win.show();await new Promise(r=>setTimeout(r,150));fs.writeFileSync(process.env.CLOUDDOCK_CHAT_PREVIEW,(await win.webContents.capturePage()).toPNG());}
  rejectPending(Error('fixture failed after acceptance'));
  await run("waitRecovery(()=>!q('sendAI').disabled)");
  assert.equal(await run("q('aiTask').value"),'检查服务状态');
  assert.equal(await run("q('aiRunStatus').classList.contains('failed')&&q('stopAI').hidden"),true);
  // Ordinary save input never carries a latent delete flag.
  await run("q('openSettings').click();waitRecovery(()=>q('aiSettingsDialog').open)");
  let captured;ipcMain.removeHandler('ai:save');ipcMain.handle('ai:save',(_e,input)=>{captured=input;return {provider:'custom',entries:{custom:{...input,hasKey:true}}};});
  await run("q('saveAISettings').click();waitRecovery(()=>!q('aiSettingsDialog').open)");
  assert.equal(captured.clearKey,undefined);
  console.log('Recovery smoke passed: missing Key blocks before send; input preserved on preflight/error/cancel; controls restored; successful send clears; no latent delete flag in ordinary save.');clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
 }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
}));
require('../main.cjs');

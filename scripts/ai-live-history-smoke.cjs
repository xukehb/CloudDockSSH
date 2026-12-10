'use strict';
const {app,ipcMain}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-live-'));app.setPath('userData',dir);const timer=setTimeout(()=>app.exit(1),20000);
app.on('will-quit',()=>require('./cleanup-fixture.cjs')(dir));
app.once('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
 const run=s=>win.webContents.executeJavaScript(s);
 const wait=async condition=>{for(let i=0;i<200;i++){if(await run(condition))return;await new Promise(r=>setTimeout(r,25));}throw Error('Live/history UI condition timed out: '+condition);};
 try{
  const store=require('../task-history.cjs').createHistory(dir),id=store.start({target:'fixture',prompt:'original',model:'fixture'});store.event(id,{role:'result',text:'password=visible'});store.end(id,'completed');
  await run("q('openAI').click()");await wait("!q('aiPanel').hidden");
  win.webContents.send('ai:event',{role:'preview',text:'{"type":"reply","text":"原始 secret=abc',step:0});await wait("!!q('aiMessages').querySelector('.ai-live pre')");
  assert.equal(await run("q('aiMessages').querySelector('.ai-live pre').textContent"),'原始 secret=abc');
  win.webContents.send('ai:event',{role:'assistant',text:'原始 secret=abc 完成'});await wait("q('aiMessages').querySelector('.ai-live')===null");assert.equal(await run("q('aiMessages').querySelector('.ai-live')===null"),true);
  win.webContents.send('ai:event',{role:'output',text:'token=full-output',step:1});await wait("!!q('aiMessages').querySelector('.ai-live pre')");assert.equal(await run("q('aiMessages').querySelector('.ai-live pre').textContent"),'token=full-output');
  await run("q('aiHistoryButton').click()");await wait("q('aiHistoryDialog').open&&q('aiHistoryList').textContent.includes('password=visible')");assert.equal(await run("q('aiHistoryDialog').open&&q('aiHistoryList').textContent.includes('password=visible')"),true);
  await run("q('closeAIHistory').click()");
  const loaded=new Promise(r=>win.webContents.once('did-finish-load',r));win.reload();await loaded;await run("q('aiHistoryButton').click()");await wait("q('aiHistoryDialog').open&&q('aiHistoryList').textContent.includes('password=visible')");assert.equal(await run("q('aiHistoryList').textContent.includes('password=visible')"),true);
  console.log('Live/history smoke passed: partial reply, full raw SSH output, final replacement, persisted raw history after renderer reload.');clearTimeout(timer);app.exit(0);
 }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
}));require('../main.cjs');

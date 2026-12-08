'use strict';
const {app}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-side-resize-'));app.setPath('userData',dir);app.on('will-quit',()=>require('./cleanup-fixture.cjs')(dir));
const timer=setTimeout(()=>app.exit(1),20000),pause=ms=>new Promise(r=>setTimeout(r,ms));
app.once('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
 const run=code=>win.webContents.executeJavaScript(code);
 const bounds=id=>run(`(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),width:r.width};})()`);
 const drag=async(id,delta)=>{
  const r=await bounds(id);
  for(const event of [{type:'mouseMove',x:r.x,y:r.y},{type:'mouseDown',x:r.x,y:r.y,button:'left',clickCount:1},{type:'mouseMove',x:r.x+delta,y:r.y,button:'left'},{type:'mouseUp',x:r.x+delta,y:r.y,button:'left',clickCount:1}])win.webContents.sendInputEvent(event);
  await pause(120);
 };
 try{
  win.show();await pause(150);
  const cols=await run('tab.term.cols'),initialWidth=(await bounds('serverSidebar')).width;assert.equal(initialWidth,await run("document.querySelector('main').clientWidth<=1030?262:298"));
  await drag('sidebarSplitter',90);assert.ok((await bounds('serverSidebar')).width>=initialWidth+80);assert.ok(await run('tab.term.cols')<cols);
  const saved=await run("localStorage.getItem('clouddock.sidebar-width')");assert.ok(Number(saved)>=initialWidth+80);
  await run("q('openAI').click()");await pause(100);const ai=await bounds('aiPanel');await drag('aiPanelSplitter',-80);assert.ok((await bounds('aiPanel')).width>ai.width+60);
  const aiSaved=await run("localStorage.getItem('clouddock.ai-panel-width')");assert.ok(Number(aiSaved)>560);
  const loaded=new Promise(r=>win.webContents.once('did-finish-load',r));win.reload();await loaded;await pause(100);
  assert.equal((await bounds('serverSidebar')).width,Number(saved));await run("q('openAI').click()");await pause(100);assert.equal((await bounds('aiPanel')).width,Number(aiSaved));
  win.setSize(930,620);await pause(120);
  assert.equal(await run("(()=>{const s=q('serverSidebar').getBoundingClientRect(),a=q('aiPanel').getBoundingClientRect(),w=document.querySelector('.workspace').getBoundingClientRect();return s.width>=262&&w.width>=570&&a.left>=s.right+8&&document.documentElement.scrollWidth===innerWidth;})()"),true);
  await run("q('sidebarSplitter').dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}));q('aiPanelSplitter').dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}))");
  await pause(80);assert.equal((await bounds('serverSidebar')).width,262);assert.equal((await bounds('aiPanel')).width,360);
  win.setSize(1250,800);await pause(100);
  await run("q('sidebarSplitter').dispatchEvent(new MouseEvent('dblclick'));q('aiPanelSplitter').dispatchEvent(new MouseEvent('dblclick'))");await pause(100);
  assert.equal((await bounds('serverSidebar')).width,await run("document.querySelector('main').clientWidth<=1030?262:298"));assert.equal((await bounds('aiPanel')).width,510);
  assert.equal(await run("!document.body.classList.contains('resizing-columns')"),true);
  if(process.env.CLOUDDOCK_SIDE_PREVIEW)fs.writeFileSync(process.env.CLOUDDOCK_SIDE_PREVIEW,(await win.webContents.capturePage()).toPNG());
  console.log('Side resize passed: real mouse drag on sidebar and AI left edge; terminal fit; persistent widths; narrow-window clamp; keyboard; double-click reset.');clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
 }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
}));
require('../main.cjs');

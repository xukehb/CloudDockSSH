'use strict';
const {app}=require('electron');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-splitter-'));
app.setPath('userData',dir);
app.on('will-quit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const timer=setTimeout(()=>app.exit(1),20000);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.once('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
 const run=code=>win.webContents.executeJavaScript(code);
 const state=()=>run(`(()=>{const s=document.getElementById('panelSplitter'),p=document.querySelector('.terminal-panel'),f=document.getElementById('file-panel'),r=s.getBoundingClientRect();return {height:p.clientHeight,files:f.clientHeight,rows:tab.term.rows,value:Number(s.getAttribute('aria-valuenow')),x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),saved:localStorage.getItem('clouddock.terminal-height-ratio')};})()`);
 try{
  win.show();await pause(150);
  const before=await state();
  win.webContents.sendInputEvent({type:'mouseMove',x:before.x,y:before.y});
  win.webContents.sendInputEvent({type:'mouseDown',x:before.x,y:before.y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseMove',x:before.x,y:before.y+100,button:'left'});
  win.webContents.sendInputEvent({type:'mouseUp',x:before.x,y:before.y+100,button:'left',clickCount:1});
  await pause(150);
  const after=await state();
  assert.ok(after.height>before.height+80,JSON.stringify({before,after}));
  assert.ok(after.rows>before.rows,'xterm must fit to the resized panel');
  assert.ok(after.files>=148);assert.ok(Number(after.saved)>.5);
  await run(`document.getElementById('panelSplitter').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))`);
  await pause(80);assert.ok((await state()).height>=98);
  await run(`document.getElementById('panelSplitter').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}))`);
  await pause(80);assert.ok((await state()).files>=148);
  await run(`document.getElementById('panelSplitter').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))`);
  const saved=(await state()).saved;
  const loaded=onceLoaded(win);win.reload();await loaded;await pause(100);
  assert.equal((await state()).saved,saved);assert.ok((await state()).value>60);
  win.setSize(930,620);await pause(120);assert.ok((await state()).files>=148);
  win.setSize(1250,800);await pause(120);
  await run(`document.getElementById('panelSplitter').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
  await pause(100);assert.equal((await state()).value,50);
  fs.writeFileSync(path.join(os.tmpdir(),'clouddock-splitter.png'),(await win.webContents.capturePage()).toPNG());
  console.log('Splitter passed: real mouse drag, terminal row fit, keyboard bounds, persistence after reload, minimum window, double-click reset.');
  clearTimeout(timer);app.exit(0);
 }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
}));
function onceLoaded(win){return new Promise(r=>win.webContents.once('did-finish-load',r));}
require('../main.cjs');

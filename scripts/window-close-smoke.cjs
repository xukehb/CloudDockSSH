'use strict';
const {app,BrowserWindow}=require('electron');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const dir=mkdtempSync(join(tmpdir(),'clouddock-close-'));
app.setPath('userData',dir);
const timeout=setTimeout(()=>{console.error('Window close timed out');app.exit(1);},15000);
let lastWindowClosed=false;
const wait=async check=>{for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,30));}throw Error('Window condition not met');};
app.on('will-quit',()=>{
  try{
    assert.equal(lastWindowClosed,true,'must quit automatically after closing the final window');
    assert.equal(BrowserWindow.getAllWindows().length,0);
    console.log('Window close passed: closing one window preserves the other; final window exits the app');
  }catch(e){console.error(e);process.exitCode=1;}
  clearTimeout(timeout);rmSync(dir,{recursive:true,force:true});
});
require('../main.cjs');
(async()=>{
  await wait(()=>BrowserWindow.getAllWindows().length===1);
  const first=BrowserWindow.getAllWindows()[0];
  await wait(()=>!first.webContents.isLoading());
  await first.webContents.executeJavaScript('window.dock.newWindow()');
  await wait(()=>BrowserWindow.getAllWindows().length===2);
  const second=BrowserWindow.getAllWindows().find(w=>w.id!==first.id);
  first.close();
  await new Promise(r=>setTimeout(r,100));
  assert.equal(BrowserWindow.getAllWindows().length,1);
  assert.equal(second.isDestroyed(),false);
  lastWindowClosed=true;
  second.close();
})().catch(e=>{console.error(e);app.exit(1);});

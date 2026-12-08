'use strict';
const {app}=require('electron');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const dir=mkdtempSync(join(tmpdir(),'clouddock-pagination-'));
app.setPath('userData',dir);
writeFileSync(join(dir,'profiles.json'),JSON.stringify({profiles:Array.from({length:12},(_,i)=>({id:'p'+i,label:'测试服务器 '+String(i+1).padStart(2,'0'),host:'server'+i+'.invalid',username:'dev',port:22,auth:'password'})),hosts:{}}));
app.on('will-quit',()=>rmSync(dir,{recursive:true,force:true}));
const timer=setTimeout(()=>app.exit(1),15000);
app.once('browser-window-created',(_e,win)=>{
 win.webContents.setBackgroundThrottling(false);
 win.webContents.once('did-finish-load',async()=>{
  const run=s=>win.webContents.executeJavaScript(s);
  try{
   await run(`(async()=>{for(let i=0;i<100&&!q('profiles').querySelector('.server');i++)await new Promise(r=>setTimeout(r,20));})()`);
   assert.deepEqual(await run(`({count:q('profiles').querySelectorAll('.server').length,prev:q('serverPrev').disabled,next:q('serverNext').disabled,page:q('serverPageInfo').textContent})`),{count:5,prev:true,next:false,page:'1 / 3 页 · 12 台'});
   await run("q('serverNext').click();q('profiles').querySelector('.server').click()");
   assert.equal(await run('selectedId'),'p5');
   await run("q('serverNext').click()");
   assert.deepEqual(await run(`({count:q('profiles').querySelectorAll('.server').length,next:q('serverNext').disabled,page:q('serverPageInfo').textContent})`),{count:2,next:true,page:'3 / 3 页 · 12 台'});
   await run("q('serverPrev').click()");
   assert.equal(await run("q('profiles').querySelector('[aria-current=true]').dataset.id"),'p5');
   await run("q('serverSearch').value='测试服务器 12';q('serverSearch').dispatchEvent(new Event('input'))");
   assert.equal(await run("q('serverPageInfo').textContent"),'1 / 1 页 · 1 台');
   await run("q('serverSearch').value='no-match';q('serverSearch').dispatchEvent(new Event('input'))");
   assert.equal(await run("q('serverPageInfo').textContent"),'0 / 0 页 · 0 台');
   await run("q('serverSearch').value='';q('serverSearch').dispatchEvent(new Event('input'))");
   // Deleting entries on the last page must clamp to a valid remaining page.
   await run("q('serverNext').click();q('serverNext').click();window.dock.remove('p10').then(()=>window.dock.remove('p11'))");
   assert.equal(await run("q('serverPageInfo').textContent"),'2 / 2 页 · 10 台');
   await run("selectedId='p9';profiles({revealSelected:true})");
   assert.equal(await run("q('profiles').querySelector('[aria-current=true]').dataset.id"),'p9');
   for(const [width,height] of [[1250,800],[930,620]]){
    win.setSize(width,height);await new Promise(r=>setTimeout(r,120));
    assert.equal(await run(`(()=>{const a=document.querySelector('aside').getBoundingClientRect(),f=document.querySelector('.sidebar-footer').getBoundingClientRect(),list=q('profiles').getBoundingClientRect();return Math.abs(f.bottom-(a.bottom-14))<2&&list.bottom<=f.top&&document.documentElement.scrollWidth===innerWidth;})()`),true);
   }
   win.setSize(1250,800);win.show();win.focus();app.focus({steal:true});await new Promise(r=>setTimeout(r,180));
   if(process.env.CLOUDDOCK_PAGINATION_PREVIEW)writeFileSync(process.env.CLOUDDOCK_PAGINATION_PREVIEW,(await win.webContents.capturePage()).toPNG());
   console.log('Pagination passed: five per page; navigation; selected item; search reset; empty results; deletion clamp; selected reveal; bottom-pinned footer at normal/minimum sizes');clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
  }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
 });
});
require('../main.cjs');

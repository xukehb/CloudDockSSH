'use strict';
const {app}=require('electron');
const fs=require('node:fs');const {tmpdir}=require('node:os');const {join}=require('node:path');const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(join(tmpdir(),'clouddock-dropdowns-'));app.setPath('userData',dir);
app.on('will-quit',()=>require('./cleanup-fixture.cjs')(dir));
const timer=setTimeout(()=>app.exit(1),20000);
app.once('browser-window-created',(_e,win)=>{
 win.webContents.once('did-finish-load',async()=>{
  const run=s=>win.webContents.executeJavaScript(s);
  try{
   await run(`q('openSettings').click();`);
   await run(`(async()=>{for(let i=0;i<100&&!q('aiSettingsDialog').open;i++)await new Promise(r=>setTimeout(r,20));})()`);
   assert.equal(await run("document.querySelectorAll('select.dropdown-native').length"),4);
   await run("q('aiProvider').parentElement.querySelector('.dropdown-trigger').click()");
   assert.equal(await run("document.querySelector(':popover-open .dropdown-list').children.length"),6);
   assert.equal(await run("getComputedStyle(document.querySelector(':popover-open')).backgroundColor"),'rgb(23, 35, 56)');
   // Keyboard navigation and selection preserves native change event / provider drafts.
   await run(`(()=>{const b=q('aiProvider').parentElement.querySelector('.dropdown-trigger');b.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));b.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
   assert.equal(await run("q('aiProvider').value"),'custom');
   assert.equal(await run("document.querySelector(':popover-open')===null"),true);
   await run(`(()=>{const d=q('aiModelOptions');for(const id of ['gpt-5.6-sol','claude-test','gemini-test','deepseek-test','kimi-test','模型-长名称-'+('long-'.repeat(30))]){const o=document.createElement('option');o.value=id;d.append(o);}q('aiModel').value='gpt-5.6-sol';q('aiModel').parentElement.querySelector('button').click();})()`);
   assert.equal(await run("document.querySelector(':popover-open .dropdown-list').children.length"),6,'opening must list ALL models, not only the current value');
   assert.equal(await run("q('aiModel').hasAttribute('list')"),false,'native datalist must never open');
   assert.equal(await run("document.querySelector(':popover-open .dropdown-option[aria-selected=true]').textContent.includes('gpt-5.6-sol')"),true);
   if(process.env.CLOUDDOCK_DROPDOWN_PREVIEW){win.show();win.focus();await new Promise(r=>setTimeout(r,160));await run("q('aiModel').value='gpt-5.6-sol';window.dockDropdowns.close();q('aiModel').parentElement.querySelector('button').click()");await new Promise(r=>setTimeout(r,160));fs.writeFileSync(process.env.CLOUDDOCK_DROPDOWN_PREVIEW,(await win.webContents.capturePage()).toPNG());}
   await run("q('aiModel').value='kimi';q('aiModel').dispatchEvent(new Event('input',{bubbles:true}))");
   assert.equal(await run("document.querySelector(':popover-open .dropdown-list').children.length"),1);
   await run("q('aiModel').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
   assert.equal(await run("q('aiModel').value"),'kimi-test');
   assert.equal(await run("q('aiSettingsDialog').open"),true,'selecting model must not submit settings');
   await run("q('aiModel').value='my-manual-model';q('aiModel').dispatchEvent(new Event('input',{bubbles:true}))");
   assert.equal(await run("document.querySelector(':popover-open .dropdown-empty').textContent.includes('手动')"),true);
   await run("q('aiModel').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
   assert.equal(await run("q('aiSettingsDialog').open&&!document.querySelector(':popover-open')"),true);
   // Flips/clamps popup inside viewport even when modal scrolled at minimum size.
   for(const size of [[1250,800],[930,620]]){
    win.setSize(...size);await new Promise(r=>setTimeout(r,100));
    await run("q('aiModel').scrollIntoView({block:'center'});q('aiModel').parentElement.querySelector('button').click()");
    await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    const viewport=await run("(()=>{const r=document.querySelector(':popover-open').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:innerWidth,height:innerHeight,cssTop:getComputedStyle(document.querySelector(':popover-open')).top};})()");
    assert.ok(viewport.top>=0&&viewport.bottom<=viewport.height&&viewport.left>=0&&viewport.right<=viewport.width,JSON.stringify(viewport));
    await run("window.dockDropdowns.close()");
   }
   await run("q('aiProtocol').parentElement.querySelector('button').click();q('aiURL').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
   assert.equal(await run("document.querySelector(':popover-open')===null"),true);
   await run("q('aiProvider').disabled=true");await new Promise(r=>setTimeout(r,20));
   assert.equal(await run("q('aiProvider').parentElement.querySelector('button').disabled"),true);
   await run("q('closeAISettings').click();q('new').click();document.querySelector('select[name=auth]').parentElement.querySelector('button').click();document.querySelector(':popover-open .dropdown-option:last-child').click()");
   assert.equal(await run("document.querySelector('select[name=auth]').value==='key'&&!q('keyrow').hidden"),true);
   // Saving failure must not close the editor or clear entered values.
   await run("q('cancelConfig').click();q('openSettings').click()");
   await run(`(async()=>{for(let i=0;i<100&&!q('aiSettingsDialog').open;i++)await new Promise(r=>setTimeout(r,20));q('aiKey').value='';q('aiModel').value='manual-kept';q('saveAISettings').click();for(let i=0;i<100&&q('saveAISettings').disabled;i++)await new Promise(r=>setTimeout(r,20));})()`);
   assert.equal(await run("q('aiSettingsDialog').open&&q('aiModel').value==='manual-kept'"),true);
   console.log('Dropdown smoke passed: all selects dark; all model options; search; keyboard; manual ID; Escape/outside dismissal; disabled sync; native form changes; viewport bounds; save failure remains open.');
   clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
  }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
 });
});
require('../main.cjs');

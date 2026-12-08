'use strict';
// In an independent Electron process, exercise the real renderer and IPC against
// throwaway preferences. Never connect to a real server or read existing profiles.
const {app}=require('electron');
const {mkdtempSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const profileDir=mkdtempSync(join(tmpdir(),'clouddock-ui-'));
app.setPath('userData',profileDir);
app.on('will-quit',()=>{try{rmSync(profileDir,{recursive:true,force:true});}catch{}});
const timer=setTimeout(()=>{console.error('UI smoke test timed out');app.exit(1);},15000);
app.once('browser-window-created',(_event,win)=>{
  const errors=[];
  win.webContents.on('preload-error',(_e,_path,error)=>errors.push(error.message));
  win.webContents.once('did-finish-load',async()=>{
    try {
      const result=await win.webContents.executeJavaScript(`(async()=>{
        const q=id=>document.getElementById(id);
        const wait=async test=>{for(let i=0;i<50;i++){if(test())return;await new Promise(r=>setTimeout(r,40));}throw Error('UI condition not met');};
        const initiallyClosed=!q('configEditor').open;q('new').click();
        const f=q('config').elements;
        f.label.value='测试服务器';f.host.value='localhost';f.username.value='dev';
        q('save').click();
        await wait(()=>q('profiles').querySelector('.server')&&!q('configEditor').open);
        const savedWithoutConnecting=q('status').textContent==='未连接';
        const hasSaved=!!q('profiles').querySelector('[aria-current=true]');
        q('serverSearch').value='missing';q('serverSearch').dispatchEvent(new Event('input'));
        const filtered=!q('profiles').querySelector('.server');
        q('serverSearch').value='dev';q('serverSearch').dispatchEvent(new Event('input'));
        q('profiles').querySelector('.server').click();
        const closedOnSelect=!q('configEditor').open;q('editProfile').click();
        f.auth.value='key';f.auth.dispatchEvent(new Event('change'));
        return {initiallyClosed,savedWithoutConnecting,closedOnSelect,hasSaved,filtered,terminal:!!document.querySelector('.xterm'),title:q('configTitle').textContent,
          key:!q('keyrow').hidden,pathDisabled:q('path').disabled,uploadDisabled:q('upload').disabled,
          color:getComputedStyle(document.documentElement).colorScheme,
          noHorizontalOverflow:document.documentElement.scrollWidth===innerWidth};
      })()`);
      assert.deepEqual(errors,[]);
      if(process.platform==='darwin'){
        assert.equal(win.getBounds().height,win.getContentBounds().height,'native title strip must not take content height');
        const chrome=await win.webContents.executeJavaScript(`({
          inset:parseInt(getComputedStyle(document.querySelector('header')).paddingLeft),
          drag:getComputedStyle(document.querySelector('header')).webkitAppRegion,
          button:getComputedStyle(document.getElementById('disconnect')).webkitAppRegion
        })`);
        assert.deepEqual(chrome,{inset:92,drag:'drag',button:'no-drag'});
      }
      assert.deepEqual(result,{initiallyClosed:true,savedWithoutConnecting:true,closedOnSelect:true,hasSaved:true,filtered:true,terminal:true,title:'编辑服务器',key:true,pathDisabled:true,uploadDisabled:true,color:'dark',noHorizontalOverflow:true});
      if(process.env.CLOUDDOCK_UI_PREVIEW)writeFileSync(process.env.CLOUDDOCK_UI_PREVIEW,(await win.webContents.capturePage()).toPNG());
      console.log('UI smoke passed:',JSON.stringify(result));clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
    }catch(error){console.error(error);clearTimeout(timer);app.exit(1);}
  });
});
require('../main.cjs');

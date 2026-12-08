'use strict';
// Exercise the real renderer with deferred connections; no user credentials or servers.
const {app,nativeImage}=require('electron');
const {mkdtempSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const appIcon=nativeImage.createFromPath(join(__dirname,'../assets/clouddock-icon.png'));
assert.deepEqual(appIcon.getSize(),{width:1024,height:1024});
assert.equal(appIcon.toBitmap()[3],0,'app icon must retain transparent outer corners');
const dir=mkdtempSync(join(tmpdir(),'clouddock-connection-'));
app.setPath('userData',dir);
app.on('will-quit',()=>rmSync(dir,{recursive:true,force:true}));
const timer=setTimeout(()=>app.exit(1),15000);
app.once('browser-window-created',(_event,win)=>{
  win.webContents.setBackgroundThrottling(false);
  win.show();win.focus();app.focus({steal:true});
  win.webContents.once('did-finish-load',async()=>{
    const run=code=>win.webContents.executeJavaScript(code);
    try{
      await run(`(async()=>{
        for(let i=0;i<100&&!savedProfiles;i++)await new Promise(r=>setTimeout(r,10));
        window.connectionFixture={label:'Test server',host:'test.invalid',username:'dev',port:22};
        edit(connectionFixture,{login:true});
        window.connectionAttempt=startConnection(connectionFixture,()=>new Promise(resolve=>window.finishConnection=resolve));
      })()`);
      const state=await run(`(()=>{
        const d=q('connectionDialog'),r=d.getBoundingClientRect();
        const escape=new Event('cancel',{cancelable:true});d.dispatchEvent(escape);
        return {open:d.open,modal:d.matches(':modal'),editorOpen:editor.open,
          centered:Math.abs(r.x+r.width/2-innerWidth/2)<2&&Math.abs(r.y+r.height/2-innerHeight/2)<2,
          endpoint:q('connectionEndpoint').textContent,escapePrevented:escape.defaultPrevented,
          busy:q('terminal').getAttribute('aria-busy'),disabled:q('connect').disabled};
      })()`);
      assert.deepEqual(state,{open:true,modal:true,editorOpen:false,centered:true,
        endpoint:'dev@test.invalid:22',escapePrevented:true,busy:'true',disabled:true});
      win.webContents.send('connection:phase',{tabId:await run('tab.id'),message:'正在打开终端与远程文件…'});
      await new Promise(r=>setTimeout(r,200));
      assert.equal(await run("q('connectionHint').textContent"),'正在打开终端与远程文件…');
      if(process.env.CLOUDDOCK_CONNECTION_PREVIEW)writeFileSync(process.env.CLOUDDOCK_CONNECTION_PREVIEW,(await win.webContents.capturePage()).toPNG());
      assert.equal(await run(`(async()=>{
        finishConnection({id:'fixture',shell:false,sftp:false});await connectionAttempt;
        return !q('connectionDialog').open&&q('terminal').getAttribute('aria-busy')==='false'&&q('status').textContent==='已连接';
      })()`),true);
      assert.equal(await run(`(async()=>{
        tab.session=null;controls();edit(connectionFixture,{login:true});
        window.connectionFirstPaint=false;requestAnimationFrame(()=>window.connectionFirstPaint=true);
        const began=performance.now();
        await startConnection(connectionFixture,()=>{
          if(!connectionFirstPaint&&performance.now()-began<90)throw Error('indicator had neither a paint opportunity nor a hidden-window fallback');
          return Promise.reject(Error('Connection lost before handshake'));
        });
        const state={duration:performance.now()-began,open:q('connectionDialog').open,editor:editor.open,title:q('connectionTitle').textContent,detail:q('connectionDetail').textContent,diagnostics:q('connectionDiagnostics').open,actions:q('connectionActions').hidden,notice:q('notice').textContent};
        if(!(state.duration>=300&&state.open&&!state.editor&&state.title==='SSH 握手未完成，连接已中断'&&state.detail==='Connection lost before handshake'&&!state.diagnostics&&!state.actions&&state.notice==='SSH 握手未完成，连接已中断'))throw Error(JSON.stringify(state));
        return true;
      })()`),true);
      await new Promise(r=>setTimeout(r,200));
      assert.equal(await run("q('connectionDialog').open"),true,'failure must stay visible until dismissed');
      if(process.env.CLOUDDOCK_FAILURE_PREVIEW)writeFileSync(process.env.CLOUDDOCK_FAILURE_PREVIEW,(await win.webContents.capturePage()).toPNG());
      assert.equal(await run(`(()=>{
        q('connectionEdit').click();return !q('connectionDialog').open&&editor.open;
      })()`),true);
      assert.equal(await run(`(async()=>{
        editor.close();
        let finish;
        const attempt=startConnection(connectionFixture,()=>new Promise(r=>finish=r));
        const shown=q('connectionDialog').open&&!editor.open;
        while(!finish)await new Promise(r=>setTimeout(r,10));
        finish({id:'automatic',shell:false,sftp:false});await attempt;
        return shown&&!q('connectionDialog').open;
      })()`),true);
      console.log('Connection smoke passed: centered modal without stacked editor, manual and automatic connection, paint-before-IPC, persistent Chinese handshake failure, collapsed technical details, modify action, success cleanup, Escape guard');
      clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
    }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
  });
});
require('../main.cjs');

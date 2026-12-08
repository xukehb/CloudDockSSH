'use strict';
// Local renderer/IPC smoke; no production hosts or credentials.
const {app,ipcMain}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-sftp-ui-'));
app.setPath('userData',temp);
app.on('will-quit',()=>fs.rmSync(temp,{recursive:true,force:true}));
const timer=setTimeout(()=>app.exit(1),20000);
const calls=[];
app.once('browser-window-created',(_e,win)=>{
  const handlers={
    'sftp:list':(_e,id,dir)=>{calls.push(['list',id,dir]);return {current:dir,files:[{name:'folder',kind:'dir'},{name:'hello.txt',kind:'file',size:24}]};},
    'sftp:rename':(_e,...args)=>{calls.push(['rename',...args]);if(args[3]==='taken')throw Error('目标已存在同名文件');return true;},
    'sftp:move':(_e,...args)=>{calls.push(['move',...args]);return true;},
    'sftp:remove':(_e,...args)=>{calls.push(['remove',...args]);return true;},
    'sftp:download':(_e,...args)=>{calls.push(['download',...args]);return true;},
    'sftp:prepare-drag':(_e,...args)=>{calls.push(['prepare',...args]);return 'opaque-drag-token';},
    'sftp:start-drag':(_e,...args)=>{calls.push(['native-drag',...args]);return true;},
    'sftp:upload-drop':(_e,...args)=>{calls.push(['upload',...args]);return [{name:'local.txt',ok:true}];}
  };
  for(const [name,fn]of Object.entries(handlers)){ipcMain.removeHandler(name);ipcMain.handle(name,fn);}
  win.webContents.once('did-finish-load',async()=>{
    const run=code=>win.webContents.executeJavaScript(code);
    try{
      await run(`(async()=>{
        tab.session={id:'fixture',sftp:true,shell:false};tab.current='/home/test';
        controls();await refresh(tab.current);
        window.waitUI=()=>new Promise(r=>setTimeout(r,80));
        window.action=(name)=>Array.from(q('fileRows').querySelectorAll('button')).find(b=>b.getAttribute('aria-label')===name);
      })()`);
      await run(`(async()=>{q('fileRows').querySelector('.file-name').click();await new Promise(r=>setTimeout(r,380));})()`);
      assert.deepEqual(calls.at(-1),['list','fixture','/home/test/folder']);
      await run(`(async()=>{await refresh('/home/test');const b=q('fileRows').querySelector('.file-name');b.click();b.click();b.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));await new Promise(r=>setTimeout(r,380));})()`);
      assert.equal(await run("q('remoteDialog').open"),true);
      assert.equal(await run('tab.current'),'/home/test','double-click must not navigate');
      await run(`(async()=>{q('remoteValue').value='taken';q('remoteForm').requestSubmit(q('remoteSave'));await waitUI();})()`);
      assert.match(await run("q('remoteError').textContent"),/同名/);
      assert.equal(await run("q('remoteDialog').open"),true);
      await run(`(async()=>{q('remoteValue').value='renamed';q('remoteForm').requestSubmit(q('remoteSave'));await waitUI();})()`);
      assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['rename','fixture','/home/test','folder','renamed'])));
      assert.equal(await run("q('remoteDialog').open"),false);
      await run(`(async()=>{
        const source=q('fileRows').rows[1],dest=q('fileRows').rows[0],dt=new DataTransfer();
        source.dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,bubbles:true,cancelable:true}));
        dest.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true}));
        dest.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));await waitUI();
      })()`);
      assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['move','fixture','/home/test','hello.txt','/home/test/folder'])));
      await run(`(async()=>{action('下载 folder').click();await waitUI();action('删除 hello.txt').click();await waitUI();})()`);
      assert.ok(calls.some(c=>c[0]==='download'&&c[3]==='folder'));
      assert.ok(calls.some(c=>c[0]==='remove'&&c[3]==='hello.txt'));
      await run(`(async()=>{
        const b=action('拖出 hello.txt');b.dispatchEvent(new PointerEvent('pointerdown',{button:0}));await waitUI();
        b.dispatchEvent(new DragEvent('dragstart',{dataTransfer:new DataTransfer(),bubbles:true,cancelable:true}));await waitUI();
      })()`);
      assert.ok(calls.some(c=>c[0]==='native-drag'&&c[2]==='opaque-drag-token'));
      await run(`(async()=>{
        const dt=new DataTransfer();dt.items.add(new File(['abc'],'local.txt'));
        q('fileRows').rows[0].dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));await waitUI();
      })()`);
      // Synthetic browser File objects intentionally have no filesystem path.
      assert.match(await run("q('notice').textContent"),/系统文件管理器/);
      await run(`message('单击文件夹进入 · 双击名称改名 · 文件夹支持递归上传下载',false)`);
      const image=await win.webContents.capturePage();
      fs.writeFileSync(require('node:path').join(require('node:os').tmpdir(),'clouddock-sftp-ui.png'),image.toPNG());
      console.log('SFTP renderer smoke passed: navigation, double-click rename, conflicts, move/drop, download, delete, drag bridge, synthetic upload rejection.');
      clearTimeout(timer);app.exit(0);
    }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
  });
});
require('../main.cjs');

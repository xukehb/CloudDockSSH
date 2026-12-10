'use strict';
// Isolated UI/IPC regression with a loopback model API and stubbed OS approvals.
// Does not use real API keys, real SSH servers, or the user's preference directory.
const electron=require('electron');
const {app,dialog,safeStorage}=electron;
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const http=require('node:http');
const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(join(tmpdir(),'clouddock-ai-smoke-'));
app.setPath('userData',dir);
// Avoid real Keychain access in automated tests; production uses Electron safeStorage.
safeStorage.isEncryptionAvailable=()=>true;
if(process.platform==='linux')safeStorage.getSelectedStorageBackend=()=> 'gnome_libsecret';
safeStorage.encryptString=value=>Buffer.from('fixture:'+value.split('').reverse().join(''));
safeStorage.decryptString=value=>value.toString().slice(8).split('').reverse().join('');
let approve=true,requests=[],mode='add',dialogs=0;
dialog.showMessageBox=async(_win,options)=>{dialogs++;return {response:options.title==='批准 Agent 操作'?(approve?1:0):1};};
const server=http.createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const data=body?JSON.parse(body):null;requests.push({url:req.url,data,auth:req.headers.authorization});
  res.setHeader('content-type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture-model'},{id:'fixture-other'}]}));
  const system=data.messages[0].content,last=data.messages.at(-1).content;
  let content;
  if(system==='Reply briefly.')content='OK';
  else if(mode==='slow'){setTimeout(()=>{if(!res.destroyed)res.end(JSON.stringify({choices:[{message:{content:'late'}}]}));},3000);return;}
  else if(last.startsWith('应用执行结果'))content=JSON.stringify({type:'reply',text:'服务器配置已添加，可双击连接。'});
  else content=JSON.stringify({type:'add_server',reason:'根据用户任务添加测试配置',profile:{label:'AI 测试服务器',host:'test.invalid',username:'dev',port:2222,auth:'key'}});
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});
const timer=setTimeout(()=>{console.error('AI smoke timeout');app.exit(1);},25000);
app.on('will-quit',()=>{server.closeAllConnections();server.close();require('./cleanup-fixture.cjs')(dir);});
app.once('browser-window-created',(_e,win)=>{
  const errors=[];win.webContents.on('preload-error',(_e,_p,error)=>errors.push(error.message));
  win.webContents.once('did-finish-load',async()=>{
    const run=code=>win.webContents.executeJavaScript(code);
    try{
      const port=server.address().port;
      await run(`(async()=>{const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('condition not met');};window.aiWait=wait;
        q('openSettings').click();await wait(()=>q('aiSettingsDialog').open);
        if(q('aiProvider').options.length!==6)throw Error('missing presets');
        q('aiProvider').value='custom';q('aiProvider').dispatchEvent(new Event('change'));
        q('aiURL').value='http://127.0.0.1:${port}/v1';q('aiKey').value='fixture-secret';q('aiRules').value='测试规则：先检查，再操作';
        q('fetchAIModels').click();await wait(()=>q('aiSettingsStatus').textContent.includes('2 个模型'));
        if(q('aiModel').value!=='fixture-model')throw Error('model not selected');
        q('testAIModel').click();await wait(()=>q('aiSettingsStatus').textContent.includes('测试成功'));
        q('saveAISettings').click();await wait(()=>!q('aiSettingsDialog').open&&!q('saveAISettings').disabled);
        if(q('aiKey').value)throw Error('key echoed');
        q('openAI').click();q('aiTask').value='添加服务器 test.invalid 用户 dev 端口 2222，SSH 私钥认证';q('aiChatForm').requestSubmit();
        await wait(()=>!q('sendAI').disabled&&q('aiMessages').textContent.includes('配置已添加'));
      })()`);
      assert.deepEqual(errors,[]);
      assert.equal(dialogs,0,'default auto-approve should not open permission dialogs');
      assert.equal((await run('window.dock.profiles()')).length,1);
      assert.equal(fs.readFileSync(join(dir,'ai-settings.json'),'utf8').includes('fixture-secret'),false);
      assert.equal(await run("q('aiMessages').textContent.includes('fixture-secret')"),false);
      assert.ok(requests.some(r=>r.data?.messages[0]?.content.includes('测试规则：先检查')));
      const p=await run('window.dock.profiles()');await run(`window.dock.remove(${JSON.stringify(p[0].id)})`);
      approve=false;
      await run(`(async()=>{q('aiAutoApprove').checked=false;q('aiAutoApprove').dispatchEvent(new Event('change'));q('aiTask').value='再添加服务器';q('aiChatForm').requestSubmit();await aiWait(()=>!q('sendAI').disabled&&q('aiMessages').textContent.includes('操作已拒绝'));})()`);
      assert.equal((await run('window.dock.profiles()')).length,0);
      assert.ok(dialogs>0,'manual approval mode should prompt and enforce rejection');
      await run("q('aiAutoApprove').checked=true;q('aiAutoApprove').dispatchEvent(new Event('change'))");
      mode='slow';
      await run(`(async()=>{q('aiTask').value='停止测试';q('aiChatForm').requestSubmit();await aiWait(()=>q('aiRunStatus').textContent.includes('思考'));q('stopAI').click();await aiWait(()=>!q('sendAI').disabled);})()`);
      assert.equal((await run('window.dock.profiles()')).length,0);
      for(const size of [[1250,800],[930,620]]){
        win.setSize(...size);await new Promise(r=>setTimeout(r,100));
        assert.equal(await run(`(()=>{const a=q('openSettings').getBoundingClientRect(),p=q('aiPanel').getBoundingClientRect();return a.bottom<innerHeight-42&&p.right<=innerWidth&&document.documentElement.scrollWidth===innerWidth;})()`),true);
      }
      win.setSize(1250,800);
      await run("q('clearAIChat').click()");await new Promise(r=>setTimeout(r,80));
      win.show();await new Promise(r=>setTimeout(r,150));
      if(process.env.CLOUDDOCK_AI_PREVIEW)fs.writeFileSync(process.env.CLOUDDOCK_AI_PREVIEW,(await win.webContents.capturePage()).toPNG());
      await run("q('aiConfigure').click();aiWait(()=>q('aiSettingsDialog').open)");
      if(process.env.CLOUDDOCK_AI_SETTINGS_PREVIEW)fs.writeFileSync(process.env.CLOUDDOCK_AI_SETTINGS_PREVIEW,(await win.webContents.capturePage()).toPNG());
      assert.ok(requests.every(r=>r.auth==='Bearer fixture-secret'));
      console.log('AI UI/IPC smoke passed: presets, model list, chat test, save without key echo, agent add, denied action, stop, minimum-size layout, settings reopen');
      clearTimeout(timer);app.quit();setTimeout(()=>app.exit(0),1000);
    }catch(e){console.error(e);clearTimeout(timer);app.exit(1);}
  });
});
server.listen(0,'127.0.0.1',()=>require('../main.cjs'));

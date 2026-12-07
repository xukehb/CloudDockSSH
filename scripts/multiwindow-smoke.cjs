'use strict';
// Real app windows against two loopback SSH/SFTP servers. No actual user profiles.
const {app,BrowserWindow}=require('electron');
const {generateKeyPairSync}=require('node:crypto');
const {mkdtempSync,readFileSync,writeFileSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {Server,utils}=require('ssh2');
const {fingerprint,hostId}=require('../core.cjs');
const dir=mkdtempSync(join(tmpdir(),'clouddock-multi-'));
app.setPath('userData',dir);
const pass='test-only-password';
const {STATUS_CODE:C}=utils.sftp;
const servers=[], peers=[];
const paused=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(check){
  for(let i=0;i<80;i++){const value=await check();if(value)return value;await paused(35);}
  throw Error('Timed out waiting for expected UI state');
}
async function fixture(label,id){
  // ssh2 reads OpenSSH ED25519 keys, but a PEM RSA key is portable across backends.
  const key=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{format:'pem',type:'pkcs1'},publicKeyEncoding:{format:'pem',type:'pkcs1'}}).privateKey;
  const server=new Server({hostKeys:[key]},conn=>{
    peers.push(conn);
    conn.on('error',()=>{});
    conn.on('authentication',ctx=>ctx.username==='test'&&ctx.method==='password'&&ctx.password===pass?ctx.accept():ctx.reject(['password']));
    conn.on('ready',()=>conn.on('session',accept=>{
      const session=accept();
      session.on('pty',approve=>approve());
      session.on('shell',approve=>{
        const terminal=approve();
        terminal.write('terminal-'+id+'\r\n');
        terminal.on('data',d=>terminal.write(d));
      });
      session.on('sftp',approve=>{
        const sftp=approve(), expected='/'+id;
        let sent=false;
        const attrs={mode:0o100644,size:12,uid:0,gid:0,atime:1,mtime:1};
        sftp.on('REALPATH',(n)=>sftp.name(n,[{filename:expected,attrs:{...attrs,mode:0o40755}}]));
        sftp.on('OPENDIR',(n,p)=>{sent=false;p===expected?sftp.handle(n,Buffer.from([1])):sftp.status(n,C.NO_SUCH_FILE);});
        sftp.on('READDIR',(n)=>{if(sent)return sftp.status(n,C.EOF);sent=true;sftp.name(n,[{filename:id+'.txt',attrs}]);});
        sftp.on('CLOSE',n=>sftp.status(n,C.OK));
      });
    }));
  });
  servers.push(server);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const p={id,label,host:'127.0.0.1',port:server.address().port,username:'test',auth:'password'};
  return {p,fp:fingerprint(utils.parseKey(key).getPublicSSH())};
}
const inspect=win=>win.webContents.executeJavaScript(`({
  status:document.getElementById('status').textContent,
  dir:document.getElementById('path').value,
  files:document.getElementById('fileRows').textContent,
  terminal:document.getElementById('terminal').textContent,
  sessionId:session?.id
})`);
async function connect(win) {
  await win.webContents.executeJavaScript(`document.getElementById('secret').value=${JSON.stringify(pass)};
    document.getElementById('connect').click();true`);
}
async function test(){
  const [a,b,recovered]=await Promise.all([fixture('Local Alpha','alpha'),fixture('Local Bravo','bravo'),fixture('Recovered','recovered')]);
  writeFileSync(join(dir,'profiles.json'),JSON.stringify({
    profiles:[a.p,b.p],hosts:{[hostId(a.p)]:a.fp,[hostId(b.p)]:b.fp,[hostId(recovered.p)]:recovered.fp}
  }));
  // Only test credentials are used. Swap the OS provider in this isolated test process.
  const path=require.resolve('../credential-vault.cjs');
  const real=require(path);
  const {storage}=require('./vault-fixture.cjs');
  require.cache[path].exports={createVault:()=>real.createVault(storage,'darwin')};
  require('../main.cjs');
  const manager=await wait(()=>BrowserWindow.getAllWindows()[0]);
  await wait(()=>manager.webContents.executeJavaScript("document.querySelector('[data-id=alpha]')?.textContent"));
  await manager.webContents.executeJavaScript("document.querySelector('[data-id=alpha]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  const w1=await wait(()=>BrowserWindow.getAllWindows().find(w=>w.id!==manager.id));
  await wait(()=>w1.webContents.executeJavaScript("document.querySelector('#config [name=label]')?.value==='Local Alpha' && document.getElementById('configEditor')?.open"));
  await manager.webContents.executeJavaScript("document.querySelector('[data-id=bravo] + .server-window').click()");
  const w2=await wait(()=>BrowserWindow.getAllWindows().find(w=>![manager.id,w1.id].includes(w.id)));
  await wait(()=>w2.webContents.executeJavaScript("document.querySelector('#config [name=label]')?.value==='Local Bravo' && document.getElementById('configEditor')?.open"));
  await Promise.all([connect(w1),connect(w2)]);
  const av=await wait(async()=>{const v=await inspect(w1);return v.files.includes('alpha.txt')&&v.terminal.includes('terminal-alpha')?v:null;});
  const bv=await wait(async()=>{const v=await inspect(w2);return v.files.includes('bravo.txt')&&v.terminal.includes('terminal-bravo')?v:null;});
  assert.equal(av.dir,'/alpha');
  assert.equal(bv.dir,'/bravo');
  assert.notEqual(av.sessionId,bv.sessionId);
  assert.ok(!av.terminal.includes('terminal-bravo')&&!bv.terminal.includes('terminal-alpha'));
  assert.ok(await w2.webContents.executeJavaScript(`window.dock.list(${JSON.stringify(av.sessionId)},'.').then(()=>false,()=>true)`));
  w1.close();
  assert.ok(await w2.webContents.executeJavaScript("window.dock.list(session.id,'.').then(x=>x.files[0].name==='bravo.txt')"));
  // Saving in one window refreshes the list on another without touching its credentials.
  await w2.webContents.executeJavaScript("window.dock.newWindow()");
  const w3=await wait(()=>BrowserWindow.getAllWindows().find(w=>![manager.id,w2.id].includes(w.id)));
  await wait(()=>w3.webContents.executeJavaScript("document.querySelector('[data-id=bravo]')?.textContent"));
  await w3.webContents.executeJavaScript(`window.dock.save({host:'localhost',port:22,username:'tester',label:'Local Charlie'})`);
  await wait(()=>w2.webContents.executeJavaScript("document.getElementById('profiles').textContent.includes('Local Charlie')"));
  const prefill=await w3.webContents.executeJavaScript(`document.querySelector('.recent-server').click();
    ({host:document.querySelector('#config [name=host]').value,
      port:document.querySelector('#config [name=port]').value,
      username:document.querySelector('#config [name=username]').value})`);
  assert.deepEqual(prefill,{host:'127.0.0.1',port:String(recovered.p.port),username:''});
  await w3.webContents.executeJavaScript("document.querySelector('#config [name=username]').value='test';document.querySelector('#config [name=label]').value='Recovered';");
  const peerCount=peers.length;
  await w3.webContents.executeJavaScript("document.getElementById('rememberCredential').checked=true;"+
    "document.getElementById('secret').value="+JSON.stringify(pass)+";document.getElementById('save').click();");
  await wait(()=>w3.webContents.executeJavaScript("!document.getElementById('configEditor').open"));
  assert.equal((await inspect(w3)).status,'未连接');
  assert.equal(peers.length,peerCount,'saving credentials must not touch the SSH server');
  await wait(()=>w2.webContents.executeJavaScript("document.getElementById('profiles').textContent.includes('Recovered') && document.getElementById('recentBox').hidden"));
  const records=await w3.webContents.executeJavaScript("window.dock.profiles()");
  const saved=records.find(p=>p.label==='Recovered');
  assert.equal(saved.port,recovered.p.port);
  assert.deepEqual(Object.keys(saved).sort(),['auth','host','id','label','port','remembered','username']);
  assert.equal(saved.remembered,true);
  const disk=readFileSync(join(dir,'profiles.json'),'utf8');
  assert.ok(!disk.includes(pass));
  assert.ok(JSON.parse(disk).credentials[saved.id]);
  assert.ok(!JSON.stringify(records).includes(JSON.parse(disk).credentials[saved.id]));
  // Double-click the profile from a different window; it should connect without new input.
  await w2.webContents.executeJavaScript(`document.querySelector('[data-id="${saved.id}"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
  const w4=await wait(()=>BrowserWindow.getAllWindows().find(w=>![manager.id,w2.id,w3.id].includes(w.id)));
  await wait(async()=>{const v=await inspect(w4);return v.files.includes('recovered.txt')&&v.terminal.includes('terminal-recovered');});
  assert.equal(await w4.webContents.executeJavaScript("document.getElementById('secret').value"),'');
  await w4.webContents.executeJavaScript(`window.dock.forgetCredential(${JSON.stringify(saved.id)})`);
  assert.ok(!JSON.parse(readFileSync(join(dir,'profiles.json'),'utf8')).credentials[saved.id]);
}
const timeout=setTimeout(()=>{console.error('Multiwindow timed out');app.exit(1);},20000);
test().then(()=>{
  console.log('Multiwindow passed: two SSH/PTYS and SFTP sessions; isolated cross-window IPC; close isolation; recent-host prefill; auto-save; live profile sync; offline encrypted save/forget and passwordless double-click');
  clearTimeout(timeout);app.quit();
},e=>{console.error(e);clearTimeout(timeout);app.exit(1);});
app.on('will-quit',()=>{for(const peer of peers)peer.end();for(const s of servers)s.close();rmSync(dir,{recursive:true,force:true});});

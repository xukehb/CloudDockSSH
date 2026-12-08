'use strict';
const {app,BrowserWindow,dialog,ipcMain,Menu,safeStorage,nativeImage} = require('electron');
const fsp=require('node:fs/promises');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Client,profile,hostId,bindClient,call,leaf,directory,listing,upload,download,uploadTree,downloadTree,removeTree,moveRemote}=require('./core.cjs');
const UI=path.join(__dirname,'index.html');
const windows=new Map();
const dragDirectories=new Set();
const dragItems=new Map();
app.on('will-quit',()=>{for(const dir of dragDirectories){try{fs.rmSync(dir,{recursive:true,force:true});}catch{/* Windows may still hold an OS drag handle; never block application exit. */}}});
const vault=require('./credential-vault.cjs').createVault(safeStorage);
let state={profiles:[], hosts:{}, credentials:{}};
const credentialRecord=id=>Object.hasOwn(state.credentials,id)?state.credentials[id]:null;
const publicProfile=p=>({...p,remembered:!!credentialRecord(p.id)});
const publicProfiles=()=>state.profiles.map(publicProfile);

function persist() {
  const dst=path.join(app.getPath('userData'),'profiles.json');
  fs.mkdirSync(path.dirname(dst),{mode:0o700,recursive:true});
  const tmp=dst+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,dst);
  } finally { fs.rmSync(tmp,{force:true}); }
}
function load() {
  try {
    const data=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'profiles.json'),'utf8'));
    if(!Array.isArray(data.profiles)|| !data.hosts || typeof data.hosts!=='object') throw Error('配置文件格式无效。');
    state={profiles:data.profiles,hosts:data.hosts,
      credentials:data.credentials&&typeof data.credentials==='object'&&!Array.isArray(data.credentials)?data.credentials:{}};
  } catch(e) { if(e.code!=='ENOENT') throw e; }
}
const emit=(context,event,...data)=>{
  if(!context.win.isDestroyed()) context.win.webContents.send(event,...data);
};
function recentHosts(){
  const hosts=[];
  for(const key of Object.keys(state.hosts).reverse()){
    try{
      const [host,port]=JSON.parse(key);
      const p=profile({host,port,username:'placeholder'});
      if(hostId(p)!==key || state.profiles.some(x=>x.host===p.host&&x.port===p.port)) continue;
      hosts.push({host:p.host,port:p.port});
    }catch{}
  }
  return hosts;
}
function publishProfiles(){
  const recent=recentHosts();
  for(const context of windows.values()) emit(context,'config:changed',publicProfiles(),recent);
}
function close(context,s,message='已断开连接') {
  if(!s || context.sessions.get(s.id)!==s) return;
  context.sessions.delete(s.id);
  for(const [token,item]of dragItems)if(item.owner===context.win.webContents.id&&item.id===s.id)dragItems.delete(token);
  s.client.end();
  emit(context,'session:status',{id:s.id,connected:false,message});
}
const getSession=(context,id)=>{
  const session=context.sessions.get(id);
  if(!session?.ready) throw Error('当前会话已断开。');
  return session;
};
const getSftp=(context,id)=>{
  const s=getSession(context,id);
  if(!s.sftp) throw Error('服务器未提供 SFTP。');
  return s.sftp;
};
function createWindow(profileId, autoConnect=false){
  const nativeTitlebar=process.platform==='darwin'
    ? {titleBarStyle:'hidden',trafficLightPosition:{x:16,y:26}} : {};
  const win=new BrowserWindow({width:1250,height:800,minWidth:930,minHeight:620,backgroundColor:'#0f172a',icon:path.join(__dirname,'assets','clouddock-icon.png'),
    ...nativeTitlebar,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
  const key=win.webContents.id;
  const context={win,profileId,autoConnect,sessions:new Map(),permittedFiles:new Map()};
  windows.set(key,context);
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false));
  win.on('closed',()=>{
    context.aiRun?.abort();
    windows.delete(key);
    for(const session of context.sessions.values())close(context,session);
    context.permittedFiles.clear();
  });
  win.loadFile(UI);
  return win;
}
function register(name,fn){
  ipcMain.handle(name,async (e,...args)=>{
    const context=windows.get(e.sender.id);
    if(!context || e.sender!==context.win.webContents || e.senderFrame!==e.sender.mainFrame) throw Error('不允许此请求。');
    return await fn(context,...args);
  });
}
register('window:new',(_context,profileId,autoConnect)=>{
  if(profileId!=null && !state.profiles.some(x=>x.id===profileId)) throw Error('这台服务器已不在列表中。');
  createWindow(profileId,autoConnect===true);
});
register('window:profile',context=>{
  const p=state.profiles.find(p=>p.id===context.profileId);
  return p?{...publicProfile(p),autoConnect:context.autoConnect}:null;
});
register('config:list',()=>publicProfiles());
register('config:security',()=>require('./secure-storage.cjs').storageStatus(safeStorage));
register('config:recent',()=>recentHosts());
function storeProfile(input,{reuse=false,credential}={}){
  const normalized=profile(input);
  const existing=state.profiles.find(x=>x.id===input.id);
  if(reuse){
    const same=state.profiles.find(x=>x.host===normalized.host&&x.port===normalized.port&&
      x.username===normalized.username&&x.auth===normalized.auth);
    if(same)return same;
  }
  const p={...normalized,id:!reuse&&existing?existing.id:randomUUID()};
  // Encrypt before editing state. A denied Keychain prompt must not partly save the form.
  let blob;
  if(credential){
    try{blob=vault.seal(p,credential);}
    catch{throw Error('无法安全保存认证信息。请解锁系统安全存储，或取消勾选后只保存配置。');}
  }
  const old=state.profiles, oldCredentials=state.credentials;
  state.profiles=[...old.filter(x=>x.id!==p.id),p].sort((a,b)=>a.label.localeCompare(b.label));
  if(existing&&existing.id===p.id&&vault.scope(existing)!==vault.scope(p)){
    state.credentials={...state.credentials};delete state.credentials[p.id];
  }
  if(blob)state.credentials={...state.credentials,[p.id]:blob};
  try{persist();}catch(e){state.profiles=old;state.credentials=oldCredentials;throw e;}
  publishProfiles();
  return p;
}
register('config:save',(context,input,options)=>{
  let credential;
  if(options?.remember===true){
    if(input?.auth==='key'&&options.keyToken){
      const keyPath=context.permittedFiles.get(options.keyToken);
      if(!keyPath)throw Error('请重新选择本机私钥。');
      credential={keyPath,secret:typeof options.secret==='string'?options.secret:''};
    }else if(input?.auth==='password'&&typeof options.secret==='string'&&options.secret){
      credential={secret:options.secret};
    }else if(input?.auth==='key'&&options.secret){
      throw Error('要更新私钥口令，请同时重新选择本机私钥。');
    }
  }
  return publicProfile(storeProfile(input,{credential}));
});
function forgetCredential(id){
  if(!credentialRecord(id))return;
  const old=state.credentials;
  state.credentials={...old};delete state.credentials[id];
  try{persist();}catch(e){state.credentials=old;throw e;}
  publishProfiles();
}
register('config:forget',(_context,id)=>forgetCredential(id));
register('config:delete',(_context,id)=>{
  const old=state.profiles, oldCredentials=state.credentials;
  state.profiles=old.filter(x=>x.id!==id);
  state.credentials={...oldCredentials};delete state.credentials[id];
  try{persist();}catch(e){state.profiles=old;state.credentials=oldCredentials;throw e;}
  publishProfiles();
  return publicProfiles();
});
register('key:pick',async({win,permittedFiles})=>{
  const selected=await dialog.showOpenDialog(win,{title:'选择本机 SSH 私钥',properties:['openFile','showHiddenFiles']});
  if(selected.canceled) return null;
  const file=selected.filePaths[0];
  permittedFiles.clear();
  const token=randomUUID();
  permittedFiles.set(token,file);
  return {token,name:path.basename(file)};
});
async function connect(context,input,secret,token,size,savedAuth){
  const {win,permittedFiles}=context;
  const p=profile(input), client=new Client(), id=randomUUID();
  if(win.isDestroyed())throw Error('窗口已关闭。');
  const s={id,client,profile:p,ready:false,sftp:null,shell:null};
  context.sessions.set(id,s);
  const phase=message=>emit(context,'connection:phase',{id,tabId:size?.tabId,message});
  phase('正在准备认证信息…');
  let privateKey,keyPath;
  try {
    let auth;
    if(p.auth==='key'){
      keyPath=savedAuth?savedAuth.keyPath:permittedFiles.get(token);
      if(!keyPath) throw Error('请先选择本机私钥文件。');
      const fd=await fsp.open(keyPath,'r').catch(e=>{
        if(e.code==='ENOENT')throw Error('找不到本机私钥，请重新选择文件。');
        throw e;
      });
      try{
        const st=await fd.stat();
        if(!st.isFile() || st.size>1024*1024) throw Error('私钥文件无效或过大。');
        privateKey=await fd.readFile();
      }finally{await fd.close();}
      auth={privateKey,passphrase:typeof secret==='string' && secret ? secret : undefined};
    } else {
      if(typeof secret!=='string' || secret.length>8192) throw Error('请输入有效密码。');
      auth={password:secret};
    }
    const key=hostId(p);
    client.on('close',()=>close(context,s,'连接已结束'));
    client.on('error',()=>{if(s.ready) close(context,s,'连接异常中断');});
    if(context.sessions.get(id)!==s) throw Error('连接已取消。');
    phase('正在协商 SSH 并验证身份…');
    await bindClient(client,p,auth,async fp=>{
      const known=state.hosts[key];
      if(known===fp) return true;
      if(known) throw Error('服务器主机密钥已变化，连接已阻止。请先向管理员核实新指纹。');
      if(context.sessions.get(id)!==s) return false;
      phase('请核对服务器主机指纹…');
      const result=await dialog.showMessageBox(win,{type:'warning',title:'核验服务器身份',
        message:`首次连接 ${p.host}:${p.port}`,detail:`${fp}\n\n请与服务商或管理员提供的主机指纹核对。只有一致才继续；不要把用户私钥指纹当成服务器指纹。`,
        buttons:['取消','指纹一致，信任'],defaultId:0,cancelId:0,noLink:true});
      if(context.sessions.get(id)!==s || result.response!==1) return false;
      // Another window may have trusted this host while this dialog was open.
      if(state.hosts[key] && state.hosts[key]!==fp) throw Error('另一窗口已确认了不同的服务器指纹，连接已阻止。');
      if(state.hosts[key]===fp)return true;
      state.hosts[key]=fp;
      try{persist();}catch(e){delete state.hosts[key];throw e;}
      publishProfiles();
      return true;
    });
    privateKey?.fill(0);
    phase('正在打开终端与远程文件…');
    const open=action=>new Promise((resolve,reject)=>{
      const onClose=()=>reject(Error('连接已关闭。'));
      client.once('close',onClose);
      action((err,value)=>{client.removeListener('close',onClose);err?reject(err):resolve(value);});
    });
    const dimensions={term:'xterm-256color',cols:Math.max(2,Math.min(500,Number(size?.cols)||80)),
      rows:Math.max(2,Math.min(250,Number(size?.rows)||24))};
    const [shell,sftp]=await Promise.allSettled([
      open(cb=>client.shell(dimensions,cb)),open(cb=>client.sftp(cb))
    ]);
    if(context.sessions.get(id)!==s) throw Error('连接已关闭。');
    if(shell.status==='fulfilled'){
      s.shell=shell.value;
      let pending=0;
      const write=chunk=>{
        if(context.sessions.get(id)!==s) return;
        pending+=chunk.length;
        emit(context,'terminal:chunk',{id,chunk,tabId:size?.tabId});
        if(pending>512*1024) s.shell.pause();
      };
      s.ack=bytes=>{pending=Math.max(0,pending-bytes); if(pending<128*1024) s.shell?.resume();};
      s.shell.on('data',write);
      s.shell.stderr.on('data',write);
      s.shell.on('error',()=>emit(context,'terminal:ended',{id}));
      s.shell.on('close',()=>{s.shell=null;emit(context,'terminal:ended',{id});});
    }
    if(sftp.status==='fulfilled'){
      s.sftp=sftp.value;
      s.sftp.on('error',()=>{s.sftp=null;});
      s.sftp.on('close',()=>{s.sftp=null;});
    }
    if(!s.shell && !s.sftp) throw Error('身份验证成功，但服务器没有开放终端或 SFTP。');
    s.ready=true;phase('安全连接已建立');
    let savedProfile,profileSaveFailed=false,credentialSaveFailed=false;
    const remember=!savedAuth&&size?.rememberCredential===true;
    if(size?.saveProfile===true||remember){
      try{savedProfile=storeProfile(p,{reuse:true});}
      catch{profileSaveFailed=true;}
    }
    if(remember&&savedProfile){
      const old=state.credentials;
      try{
        const blob=vault.seal(savedProfile,{secret:typeof secret==='string'?secret:'',keyPath});
        state.credentials={...old,[savedProfile.id]:blob};
        persist();
        publishProfiles();
      }catch{state.credentials=old;credentialSaveFailed=true;}
    }
    return {id,shell:!!s.shell,sftp:!!s.sftp,savedProfile:savedProfile&&publicProfile(savedProfile),profileSaveFailed,credentialSaveFailed};
  }catch(e){close(context,s,'连接未建立');throw e;}
  finally{privateKey?.fill(0);}
}
register('session:connect',(context,input,secret,token,size)=>connect(context,input,secret,token,size));
register('session:connect-saved',(context,id,size)=>{
  const p=state.profiles.find(x=>x.id===id);
  if(!p||!credentialRecord(p.id))throw Error('请先连接一次并勾选「记住认证信息」。');
  let auth;
  try{auth=vault.open(p,credentialRecord(p.id));}
  catch{throw Error('无法从系统安全存储解锁认证信息，请手动连接；已保存的加密记录没有删除。');}
  return connect(context,p,auth.secret,null,size,auth);
});
register('session:disconnect',(context,id)=>close(context,context.sessions.get(id)));
register('terminal:input',(context,id,value)=>{
  const s=getSession(context,id);
  if(typeof value==='string' && value.length<=256*1024) s.shell?.write(value);
});
register('terminal:resize',(context,id,rows,cols)=>{
  const s=getSession(context,id);
  if(Number.isInteger(rows)&&Number.isInteger(cols)&&rows>=2&&rows<=250&&cols>=2&&cols<=500)
    s.shell?.setWindow(rows,cols,0,0);
});
register('terminal:ack',({sessions},id,n)=>{
  if(Number.isInteger(n) && n>0) sessions.get(id)?.ack?.(n);
});
register('sftp:list',(context,id,dir)=>listing(getSftp(context,id),dir));
register('sftp:mkdir',(context,id,dir,name)=>call(getSftp(context,id),'mkdir',path.posix.join(directory(dir),leaf(name)),{mode:0o755}));
async function uploadMany(context,id,dir,files){
  const sftp=getSftp(context,id);
  if(!Array.isArray(files)||files.length>100) throw Error('每次请选择不超过 100 个文件。');
  const results=[];
  for(const file of files){
    if(!context.sessions.get(id)?.ready) throw Error('连接已中断，剩余文件未上传。');
    const name=path.basename(file);
    try {
      const result=await uploadTree(sftp,file,dir,(_name,bytes,total)=>emit(context,'sftp:progress',{id,name,bytes,total}));
      results.push({...result,ok:true});
    } catch(e){results.push({name,ok:false,error:String(e.message||e)});}
  }
  return results;
}
register('sftp:upload-pick',async(context,id,dir)=>{
  getSftp(context,id);
  const x=await dialog.showOpenDialog(context.win,{title:'选择要上传的文件',properties:['openFile','openDirectory','multiSelections','showHiddenFiles']});
  return x.canceled?[]:uploadMany(context,id,dir,x.filePaths);
});
register('sftp:upload-drop',(context,id,dir,files)=>uploadMany(context,id,dir,files));
register('sftp:rename',(context,id,dir,name,newName)=>moveRemote(getSftp(context,id),dir,name,dir,newName));
register('sftp:move',(context,id,dir,name,destDir)=>moveRemote(getSftp(context,id),dir,name,destDir));
register('sftp:remove',async(context,id,dir,name)=>{
  const remote=path.posix.join(directory(dir),leaf(name));
  getSftp(context,id);
  const answer=await dialog.showMessageBox(context.win,{type:'warning',title:'删除远程项目',
    message:'永久删除「'+name+'」？',detail:remote+'\n文件夹内的全部内容也会删除，无法撤销。',
    buttons:['取消','永久删除'],defaultId:0,cancelId:0,noLink:true});
  if(answer.response!==1)return false;
  await removeTree(getSftp(context,id),remote);
  return true;
});
register('sftp:download',async(context,id,dir,name)=>{
  const sftp=getSftp(context,id);
  const remote=path.posix.join(directory(dir),leaf(name));
  const stat=await call(sftp,'lstat',remote);
  let destination;
  if(stat.isDirectory()){
    const result=await dialog.showOpenDialog(context.win,{title:'选择文件夹下载位置',properties:['openDirectory','createDirectory']});
    if(result.canceled||!result.filePaths.length)return false;
    destination=path.join(result.filePaths[0],name);
  }else{
    const result=await dialog.showSaveDialog(context.win,{title:'下载远程文件',defaultPath:path.join(app.getPath('downloads'),name)});
    if(result.canceled||!result.filePath)return false;
    destination=result.filePath;
  }
  getSftp(context,id);
  // Refuse replacing any existing path, including directories and symlinks.
  try {await fsp.lstat(destination);throw Error('本地目标已存在，请选择其他名称或位置。');}
  catch(e){if(e.code!=='ENOENT')throw e;}
  const tmpDirectory=await fsp.mkdtemp(path.join(path.dirname(destination),'.clouddock-'));
  const temp=path.join(tmpDirectory,'download');
  try{
    await downloadTree(sftp,remote,temp);
    // Atomic no-clobber publication for files; mkdir reserves directory destinations.
    if(stat.isDirectory()){
      await fsp.mkdir(destination,{mode:0o700});
      try {for(const child of await fsp.readdir(temp))await fsp.cp(path.join(temp,child),path.join(destination,child),{recursive:true,errorOnExist:true,force:false});}
      catch(e){throw Error('本地文件夹下载未完成，部分内容保留在 '+destination+'：'+e.message);}
    }else await fsp.link(temp,destination);
    return true;
  }finally{await fsp.rm(tmpDirectory,{recursive:true,force:true});}
});
// Native OS dragging requires an actual local item. Stage privately before dragstart;
// only an opaque token crosses the bridge, never an arbitrary renderer-supplied path.
register('sftp:prepare-drag',async(context,id,dir,name)=>{
  const sftp=getSftp(context,id);
  const remote=path.posix.join(directory(dir),leaf(name));
  const stage=await fsp.mkdtemp(path.join(app.getPath('temp'),'clouddock-drag-'));
  dragDirectories.add(stage);
  try{
    const file=path.join(stage,name);
    await downloadTree(sftp,remote,file);
    getSftp(context,id);
    const token=randomUUID();
    dragItems.set(token,{owner:context.win.webContents.id,id,file});
    return token;
  }catch(e){await fsp.rm(stage,{recursive:true,force:true});dragDirectories.delete(stage);throw e;}
});
register('sftp:start-drag',(context,id,token)=>{
  getSftp(context,id);
  const item=dragItems.get(token);
  if(!item||item.owner!==context.win.webContents.id||item.id!==id)throw Error('下载缓存已失效，请重新拖动。');
  context.win.webContents.startDrag({file:item.file,icon:nativeImage.createFromPath(path.join(__dirname,'assets/clouddock-icon.png')).resize({width:32,height:32})});
});
require('./ai-main.cjs')({app,safeStorage,dialog,register,emit,windows,getSession,storeProfile});
if(!app.requestSingleInstanceLock())app.quit();
else app.whenReady().then(()=>{
  app.on('second-instance',()=>{
    const win=BrowserWindow.getFocusedWindow()??BrowserWindow.getAllWindows()[0];
    if(!win){createWindow();return;}
    if(win.isMinimized())win.restore();
    win.focus();
  });
  try {load();} catch(err){dialog.showErrorBox('无法读取连接配置',err.message);app.quit();return;}
  if(process.platform==='darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'appMenu'},
    {label:'文件',submenu:[{label:'新建连接窗口',accelerator:'CmdOrCtrl+N',click:()=>createWindow()},{role:'close'}]},
    {role:'editMenu'},{role:'windowMenu'}]));
  createWindow();
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length) createWindow();});
});
// Closing the final client window exits on macOS too; other windows stay independent.
app.on('window-all-closed',()=>app.quit());

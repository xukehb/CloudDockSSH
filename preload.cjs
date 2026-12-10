'use strict';
const {contextBridge,ipcRenderer,webUtils}=require('electron');
const invoke=(name)=>(...args)=>ipcRenderer.invoke(name,...args);
const subscribe=(channel)=>(onData)=>{ipcRenderer.on(channel,(_event,...payload)=>onData(...payload));};
contextBridge.exposeInMainWorld('dock',{
  aiSettings:invoke('ai:settings'),aiSave:invoke('ai:save'),aiDeleteKey:invoke('ai:delete-key'),aiModels:invoke('ai:models'),aiTest:invoke('ai:test'),
  aiSetAutoApprove:invoke('ai:auto-approve'),
  aiHistory:invoke('ai:history'),aiHistoryClear:invoke('ai:history-clear'),aiSend:invoke('ai:send'),aiStop:invoke('ai:stop'),aiClear:invoke('ai:clear'),onAI:subscribe('ai:event'),
  macTitlebar:process.platform==='darwin',platform:process.platform,security:invoke('config:security'),
  newWindow:invoke('window:new'),initialProfile:invoke('window:profile'),forgetCredential:invoke('config:forget'),
  onProfilesChanged:subscribe('config:changed'),
  profiles:invoke('config:list'),recentHosts:invoke('config:recent'),save:invoke('config:save'),remove:invoke('config:delete'),
  key:invoke('key:pick'),connect:invoke('session:connect'),connectSaved:invoke('session:connect-saved'),disconnect:invoke('session:disconnect'),
  input:invoke('terminal:input'),resize:invoke('terminal:resize'),ack:invoke('terminal:ack'),
  list:invoke('sftp:list'),mkdir:invoke('sftp:mkdir'),pickUpload:invoke('sftp:upload-pick'),
  download:invoke('sftp:download'),rename:invoke('sftp:rename'),move:invoke('sftp:move'),removeRemote:invoke('sftp:remove'),
  prepareDrag:invoke('sftp:prepare-drag'),startDrag:invoke('sftp:start-drag'),
  dropUpload:(id,dir,files)=>{
    const paths=files.map(file=>webUtils.getPathForFile(file));
    if(paths.some(p=>!p)) throw Error('请从系统文件管理器拖入本机文件。');
    return ipcRenderer.invoke('sftp:upload-drop',id,dir,paths);
  },
  onData:subscribe('terminal:chunk'),onStatus:subscribe('session:status'),
  onExit:subscribe('terminal:ended'),onProgress:subscribe('sftp:progress'),onConnectionPhase:subscribe('connection:phase')
});

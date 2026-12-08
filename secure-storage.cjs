'use strict';
function storageStatus(storage,platform=process.platform){
  const provider=platform==='darwin'?'macOS 钥匙串':platform==='win32'?'Windows DPAPI':'Linux 密钥环（Secret Service / KWallet）';
  let available=false,backend='';
  try{available=['darwin','win32','linux'].includes(platform)&&storage.isEncryptionAvailable();if(platform==='linux')backend=storage.getSelectedStorageBackend?.()||'unknown';}catch{}
  if(platform==='linux'&&(!backend||['basic_text','unknown'].includes(backend)))available=false;
  return {available,provider,backend,message:available?provider+'可用':provider+'不可用或已锁定。未保存明文凭据。'+(platform==='linux'?'请安装并解锁 GNOME Keyring / KWallet，再重启程序。':'请确认系统安全存储可用。')};
}
function requireStorage(storage,platform=process.platform){const status=storageStatus(storage,platform);if(!status.available)throw Error(status.message);return status;}
module.exports={storageStatus,requireStorage};

'use strict';
const {Client} = require('ssh2');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const {pipeline} = require('node:stream/promises');
const {posix, basename} = require('node:path');
const {isIP} = require('node:net');

function profile(input) {
  const clean = (x, n) => typeof x === 'string' ? x.trim().slice(0, n) : '';
  let host = clean(input?.host, 253).toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1,-1);
  const username = clean(input?.username, 128);
  const port = Number(input?.port === '' || input?.port == null ? 22 : input.port);
  if (!host || (!isIP(host) && !/^[a-z0-9_][a-z0-9._-]*$/i.test(host))) throw Error('请输入主机名或 IP，不要带协议。');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口必须在 1 至 65535 之间。');
  if (!username || /[\x00-\x1f\x7f]/.test(username)) throw Error('请输入有效的 SSH 用户名。');
  const auth = input?.auth === 'key' ? 'key' : 'password';
  return {host, port, username, auth, label:clean(input?.label,80)||host};
}
const fingerprint = key => 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/,'');
const hostId = ({host,port}) => JSON.stringify([host,port]);

function bindClient(client, p, auth, approve, readyTimeout=60000) {
  let verificationError;
  return new Promise((resolve,reject) => {
    client.on('error', err => reject(verificationError || err));
    client.once('close', () => reject(verificationError || Error('连接已关闭。')));
    client.once('ready', resolve);
    client.connect({
      host:p.host, port:p.port, username:p.username, ...auth,
      readyTimeout, keepaliveInterval:15000, keepaliveCountMax:3,
      hostVerifier(key, callback) {
        Promise.resolve().then(() => approve(fingerprint(key))).then(
          ok => callback(ok === true),
          err => { verificationError=err; callback(false); }
        );
      }
    });
  });
}
const call = (obj, method, ...args) => new Promise((resolve,reject) =>
  obj[method](...args, (err,value) => err ? reject(err) : resolve(value))
);

function leaf(name) {
  if (typeof name !== 'string'|| !name || name==='.' || name==='..' || /[\/\0]/.test(name) || Buffer.byteLength(name)>255)
    throw Error('文件名无效。');
  return name;
}
function directory(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\0') || value.length>4096)
    throw Error('请输入有效的远程绝对路径。');
  return posix.normalize(value);
}
async function listing(sftp, dir) {
  const current = await call(sftp,'realpath', dir==='.' ? '.' : directory(dir));
  const entries = await call(sftp,'readdir', current);
  const files = entries.filter(e => e.filename !== '.' && e.filename !== '..').map(e => ({
    name:e.filename, kind:e.attrs.isDirectory() ? 'dir' : e.attrs.isFile() ? 'file' : e.attrs.isSymbolicLink() ? 'link' : 'other',
    size:e.attrs.size, mtime:e.attrs.mtime
  }));
  files.sort((a,b) => Number(b.kind==='dir') - Number(a.kind==='dir') || a.name.localeCompare(b.name));
  return {current,files};
}
async function upload(sftp, local, dir, progress) {
  const name=leaf(basename(local)), remote=posix.join(directory(dir),name);
  // Open the file once; do not follow a dropped symlink.
  const source=await fsp.open(local, fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  let handle;
  let created=false;
  try {
    const stat=await source.stat();
    if (!stat.isFile()) throw Error('仅支持上传普通文件，不支持文件夹或符号链接。');
    handle=await call(sftp,'open', remote,'wx',0o644);
    created=true;
    let offset=0;
    for await (const chunk of source.createReadStream({autoClose:false,highWaterMark:32768})) {
      await call(sftp,'write',handle,chunk,0,chunk.length,offset);
      offset+=chunk.length;
      progress?.(name,offset,stat.size);
    }
    await call(sftp,'close',handle);
    handle=null;
    progress?.(name,offset,offset);
    return {name, bytes:offset};
  } catch (error) {
    if(handle) await call(sftp,'close',handle).catch(()=>{});
    if(created) await call(sftp,'unlink',remote).catch(()=>{});
    throw error;
  } finally {
    await source.close().catch(()=>{});
  }
}
async function download(sftp, remote, destination) {
  await pipeline(sftp.createReadStream(remote),fs.createWriteStream(destination,{flags:'wx',mode:0o600}));
}

// All tree operations use lstat: never recurse through symlinks.
async function uploadTree(sftp, local, dir, progress, depth=0) {
  if(depth>64) throw Error('文件夹层级超过 64 层。');
  const stat=await fsp.lstat(local);
  if(stat.isFile()) return upload(sftp,local,dir,progress);
  if(!stat.isDirectory()||stat.isSymbolicLink()) throw Error('不支持上传符号链接或特殊文件。');
  const name=leaf(basename(local)), remote=posix.join(directory(dir),name);
  await call(sftp,'mkdir',remote,{mode:0o755}); // Existing directories are never merged.
  let bytes=0;
  try {
    for(const child of await fsp.readdir(local)) bytes+=(await uploadTree(sftp,require('node:path').join(local,child),remote,progress,depth+1)).bytes;
  } catch(e) { throw Error('文件夹上传未完成，已上传的部分保留在 '+remote+'：'+e.message); }
  return {name,bytes};
}
async function downloadTree(sftp,remote,destination,depth=0) {
  if(depth>64) throw Error('文件夹层级超过 64 层。');
  const stat=await call(sftp,'lstat',remote);
  if(stat.isFile()) return download(sftp,remote,destination);
  if(!stat.isDirectory()||stat.isSymbolicLink()) throw Error('不支持下载符号链接或特殊文件。');
  await fsp.mkdir(destination,{mode:0o700});
  for(const entry of await call(sftp,'readdir',remote)) {
    if(entry.filename==='.'||entry.filename==='..')continue;
    const name=leaf(entry.filename);
    // Avoid local path aliases on Windows as well as POSIX traversal.
    if(name.includes('\\'))throw Error('远程文件名无法安全保存到本机。');
    await downloadTree(sftp,posix.join(remote,name),require('node:path').join(destination,name),depth+1);
  }
}
async function removeTree(sftp,remote,depth=0) {
  remote=directory(remote);
  if(remote==='/') throw Error('不能删除根目录。');
  if(depth>64) throw Error('文件夹层级超过 64 层，已停止删除。');
  const stat=await call(sftp,'lstat',remote);
  if(!stat.isDirectory()||stat.isSymbolicLink()) return call(sftp,'unlink',remote);
  for(const entry of await call(sftp,'readdir',remote)) {
    if(entry.filename==='.'||entry.filename==='..')continue;
    await removeTree(sftp,posix.join(remote,leaf(entry.filename)),depth+1);
  }
  await call(sftp,'rmdir',remote);
}
async function moveRemote(sftp,dir,name,destDir,newName=name) {
  const parent=await call(sftp,'realpath',directory(dir));
  const destination=await call(sftp,'realpath',directory(destDir));
  const source=posix.join(parent,leaf(name)), target=posix.join(destination,leaf(newName));
  if(source===target)return false;
  if(destination===source||destination.startsWith(source+'/'))throw Error('不能把文件夹移动到自身或其子目录。');
  try { await call(sftp,'lstat',target); }
  catch(e) { if(e.code!==2)throw e; await call(sftp,'rename',source,target); return true; }
  throw Error('目标已存在同名文件或文件夹，不会覆盖。');
}

module.exports={uploadTree,downloadTree,removeTree,moveRemote,Client,profile,fingerprint,hostId,bindClient,call,leaf,directory,listing,upload,download};

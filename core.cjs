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
    name:e.filename, kind:e.attrs.isDirectory() ? 'dir' : e.attrs.isFile() ? 'file' : 'other',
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

module.exports={Client,profile,fingerprint,hostId,bindClient,call,leaf,directory,listing,upload,download};

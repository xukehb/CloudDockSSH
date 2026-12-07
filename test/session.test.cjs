'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,randomBytes}=require('node:crypto');
const {once}=require('node:events');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const fsp=require('node:fs/promises');
const {Server,utils}=require('ssh2');
const {Client,bindClient,call,profile,listing,upload,download,leaf}=require('../core.cjs');
const {STATUS_CODE: C,OPEN_MODE: O}=utils.sftp;
const keyPair=()=>generateKeyPairSync('rsa',{modulusLength:2048,
  privateKeyEncoding:{type:'pkcs1',format:'pem'},publicKeyEncoding:{type:'pkcs1',format:'pem'}});
const hostKey=keyPair();
const userKey=keyPair();
const publicKey=utils.parseKey(userKey.privateKey);
const password='only-for-loopback-testing';
function makeSftp(sftp) {
  const handles=new Map(), files=new Map();
  let seq=0;
  const alloc=(id,item)=>{const h=Buffer.alloc(4);h.writeUInt32BE(++seq);handles.set(seq,item);sftp.handle(id,h);};
  const get=handle=>handles.get(handle.readUInt32BE(0));
  const ok=id=>sftp.status(id,C.OK);
  const attrs=(mode,size)=>({mode,size,uid:0,gid:0,atime:1,mtime:1});
  sftp.on('REALPATH',(id,p)=>p==='.'||p==='/home/test'?sftp.name(id,[{filename:'/home/test',attrs:attrs(0o40755,0)}]):sftp.status(id,C.NO_SUCH_FILE));
  sftp.on('OPENDIR',(id,p)=>p==='/home/test'?alloc(id,{dir:true}):sftp.status(id,C.NO_SUCH_FILE));
  sftp.on('READDIR',(id,h)=>{
    const x=get(h);
    if(!x?.dir||x.done)return sftp.status(id,C.EOF);
    x.done=true;
    sftp.name(id,[{filename:'folder',attrs:attrs(0o40755,0)},...Array.from(files,([p,b])=>({filename:p.split('/').pop(),attrs:attrs(0o100644,b.length)}))]);
  });
  sftp.on('OPEN',(id,p,flags)=>{
    if(files.has(p)&&(flags&O.EXCL))return sftp.status(id,C.FAILURE,'file already exists');
    if(flags&O.CREAT)files.set(p,Buffer.alloc(0));
    if(!files.has(p))return sftp.status(id,C.NO_SUCH_FILE);
    alloc(id,{p});
  });
  sftp.on('WRITE',(id,h,offset,data)=>{
    const x=get(h);
    if(!x?.p)return sftp.status(id,C.FAILURE);
    const old=files.get(x.p), b=Buffer.alloc(Math.max(old.length,offset+data.length));
    old.copy(b); data.copy(b,offset); files.set(x.p,b);ok(id);
  });
  sftp.on('FSTAT',(id,h)=>{
    const f=files.get(get(h)?.p);
    return f?sftp.attrs(id,attrs(0o100644,f.length)):sftp.status(id,C.NO_SUCH_FILE);
  });
  sftp.on('READ',(id,h,offset,len)=>{
    const f=files.get(get(h)?.p);
    if(!f||offset>=f.length)return sftp.status(id,C.EOF);
    sftp.data(id,f.subarray(offset,offset+len));
  });
  sftp.on('CLOSE',(id,h)=>{handles.delete(h.readUInt32BE(0));ok(id);});
  sftp.on('REMOVE',(id,p)=>{files.delete(p);ok(id);});
}
async function fixture(t) {
  const peers=new Set(), attempted=[];
  const server=new Server({hostKeys:[hostKey.privateKey]},conn=>{
    peers.add(conn);
    conn.on('error',err=>{if(process.env.DEBUG_FIXTURE)console.error(err);});
    conn.on('close',()=>peers.delete(conn));
    conn.on('authentication',ctx=>{
      attempted.push(ctx.method);
      if(ctx.username!=='test')return ctx.reject();
      if(ctx.method==='password' && ctx.password===password)return ctx.accept();
      if(ctx.method==='publickey' && ctx.key.data.equals(publicKey.getPublicSSH()) &&
       (!ctx.signature || publicKey.verify(ctx.blob,ctx.signature,ctx.hashAlgo)===true)) return ctx.accept();
      ctx.reject(['password','publickey']);
    });
    conn.on('ready',()=>conn.on('session',accept=>{
      const session=accept();
      session.on('pty',approve=>approve());
      session.on('shell',approve=>{
        const terminal=approve();
        terminal.write('loopback-ready');
        terminal.on('data',d=>terminal.write(d));
      });
      session.on('sftp',approve=>makeSftp(approve()));
    }));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{for(const p of peers)p.end();server.close();});
  return {p:profile({host:'127.0.0.1',port:server.address().port,username:'test'}),attempted};
}
test('profile validation and remote path leaf safety',()=>{
  assert.equal(profile({host:'[::1]',username:'root'}).host,'::1');
  assert.throws(()=>profile({host:'https://example.com',username:'root'}));
  assert.throws(()=>profile({host:'example.com',username:'root',port:65536}));
  for(const name of ['../foo','a/b','..','\0']) assert.throws(()=>leaf(name));
});
test('password SSH, PTY, SFTP directory & transfer, no overwrite',async t=>{
  const {p}=await fixture(t);
  const client=new Client();
  t.after(()=>client.end());
  let checked;
  await bindClient(client,p,{password},async f=>{checked=f;return true;},5000);
  assert.match(checked,/^SHA256:[+/a-zA-Z0-9]{43}$/);
  const terminal=await call(client,'shell',{term:'xterm-256color',rows:24,cols:80});
  assert.equal(String((await once(terminal,'data'))[0]),'loopback-ready');
  terminal.write('你好');
  assert.equal(String((await once(terminal,'data'))[0]),'你好');
  const sftp=await call(client,'sftp');
  const local=await fsp.mkdtemp(join(tmpdir(),'clouddock-test-'));
  t.after(()=>fsp.rm(local,{recursive:true,force:true}));
  const src=join(local,'测试.bin'), dst=join(local,'download.bin');
  const data=randomBytes(80001);
  await fsp.writeFile(src,data);
  assert.equal((await listing(sftp,'.')).current,'/home/test');
  assert.equal((await upload(sftp,src,'/home/test')).bytes,data.length);
  const entries=(await listing(sftp,'/home/test')).files;
  assert.equal(entries[0].kind,'dir');
  assert.ok(entries.some(f=>f.name==='测试.bin'&&f.size===data.length));
  await fsp.writeFile(src,'do not replace');
  await assert.rejects(upload(sftp,src,'/home/test'));
  await download(sftp,'/home/test/测试.bin',dst);
  assert.deepEqual(await fsp.readFile(dst),data);
});
test('SSH private key access and host key rejection before authentication',async t=>{
  const {p,attempted}=await fixture(t);
  const rejected=new Client(), allowed=new Client();
  t.after(()=>{rejected.end();allowed.end();});
  await assert.rejects(bindClient(rejected,p,{password},()=>{throw Error('host key changed');},5000),/host key changed/);
  assert.equal(attempted.length,0);
  await bindClient(allowed,p,{privateKey:userKey.privateKey},()=>true,5000);
  assert.ok(attempted.includes('publickey'));
});

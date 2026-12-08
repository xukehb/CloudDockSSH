'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {uploadTree,downloadTree,removeTree,moveRemote,listing}=require('../core.cjs');
async function fixture(t){
  const root=await fsp.mkdtemp(path.join(os.tmpdir(),'clouddock-tree-'));
  t.after(()=>fsp.rm(root,{recursive:true,force:true}));
  const remote=path.join(root,'remote'),local=path.join(root,'local');
  await fsp.mkdir(remote);await fsp.mkdir(local);
  const resolve=p=>path.join(remote,p);
  const wrap=fn=>(...args)=>{const cb=args.pop();Promise.resolve().then(()=>fn(...args)).then(x=>cb(null,x),e=>{if(e.code==='ENOENT')e.code=2;cb(e);});};
  const sftp={
    realpath:wrap(async p=>'/'+path.relative(await fsp.realpath(remote),await fsp.realpath(resolve(p))).split(path.sep).join('/')),
    lstat:wrap(p=>fsp.lstat(resolve(p))),
    readdir:wrap(async p=>Promise.all((await fsp.readdir(resolve(p))).map(async filename=>({filename,attrs:await fsp.lstat(resolve(path.posix.join(p,filename)))})))),
    mkdir:wrap((p,options)=>fsp.mkdir(resolve(p),options)),
    rmdir:wrap(p=>fsp.rmdir(resolve(p))),unlink:wrap(p=>fsp.unlink(resolve(p))),
    rename:wrap((a,b)=>fsp.rename(resolve(a),resolve(b))),
    open:wrap((p,flags,mode)=>fsp.open(resolve(p),flags,mode)),
    close:wrap(h=>h.close()),write:wrap((h,b,o,n,p)=>h.write(b,o,n,p)),
    createReadStream:p=>fs.createReadStream(resolve(p))
  };
  return {root,remote,local,sftp};
}
test('folder trees upload/download preserve nested binary content and refuse overwrites',async t=>{
  const {remote,local,sftp}=await fixture(t);
  await fsp.mkdir(path.join(local,'资料/子目录'),{recursive:true});
  const bytes=Buffer.from([0,255,1,13,10]);
  await fsp.writeFile(path.join(local,'资料/子目录/data.bin'),bytes);
  await fsp.mkdir(path.join(local,'资料/空目录'));
  const result=await uploadTree(sftp,path.join(local,'资料'),'/');
  assert.equal(result.bytes,5);
  await assert.rejects(uploadTree(sftp,path.join(local,'资料'),'/'));
  await downloadTree(sftp,'/资料',path.join(local,'download'));
  assert.deepEqual(await fsp.readFile(path.join(local,'download/子目录/data.bin')),bytes);
  assert.ok((await fsp.stat(path.join(local,'download/空目录'))).isDirectory());
  assert.deepEqual(await fsp.readFile(path.join(remote,'资料/子目录/data.bin')),bytes);
});
test('rename and move refuse existing destinations, missing parents and descendant moves',async t=>{
  const {remote,sftp}=await fixture(t);
  await fsp.mkdir(path.join(remote,'from/sub'),{recursive:true});
  await fsp.mkdir(path.join(remote,'to'));
  await fsp.writeFile(path.join(remote,'from/a.txt'),'a');
  await fsp.writeFile(path.join(remote,'from/b.txt'),'b');
  assert.equal(await moveRemote(sftp,'/from','a.txt','/from','renamed.txt'),true);
  await assert.rejects(moveRemote(sftp,'/from','renamed.txt','/from','b.txt'),/同名/);
  await assert.rejects(moveRemote(sftp,'/','from','/from/sub'),/子目录/);
  await fsp.symlink('from/sub',path.join(remote,'alias'),'dir');
  await assert.rejects(moveRemote(sftp,'/','from','/alias'),/子目录/);
  await assert.rejects(moveRemote(sftp,'/from','renamed.txt','/missing'));
  await assert.rejects(moveRemote(sftp,'/from','../b.txt','/to'));
  assert.equal(await moveRemote(sftp,'/from','renamed.txt','/to'),true);
  assert.equal(await fsp.readFile(path.join(remote,'to/renamed.txt'),'utf8'),'a');
  assert.equal(await moveRemote(sftp,'/to','renamed.txt','/to'),false);
});
test('recursive deletion never follows symlinks; transfers reject symlinks and special files',async t=>{
  const {remote,local,sftp}=await fixture(t);
  await fsp.mkdir(path.join(remote,'keep'));
  await fsp.writeFile(path.join(remote,'keep/secret'),'preserve');
  await fsp.mkdir(path.join(remote,'remove/sub'),{recursive:true});
  await fsp.symlink('../../keep',path.join(remote,'remove/sub/link'),'dir');
  await fsp.symlink('keep',path.join(remote,'link'),'dir');
  assert.equal((await listing(sftp,'/')).files.find(f=>f.name==='link').kind,'link');
  await assert.rejects(downloadTree(sftp,'/link',path.join(local,'unsafe')),/符号链接/);
  await fsp.symlink(path.join(remote,'keep'),path.join(local,'local-link'),'dir');
  await assert.rejects(uploadTree(sftp,path.join(local,'local-link'),'/'),/符号链接/);
  await removeTree(sftp,'/remove');
  assert.equal(await fsp.readFile(path.join(remote,'keep/secret'),'utf8'),'preserve');
  await assert.rejects(removeTree(sftp,'/'),/根目录/);
});
test('remote traversal filenames cannot escape a download directory',async t=>{
  const {local,sftp}=await fixture(t);
  sftp.readdir=(_p,cb)=>cb(null,[{filename:'../escaped'}]);
  await assert.rejects(downloadTree(sftp,'/',path.join(local,'download')),/文件名无效/);
  await assert.rejects(fsp.stat(path.join(local,'escaped')));
});

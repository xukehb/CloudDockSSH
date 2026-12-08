'use strict';
// Reuse a real development certificate; ad-hoc signatures invalidate Keychain trust
// whenever code changes. Never silently replace a stable signing team with another.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');const path=require('node:path');
if(process.platform!=='darwin')throw Error('macOS signing is only available on macOS.');
const app=path.resolve(process.argv[2]||`dist/CloudDock SSH-darwin-${process.arch}/CloudDock SSH.app`);
if(!fs.existsSync(app))throw Error('找不到待签名应用：'+app);
const installed=path.join(require('node:os').homedir(),'Applications/CloudDock SSH.app');
const {spawnSync}=require('node:child_process');
const info=spawnSync('/usr/bin/codesign',['-dv','--verbose=4',installed],{encoding:'utf8'});
const team=String(info.stderr||'').match(/TeamIdentifier=([A-Z0-9]{10})\b/)?.[1]||'';
const identities=execFileSync('/usr/bin/security',['find-identity','-v','-p','codesigning'],{encoding:'utf8'});
let matches=[...identities.matchAll(/\b([A-F0-9]{40}) "([^"]+)"/g)].map(m=>({hash:m[1],name:m[2]}));
if(process.env.CLOUDDOCK_SIGN_IDENTITY)matches=matches.filter(x=>x.hash===process.env.CLOUDDOCK_SIGN_IDENTITY||x.name===process.env.CLOUDDOCK_SIGN_IDENTITY);
if(team)matches=matches.filter(x=>{
  try{
    const pem=execFileSync('/usr/bin/security',['find-certificate','-c',x.name,'-p'],{encoding:'utf8'});
    const subject=execFileSync('/usr/bin/openssl',['x509','-noout','-subject','-nameopt','RFC2253'],{input:pem,encoding:'utf8'});
    return subject.match(/(?:^|,)OU=([A-Z0-9]{10})(?:,|$)/)?.[1]===team;
  }catch{return false;}
});
if(matches.length!==1)throw Error('没有唯一的稳定签名身份。请设置 CLOUDDOCK_SIGN_IDENTITY 指定同一证书；禁止回退临时签名。');
console.log('Signing with stable identity: '+matches[0].name);
execFileSync('/usr/bin/codesign',['--force','--deep','--sign',matches[0].hash,app],{stdio:'inherit'});
execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app],{stdio:'inherit'});
const after=spawnSync('/usr/bin/codesign',['-dv','--verbose=4',app],{encoding:'utf8'});
if(!/TeamIdentifier=[A-Z0-9]{10}\b/.test(after.stderr))throw Error('未生成稳定团队签名。');
console.log(after.stderr.split('\n').filter(x=>/^(Identifier|Authority|TeamIdentifier)=/.test(x)).join('\n'));

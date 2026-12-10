'use strict';
// Only the tag workflow uses the short-lived repository-scoped token. Build jobs
// have read-only permissions. Release stays draft until every asset is uploaded.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function validateAssets(files,version){
 const required=[`CloudDock-SSH-${version}-macos-arm64.zip`,`CloudDock-SSH-${version}-macos-x64.zip`,
  `CloudDock-SSH-${version}-windows-x64-setup.exe`,`CloudDock-SSH-${version}-windows-x64.zip`,
  `CloudDock-SSH-${version}-ubuntu-amd64.deb`,`CloudDock-SSH-${version}-ubuntu-x86_64.AppImage`];
 if(files.length!==required.length||required.some(n=>!files.includes(n)))throw Error('Missing, duplicate or unexpected platform packages: expected '+required.join(', '));
 return required.sort();
}
async function main(){
 const token=process.env.GITHUB_TOKEN,repo=process.env.GITHUB_REPOSITORY,tag=process.env.GITHUB_REF_NAME;
 if(!token||!repo||!/^v\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.-]+)?$/.test(tag||''))throw Error('Expected authenticated version-tag workflow.');
 const version=require('../package.json').version;
 if(!tag.startsWith('v'+version+'-')&&tag!=='v'+version)throw Error('Release tag does not match package version.');
 const files=validateAssets(fs.readdirSync('release-assets').filter(n=>/\.(exe|zip|deb|AppImage)$/.test(n)),version);
 const checksums=files.map(n=>crypto.createHash('sha256').update(fs.readFileSync(path.join('release-assets',n))).digest('hex')+'  '+n).join('\n')+'\n';
 fs.writeFileSync('release-assets/SHA256SUMS.txt',checksums);files.push('SHA256SUMS.txt');
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'CloudDock-release'};
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{...headers,...options.headers}});
  if(!r.ok)throw Error('GitHub API '+r.status+' during release publishing');return r.status===204?null:r.json();
 }
 const base='https://api.github.com/repos/'+repo;
 const release=await request(base+'/releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tag_name:tag,target_commitish:process.env.GITHUB_SHA,
  name:'CloudDock SSH '+tag+' · Mac / Windows / Ubuntu',draft:true,prerelease:true,body:[
   'macOS: Apple Silicon arm64 ZIP and Intel x64 ZIP. Windows x64: setup.exe installer and portable ZIP. Ubuntu x64: DEB package and AppImage.',
   '',
   'New: live model replies and SSH output, local original task history, reconnect without command replay, copyable formatted messages, resizable desktop layout and configurable automatic execution mode.',
   '',
   'Task history and model/command/error output are NOT automatically redacted. Local history can contain secrets. Protect your OS account. The application still sends task data to the configured model API; local desktop does not mean an offline model. Existing passwords and API keys remain encrypted using the OS secure store.',
   '',
   'Built and automatically tested on native Mac arm64/Intel, Windows and Ubuntu GitHub-hosted runners. CI verifies SSH/SFTP, renderer interactions, encrypted credential policies and package contents. This is a preview release: physical-device interaction, OS trust dialogs and external file-manager drag/drop still require manual acceptance.',
   '',
   'PUBLIC MAC ZIP: NOT Developer ID-signed or notarized. This is a separate preview distribution, not the fixed-development-signature local installation. Gatekeeper may require explicit approval; updates can require renewed Keychain authorization. Do not expect this archive to retain trust granted to a differently signed local build. Windows packages are not Authenticode-signed and may show publisher warnings.',
   '',
   'Windows uses DPAPI; Ubuntu requires an unlocked GNOME Keyring/Secret Service or KWallet. Insecure basic_text storage is rejected. Uninstall/update keeps app configuration. Credentials are tied to the OS user and cannot be copied to another computer.',
   '',
   'No personal API keys, passwords, server settings, task histories or test screenshots are included. Verify SHA256SUMS.txt before installation.'
  ].join('\n')})});
 for(const name of files){
  const data=fs.readFileSync(path.join('release-assets',name));
  await request(release.upload_url.replace(/\{.*$/,'')+'?name='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:data});
  console.log('Uploaded '+name);
 }
 const uploaded=await request(base+'/releases/'+release.id+'/assets');
 for(const name of files){const asset=uploaded.find(a=>a.name===name);if(!asset||asset.state!=='uploaded'||asset.size!==fs.statSync(path.join('release-assets',name)).size)throw Error('Uploaded asset verification failed: '+name);}
 await request(base+'/releases/'+release.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({draft:false})});
 console.log('Release published: '+release.html_url);
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={validateAssets};

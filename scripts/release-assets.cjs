'use strict';
// Invoked only by the tag workflow with its short-lived, repository-scoped token.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
async function main(){
 const token=process.env.GITHUB_TOKEN,repo=process.env.GITHUB_REPOSITORY,tag=process.env.GITHUB_REF_NAME;
 if(!token||!repo||!/^v\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.-]+)?$/.test(tag||''))throw Error('Expected authenticated version-tag workflow.');
 const files=fs.readdirSync('release-assets').filter(n=>/\.(exe|zip|deb|AppImage)$/.test(n)).sort();
 if(files.length!==4)throw Error('Expected all four Windows/Ubuntu packages, got '+files.length);
 const checksums=files.map(n=>crypto.createHash('sha256').update(fs.readFileSync(path.join('release-assets',n))).digest('hex')+'  '+n).join('\n')+'\n';
 fs.writeFileSync('release-assets/SHA256SUMS.txt',checksums);files.push('SHA256SUMS.txt');
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'CloudDock-release'};
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{...headers,...options.headers}});
  if(!r.ok)throw Error('GitHub API '+r.status+' during release publishing');return r.status===204?null:r.json();
 }
 const base='https://api.github.com/repos/'+repo;
 const release=await request(base+'/releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tag_name:tag,target_commitish:process.env.GITHUB_SHA,
  name:'CloudDock SSH '+tag+' · Windows & Ubuntu',draft:false,prerelease:true,body:[
   'Windows x64: setup.exe installer and portable ZIP. Ubuntu x64: DEB package and AppImage.',
   '',
   'Built and automatically tested on native Windows and Ubuntu GitHub-hosted runners. CI verifies SSH/SFTP, renderer interactions, encrypted credential persistence and package contents. This is a preview release: physical-device interaction, OS trust dialogs and Finder/Explorer drag/drop still require manual acceptance.',
   '',
   'Windows uses DPAPI; Ubuntu requires an unlocked GNOME Keyring/Secret Service or KWallet. Insecure basic_text storage is rejected. Uninstall/update keeps app configuration. Credentials are tied to the OS user and cannot be copied to another computer.',
   '',
   'Windows artifacts are not Authenticode-signed; Windows may show a publisher warning. Only download from this repository and verify SHA256SUMS.txt. Linux AppImage may require libfuse2; DEB is recommended for Ubuntu.',
   '',
   'No API keys, passwords, user settings or test screenshots are included.'
  ].join('\n')})});
 for(const name of files){
  const data=fs.readFileSync(path.join('release-assets',name));
  await request(release.upload_url.replace(/\{.*$/,'')+'?name='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:data});
  console.log('Uploaded '+name);
 }
 console.log('Release published: '+release.html_url);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

'use strict';
// Keep npm's extra flags attached to packager, not accidentally to the sign script.
const {execFileSync}=require('node:child_process');const path=require('node:path');
function option(args,name,fallback){
  for(let i=args.length-1;i>=0;i--){if(args[i].startsWith('--'+name+'='))return args[i].slice(name.length+3);if(args[i]==='--'+name)return args[i+1]||fallback;}
  return fallback;
}
function plan(args,arch=process.arch){
  const platform=option(args,'platform','darwin');if(platform!=='darwin')throw Error('build:mac 只支持 darwin。');
  const out=option(args,'out','dist'),requested=option(args,'arch',arch),name=option(args,'name','CloudDock SSH');
  const arches=requested==='all'?['arm64','x64']:requested.split(',');
  if(arches.some(x=>!['arm64','x64'].includes(x)))throw Error('仅支持 arm64、x64 或 all。');
  const has=name=>args.some(x=>x==='--'+name||x.startsWith('--'+name+'='));
  return {args:['.',...(!has('platform')?['--platform=darwin']:[]),...(!has('out')?['--out=dist']:[]),'--overwrite',"--ignore=^/(dist|test|scripts|design-system)(/|$)",'--app-bundle-id=local.clouddock.ssh','--icon=assets/clouddock.icns',...args],
    apps:arches.map(a=>path.resolve(out,`${name}-darwin-${a}`,`${name}.app`))};
}
function main(args){
  if(process.platform!=='darwin')throw Error('macOS 构建和签名需要在 Mac 上运行。');
  const build=plan(args);execFileSync(path.resolve('node_modules/.bin/electron-packager'),build.args,{stdio:'inherit'});
  for(const app of build.apps)execFileSync(process.execPath,[path.join(__dirname,'sign-mac.cjs'),app],{stdio:'inherit'});
}
if(require.main===module)main(process.argv.slice(2));
module.exports={plan};

'use strict';
const {spawnSync}=require('node:child_process');const path=require('node:path');
function plan(args,platform=process.platform){
 const target=args[0],allowed={win:'win32',linux:'linux',mac:'darwin'};
 if(!Object.hasOwn(allowed,target))throw Error('使用 build-desktop.cjs win、linux 或 mac');
 if(platform!==allowed[target])throw Error('发布包必须在对应系统构建，不能将宿主机原生依赖混入其他平台。');
 const extras=args.slice(1);
 if(extras.some(x=>/^--(?:publish|config|platform)/.test(x)))throw Error('禁止覆盖发布策略和已审查配置。');
 return [path.resolve('node_modules/electron-builder/cli.js'),'--config',path.resolve('electron-builder.cjs'),'--'+target,target==='mac'?'--'+process.arch:'--x64','--publish','never',...extras];
}
if(require.main===module){const result=spawnSync(process.execPath,plan(process.argv.slice(2)),{stdio:'inherit',env:{...process.env,CSC_IDENTITY_AUTO_DISCOVERY:'false'}});if(result.error)throw result.error;process.exitCode=result.status??1;}
module.exports={plan};

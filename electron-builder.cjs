'use strict';
module.exports={
 appId:'local.clouddock.ssh',productName:'CloudDock SSH',
 directories:{output:'dist/release',buildResources:'assets'},
 files:['*.cjs','*.js','index.html','style.css','package.json','assets/clouddock-icon.png','assets/clouddock.icns',
  '!electron-builder.cjs','!node_modules/**/build/**','!node_modules/**/*.node'],
 asar:true,npmRebuild:false,
 // ssh2 has a JavaScript crypto fallback. Never ship host-built optional native
 // addons (cpu-features/sshcrypto) into another Electron ABI or architecture.
 mac:{target:['zip'],icon:'assets/clouddock.icns',identity:'-',hardenedRuntime:false,
  category:'public.app-category.developer-tools',artifactName:'CloudDock-SSH-${version}-macos-${arch}.${ext}'},
 win:{target:[{target:'nsis',arch:['x64']},{target:'zip',arch:['x64']}],icon:'assets/clouddock-icon.png',
  artifactName:'CloudDock-SSH-${version}-windows-${arch}.${ext}',signAndEditExecutable:false},
 nsis:{oneClick:false,perMachine:false,allowToChangeInstallationDirectory:true,deleteAppDataOnUninstall:false,
  artifactName:'CloudDock-SSH-${version}-windows-${arch}-setup.${ext}',createDesktopShortcut:true,createStartMenuShortcut:true},
 linux:{target:[{target:'deb',arch:['x64']},{target:'AppImage',arch:['x64']}],icon:'assets/clouddock-icon.png',
  category:'System',executableName:'clouddock-ssh',maintainer:'CloudDock SSH <noreply@github.com>',
  synopsis:'SSH, SFTP and AI operations desktop client',
  artifactName:'CloudDock-SSH-${version}-ubuntu-${arch}.${ext}',desktop:{entry:{StartupWMClass:'CloudDock SSH'}}},
 deb:{depends:['libgtk-3-0','libasound2 | libasound2t64','libnss3','libxss1','libxtst6','xdg-utils','libatspi2.0-0','libuuid1','libsecret-1-0','libgbm1'],recommends:['gnome-keyring','libfuse2']},
 publish:null
};

const { app, BrowserWindow, protocol, net, session, globalShortcut, ipcMain } = require('electron');
app.commandLine.appendSwitch('disable-features','HardwareMediaKeyHandling')
const mediaKeys = {
  MediaPlayPause:'toggle',
  MediaNextTrack:'next',
  MediaPreviousTrack:'previous',
  MediaStop:'stop'
}
function releaseKeys(){
  globalShortcut.unregisterAll()
}
const playbackActions=['previous','next','toggle']
const registeredPlayback=new Set()
function disableArrows(){
  for(const key of registeredPlayback)globalShortcut.unregister(key)
  registeredPlayback.clear()
}
function validShortcut(key){
  if(typeof key!=='string'||key.length>64)return false
  const parts=key.split('+')
  const base=parts.pop()
  const supported=/^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Enter|Insert|Delete|Home|End|PageUp|PageDown|Backspace|Left|Right|Up|Down|num(?:\d|add|sub|mult|div|dec))$/
  return parts.every(mod=>['Ctrl','Alt','Shift','Super'].includes(mod))&&
    (supported.test(base)||(base.length===1&&"[]\\/;',.-=`".includes(base)))
}
ipcMain.handle('arrow-mode',(event,enabled,keys)=>{
  if(event.sender!==window?.webContents)return false
  disableArrows()
  if(!enabled||!Array.isArray(keys)||keys.length!==3||!keys.every(validShortcut)||new Set(keys).size!==3)return false
  try{
    for(const [index,key] of keys.entries()){
      if(!globalShortcut.register(key,()=>window?.webContents.send('media-command',playbackActions[index]))){
        disableArrows()
        return false
      }
      registeredPlayback.add(key)
    }
    return true
  }catch{
    disableArrows()
    return false
  }
})

ipcMain.on('media-enable',event=>{
  if(event.sender!==window?.webContents)return
  for(const [key,action] of Object.entries(mediaKeys)){
    if(globalShortcut.isRegistered(key))continue
    const registered=globalShortcut.register(key,()=>window?.webContents.send('media-command',action))
    if(!registered)event.sender.send('media-unavailable',key)
  }
})
app.on('will-quit',releaseKeys)
const path = require('node:path');
const { spawn } = require('node:child_process')
const companions = new Map([
  ['youtube','Meowsic-Converter.exe'],
  ['spotify','Sunnify-Meowsic.exe']
])
ipcMain.handle('launch-companion',async(event,key)=>{
  if(event.sender!==window?.webContents || !companions.has(key))return false
  const folder=path.join(process.resourcesPath,'tools')
  const env={...process.env}
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.PORTABLE_EXECUTABLE_FILE
  delete env.PORTABLE_EXECUTABLE_APP_FILENAME
  return new Promise(resolve=>{
    const child=spawn(path.join(folder,companions.get(key)),[],{
      cwd:folder,env,detached:true,stdio:'ignore',windowsHide:false
    })
    child.once('error',()=>resolve(false))
    child.once('spawn',()=>{
      child.unref()
      resolve(true)
    })
  })
})
const { pathToFileURL } = require('node:url');
protocol.registerSchemesAsPrivileged([{scheme:'pixel',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
const dataPath = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'),'PixelPlayer');
require('node:fs').mkdirSync(dataPath,{recursive:true});
app.setPath('userData',dataPath);
app.setName('Meowsic');
const single = app.requestSingleInstanceLock();
if (!single) app.quit();
let window;
function openWindow() {
  window = new BrowserWindow({
    width:1200,height:800,minWidth:760,minHeight:540,
    title:'Meowsic',backgroundColor:'#100e0f',icon:path.join(__dirname,'icon.png'),
    autoHideMenuBar:true,
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,preload:path.join(__dirname,'preload.cjs')}
  });
  window.webContents.on('render-process-gone',releaseKeys)
  window.webContents.on('did-start-loading',disableArrows)
  window.on('closed',releaseKeys)
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('pixel://player/'))e.preventDefault()});
  window.loadURL('pixel://player/index.html');
}
app.whenReady().then(()=>{
  const allowed=new Set(['index.html','style.css','app.js','listening.js','spectrum.js','icon.png',"rat.js","Cheese.png","rat-spin.gif","RatCaught.png","cats.js","BlackCatIdle.gif","BlackCatAnimation1.gif","BlackCatAnimation2.gif","WhiteCatIdle.gif","WhiteCatAnimation1.gif","WhiteCatAnimation2.gif",'banner.png','tags.js','art.js']);
  protocol.handle('pixel',request=>{
    const url=new URL(request.url);
    const file=url.pathname.slice(1);
    if(url.hostname!=='player'||!allowed.has(file))return new Response('Not found',{status:404});
    return net.fetch(pathToFileURL(path.join(__dirname,file)).toString());
  });
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  if(single)openWindow();
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)openWindow()});
});
app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.focus()}});
app.on('window-all-closed',()=>app.quit());

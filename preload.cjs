const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('companions',{
  launch:key=>ipcRenderer.invoke('launch-companion',key)
})
contextBridge.exposeInMainWorld('keyboardPlayer',{
  arrows:(enabled,keys)=>ipcRenderer.invoke('arrow-mode',enabled,keys),
  enable:()=>ipcRenderer.send('media-enable'),
  listen:(handle,unavailable)=>{
    ipcRenderer.on('media-command',(_,action)=>handle(action))
    ipcRenderer.on('media-unavailable',(_,key)=>unavailable(key))
  }
})

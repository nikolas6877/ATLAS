import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('atlas', {
  call: (method: string, args?: any) => ipcRenderer.invoke('atlas:call', method, args),
  on: (cb: (p: any) => void) => { const f = (_e: any, p: any) => cb(p); ipcRenderer.on('atlas:evt', f); return () => ipcRenderer.removeListener('atlas:evt', f) }
})

import { contextBridge, ipcRenderer } from 'electron'

const api = {
  connect: (host: string, port: number, options?: any) =>
    ipcRenderer.invoke('connect', host, port, options),

  disconnect: () =>
    ipcRenderer.invoke('disconnect'),

  upload: (localPath: string, remotePath: string) =>
    ipcRenderer.invoke('upload', localPath, remotePath),

  download: (remotePath: string, localPath: string) =>
    ipcRenderer.invoke('download', remotePath, localPath),

  getLocalFiles: (dirPath: string) =>
    ipcRenderer.invoke('getLocalFiles', dirPath),

  selectDirectory: () =>
    ipcRenderer.invoke('selectDirectory'),

  selectFile: () =>
    ipcRenderer.invoke('selectFile'),

  getConnections: () =>
    ipcRenderer.invoke('getConnections'),

  saveConnection: (connection: any) =>
    ipcRenderer.invoke('saveConnection', connection),

  removeConnection: (id: string) =>
    ipcRenderer.invoke('removeConnection', id),

  getTransferQueue: () =>
    ipcRenderer.invoke('getTransferQueue'),

  addToQueue: (task: any) =>
    ipcRenderer.invoke('addToQueue', task),

  cancelTransfer: (taskId: string) =>
    ipcRenderer.invoke('cancelTransfer', taskId),

  pauseTransfer: (taskId: string) =>
    ipcRenderer.invoke('pauseTransfer', taskId),

  resumeTransfer: (taskId: string) =>
    ipcRenderer.invoke('resumeTransfer', taskId),

  getSettings: () =>
    ipcRenderer.invoke('getSettings'),

  saveSettings: (settings: any) =>
    ipcRenderer.invoke('saveSettings', settings),

  startServer: (options: any) =>
    ipcRenderer.invoke('startServer', options),

  stopServer: () =>
    ipcRenderer.invoke('stopServer'),

  getServerStatus: () =>
    ipcRenderer.invoke('getServerStatus'),

  getLocalIPs: () =>
    ipcRenderer.invoke('getLocalIPs'),

  writeClipboardText: (text: string) =>
    ipcRenderer.invoke('writeClipboardText', text),

  injectToMobaXterm: (command: string, options?: any) =>
    ipcRenderer.invoke('injectToMobaXterm', command, options),

  onTransferProgress: (callback: (progress: any) => void) => {
    ipcRenderer.on('transfer-progress', (_event, progress) => callback(progress))
  },

  onTransferError: (callback: (error: any) => void) => {
    ipcRenderer.on('transfer-error', (_event, error) => callback(error))
  },

  onTaskUpdate: (callback: (task: any) => void) => {
    ipcRenderer.on('task-update', (_event, task) => callback(task))
  },

  onServerStatusChange: (callback: (status: string) => void) => {
    ipcRenderer.on('server-status-change', (_event, status) => callback(status))
  },

  onServerTransferProgress: (callback: (progress: any) => void) => {
    ipcRenderer.on('server-transfer-progress', (_event, progress) => callback(progress))
  },

  onServerTransferComplete: (callback: (result: any) => void) => {
    ipcRenderer.on('server-transfer-complete', (_event, result) => callback(result))
  },

  onServerTransferError: (callback: (result: any) => void) => {
    ipcRenderer.on('server-transfer-error', (_event, result) => callback(result))
  },

  onServerRequest: (callback: (request: any) => void) => {
    ipcRenderer.on('server-request', (_event, request) => callback(request))
  },

  onServerError: (callback: (errorMsg: string) => void) => {
    ipcRenderer.on('server-error', (_event, errorMsg) => callback(errorMsg))
  },

  removeAllListeners: (channel: string) => {
    ipcRenderer.removeAllListeners(channel)
  },
}

contextBridge.exposeInMainWorld('electronAPI', api)

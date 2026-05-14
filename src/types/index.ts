export interface FileInfo {
  name: string
  path: string
  isDirectory: boolean
  size?: number
  modifiedTime?: Date
  permissions?: string
}

export interface DeviceConnection {
  id: string
  name: string
  host: string
  port: number
  options: TFTPOptions
  lastConnected?: Date
  isFavorite?: boolean
}

export interface TFTPOptions {
  blksize?: number
  timeout?: number
  retries?: number
  tsize?: number
  enableOptions?: boolean
}

export interface TransferTask {
  id: string
  type: 'upload' | 'download'
  source: string
  target: string
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
  progress: number
  bytesTransferred: number
  totalBytes: number
  speed?: number
  error?: string
  startTime?: Date
  endTime?: Date
}

export interface TransferProgress {
  taskId: string
  bytesTransferred: number
  totalBytes: number
  percentage: number
  speed: number
  blockNumber: number
}

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'error'

export interface ServerRequestEvent {
  type: 'rrq' | 'wrq'
  filename: string
  peerHost: string
  peerPort: number
  options: Record<string, string>
}

export interface ServerTransferResult {
  taskId: string
  type: 'upload' | 'download'
  filename: string
  peerHost: string
  success: boolean
  bytesTransferred: number
  duration: number
  error?: string
}

export interface LocalIPInfo {
  name: string
  address: string
  family: string
}

export interface ServerConfig {
  rootDir: string
  port: number
  bindAddress: string
  blksize: number
  timeout: number
  retries: number
  allowOverwrite: boolean
}

export interface AppSettings {
  blksize: number
  timeout: number
  retries: number
  defaultDownloadDir: string
  serverPort: number
  serverBindAddress: string
  serverRootDir: string
  enableOptions: boolean
  allowOverwrite: boolean
  commandTemplate: string
  commandHost: string
  deviceTargetDir: string
  mobaXtermWindowKeyword: string
  mobaXtermAutoEnter: boolean
}

export interface MobaXtermInjectOptions {
  windowKeyword?: string
  autoEnter?: boolean
}

declare global {
  interface Window {
    electronAPI: {
      connect: (host: string, port: number, options?: TFTPOptions) => Promise<{ success: boolean; error?: string }>
      disconnect: () => Promise<{ success: boolean; error?: string }>
      upload: (localPath: string, remotePath: string) => Promise<{ success: boolean; data?: any; error?: string }>
      download: (remotePath: string, localPath: string) => Promise<{ success: boolean; data?: any; error?: string }>
      getLocalFiles: (dirPath: string) => Promise<{ success: boolean; data?: FileInfo[]; error?: string }>
      selectDirectory: () => Promise<{ filePaths: string[] }>
      selectFile: () => Promise<{ filePaths: string[] }>
      getConnections: () => Promise<DeviceConnection[]>
      saveConnection: (connection: DeviceConnection) => Promise<{ success: boolean }>
      removeConnection: (id: string) => Promise<{ success: boolean }>
      getTransferQueue: () => Promise<TransferTask[]>
      addToQueue: (task: any) => Promise<{ success: boolean }>
      cancelTransfer: (taskId: string) => Promise<{ success: boolean }>
      pauseTransfer: (taskId: string) => Promise<{ success: boolean }>
      resumeTransfer: (taskId: string) => Promise<{ success: boolean }>
      getSettings: () => Promise<{ success: boolean; data?: any; error?: string }>
      saveSettings: (settings: any) => Promise<{ success: boolean; error?: string }>
      writeClipboardText: (text: string) => Promise<{ success: boolean; error?: string }>
      injectToMobaXterm: (command: string, options?: MobaXtermInjectOptions) => Promise<{ success: boolean; error?: string }>
      startServer: (options: ServerConfig) => Promise<{ success: boolean; error?: string }>
      stopServer: () => Promise<{ success: boolean; error?: string }>
      getServerStatus: () => Promise<{ status: ServerStatus; errorMessage: string }>
      getLocalIPs: () => Promise<LocalIPInfo[]>
      onTransferProgress: (callback: (progress: TransferProgress) => void) => void
      onTransferError: (callback: (error: any) => void) => void
      onTaskUpdate: (callback: (task: TransferTask) => void) => void
      onServerStatusChange: (callback: (status: ServerStatus) => void) => void
      onServerTransferProgress: (callback: (progress: any) => void) => void
      onServerTransferComplete: (callback: (result: ServerTransferResult) => void) => void
      onServerTransferError: (callback: (result: ServerTransferResult) => void) => void
      onServerRequest: (callback: (request: ServerRequestEvent) => void) => void
      onServerError: (callback: (errorMsg: string) => void) => void
      removeAllListeners: (channel: string) => void
    }
  }
}

export {}

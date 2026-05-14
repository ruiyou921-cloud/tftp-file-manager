import { create } from 'zustand'
import { FileInfo, DeviceConnection, TransferTask, ServerStatus, ServerRequestEvent, ServerTransferResult, LocalIPInfo } from '../types'

interface AppState {
  connected: boolean
  currentConnection: DeviceConnection | null
  localPath: string
  remotePath: string
  localFiles: FileInfo[]
  remoteFiles: FileInfo[]
  selectedLocalFiles: string[]
  selectedRemoteFiles: string[]
  transferQueue: TransferTask[]
  connections: DeviceConnection[]
  loading: boolean

  serverStatus: ServerStatus
  serverErrorMessage: string
  serverRootDir: string
  serverPort: number
  serverBindAddress: string
  localIPs: LocalIPInfo[]
  serverRequests: ServerRequestEvent[]
  serverTransfers: ServerTransferResult[]

  init: () => Promise<void>
  setConnected: (connected: boolean) => void
  setCurrentConnection: (connection: DeviceConnection | null) => void
  setLocalPath: (path: string) => void
  setRemotePath: (path: string) => void
  setLocalFiles: (files: FileInfo[]) => void
  setRemoteFiles: (files: FileInfo[]) => void
  setSelectedLocalFiles: (files: string[]) => void
  setSelectedRemoteFiles: (files: string[]) => void
  setTransferQueue: (queue: TransferTask[]) => void
  setConnections: (connections: DeviceConnection[]) => void
  setLoading: (loading: boolean) => void
  loadConnections: () => Promise<void>
  loadLocalFiles: (path: string) => Promise<void>

  setServerStatus: (status: ServerStatus) => void
  setServerErrorMessage: (msg: string) => void
  setServerRootDir: (dir: string) => void
  setServerPort: (port: number) => void
  setServerBindAddress: (addr: string) => void
  setLocalIPs: (ips: LocalIPInfo[]) => void
  addServerRequest: (request: ServerRequestEvent) => void
  addServerTransfer: (result: ServerTransferResult) => void
  startServer: () => Promise<void>
  stopServer: () => Promise<void>
  loadLocalIPs: () => Promise<void>
}

export const AppStore = create<AppState>((set, get) => ({
  connected: false,
  currentConnection: null,
  localPath: '',
  remotePath: '/',
  localFiles: [],
  remoteFiles: [],
  selectedLocalFiles: [],
  selectedRemoteFiles: [],
  transferQueue: [],
  connections: [],
  loading: false,

  serverStatus: 'stopped',
  serverErrorMessage: '',
  serverRootDir: '',
  serverPort: 69,
  serverBindAddress: '0.0.0.0',
  localIPs: [],
  serverRequests: [],
  serverTransfers: [],

  init: async () => {
    await get().loadConnections()
    await get().loadLocalIPs()

    const settingsResult = await window.electronAPI.getSettings()
    if (settingsResult.success && settingsResult.data) {
      const data = settingsResult.data
      if (data.serverRootDir) {
        set({ serverRootDir: data.serverRootDir })
        get().setLocalPath(data.serverRootDir)
        await get().loadLocalFiles(data.serverRootDir)
      }
      if (data.serverPort) set({ serverPort: data.serverPort })
      if (data.serverBindAddress) set({ serverBindAddress: data.serverBindAddress })
    }
  },

  setConnected: (connected) => set({ connected }),
  setCurrentConnection: (connection) => set({ currentConnection: connection }),
  setLocalPath: (path) => set({ localPath: path }),
  setRemotePath: (path) => set({ remotePath: path }),
  setLocalFiles: (files) => set({ localFiles: files }),
  setRemoteFiles: (files) => set({ remoteFiles: files }),
  setSelectedLocalFiles: (files) => set({ selectedLocalFiles: files }),
  setSelectedRemoteFiles: (files) => set({ selectedRemoteFiles: files }),
  setTransferQueue: (queue) => set({ transferQueue: queue }),
  setConnections: (connections) => set({ connections }),
  setLoading: (loading) => set({ loading }),

  loadConnections: async () => {
    try {
      const connections = await window.electronAPI.getConnections()
      set({ connections })
    } catch (error) {
      console.error('Failed to load connections:', error)
    }
  },

  loadLocalFiles: async (path) => {
    set({ loading: true })
    try {
      const result = await window.electronAPI.getLocalFiles(path)
      if (result.success) {
        set({ localFiles: result.data, localPath: path })
      }
    } catch (error) {
      console.error('Failed to load local files:', error)
    } finally {
      set({ loading: false })
    }
  },

  setServerStatus: (status) => set({ serverStatus: status }),
  setServerErrorMessage: (msg) => set({ serverErrorMessage: msg }),
  setServerRootDir: (dir) => set({ serverRootDir: dir }),
  setServerPort: (port) => set({ serverPort: port }),
  setServerBindAddress: (addr) => set({ serverBindAddress: addr }),
  setLocalIPs: (ips) => set({ localIPs: ips }),

  addServerRequest: (request) => set((state) => ({
    serverRequests: [request, ...state.serverRequests].slice(0, 100),
  })),

  addServerTransfer: (result) => set((state) => ({
    serverTransfers: [result, ...state.serverTransfers].slice(0, 100),
  })),

  startServer: async () => {
    const { serverRootDir, serverPort, serverBindAddress } = get()
    if (!serverRootDir) {
      set({ serverStatus: 'error', serverErrorMessage: 'Please select a TFTP root directory' })
      return
    }

    const settingsResult = await window.electronAPI.getSettings()
    const settings = settingsResult.success && settingsResult.data ? settingsResult.data : {}

    const result = await window.electronAPI.startServer({
      rootDir: serverRootDir,
      port: serverPort,
      bindAddress: serverBindAddress,
      blksize: settings.blksize || 512,
      timeout: settings.timeout || 5000,
      retries: settings.retries || 5,
      allowOverwrite: settings.allowOverwrite !== false,
    })

    if (!result.success) {
      set({ serverStatus: 'error', serverErrorMessage: result.error || 'Failed to start TFTP server' })
      return
    }

    set({
      serverStatus: 'running',
      serverErrorMessage: '',
      localPath: serverRootDir,
    })
    await get().loadLocalFiles(serverRootDir)
  },

  stopServer: async () => {
    await window.electronAPI.stopServer()
  },

  loadLocalIPs: async () => {
    try {
      const ips = await window.electronAPI.getLocalIPs()
      set({ localIPs: ips })
    } catch (error) {
      console.error('Failed to load local IPs:', error)
    }
  },
}))

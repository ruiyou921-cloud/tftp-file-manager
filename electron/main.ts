import { app, BrowserWindow, ipcMain, dialog, clipboard } from 'electron'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { fileURLToPath } from 'url'
import { execFile } from 'child_process'
import { promisify } from 'util'
import log from 'electron-log'
import { TFTPClient } from './tftp/client'
import { TFTPServer, ServerStatus } from './tftp/server'
import { TransferQueue } from './tftp/transfer-queue'
import { ConnectionManager } from './tftp/connection-manager'
import { FileManager } from './tftp/file-manager'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const execFileAsync = promisify(execFile)

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

log.transports.file.level = 'info'
log.transports.console.level = 'debug'

let mainWindow: BrowserWindow | null = null
let tftpClient: TFTPClient | null = null
let tftpServer: TFTPServer | null = null
let transferQueue: TransferQueue | null = null
let connectionManager: ConnectionManager | null = null
let fileManager: FileManager | null = null

interface MobaXtermInjectOptions {
  windowKeyword?: string
  autoEnter?: boolean
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    title: 'TFTP文件管理器',
    show: false,
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  tftpClient = new TFTPClient()
  tftpServer = new TFTPServer()
  transferQueue = new TransferQueue(tftpClient)
  connectionManager = new ConnectionManager()
  fileManager = new FileManager()

  tftpClient.on('progress', (progress: any) => {
    mainWindow?.webContents.send('transfer-progress', progress)
  })

  tftpClient.on('error', (error: any) => {
    mainWindow?.webContents.send('transfer-error', error)
  })

  transferQueue.on('taskUpdate', (task: any) => {
    mainWindow?.webContents.send('task-update', task)
  })

  tftpServer.on('status-change', (status: ServerStatus) => {
    mainWindow?.webContents.send('server-status-change', status)
  })

  tftpServer.on('progress', (progress: any) => {
    mainWindow?.webContents.send('server-transfer-progress', progress)
  })

  tftpServer.on('transfer-complete', (result: any) => {
    mainWindow?.webContents.send('server-transfer-complete', result)
  })

  tftpServer.on('transfer-error', (result: any) => {
    mainWindow?.webContents.send('server-transfer-error', result)
  })

  tftpServer.on('request', (request: any) => {
    mainWindow?.webContents.send('server-request', request)
  })

  tftpServer.on('server-error', (errorMsg: string) => {
    mainWindow?.webContents.send('server-error', errorMsg)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (tftpServer) {
    tftpServer.stop().catch(() => {})
  }
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

ipcMain.handle('connect', async (_event, host: string, port: number, options?: any) => {
  try {
    await tftpClient?.connect(host, port, options)
    return { success: true }
  } catch (error: any) {
    log.error('Connection failed:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('disconnect', async () => {
  try {
    tftpClient?.disconnect()
    return { success: true }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('upload', async (_event, localPath: string, remotePath: string) => {
  try {
    const result = await tftpClient?.upload(localPath, remotePath)
    return { success: true, data: result }
  } catch (error: any) {
    log.error('Upload failed:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('download', async (_event, remotePath: string, localPath: string) => {
  try {
    const result = await tftpClient?.download(remotePath, localPath)
    return { success: true, data: result }
  } catch (error: any) {
    log.error('Download failed:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('getLocalFiles', async (_event, dirPath: string) => {
  try {
    const files = await fileManager?.listDirectory(dirPath)
    return { success: true, data: files }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory'],
  })
  return result
})

ipcMain.handle('selectFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
  })
  return result
})

ipcMain.handle('getConnections', async () => {
  return connectionManager?.getConnections()
})

ipcMain.handle('saveConnection', async (_event, connection: any) => {
  connectionManager?.save(connection)
  return { success: true }
})

ipcMain.handle('removeConnection', async (_event, id: string) => {
  connectionManager?.remove(id)
  return { success: true }
})

ipcMain.handle('getTransferQueue', async () => {
  return transferQueue?.getQueue()
})

ipcMain.handle('addToQueue', async (_event, task: any) => {
  transferQueue?.add(task)
  return { success: true }
})

ipcMain.handle('cancelTransfer', async (_event, taskId: string) => {
  transferQueue?.cancel(taskId)
  return { success: true }
})

ipcMain.handle('pauseTransfer', async (_event, taskId: string) => {
  transferQueue?.pause(taskId)
  return { success: true }
})

ipcMain.handle('resumeTransfer', async (_event, taskId: string) => {
  transferQueue?.resume(taskId)
  return { success: true }
})

ipcMain.handle('startServer', async (_event, options: any) => {
  try {
    await tftpServer?.start(options)
    return { success: true }
  } catch (error: any) {
    log.error('Start server failed:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('stopServer', async () => {
  try {
    await tftpServer?.stop()
    return { success: true }
  } catch (error: any) {
    log.error('Stop server failed:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('getServerStatus', async () => {
  if (!tftpServer) {
    return { status: 'stopped', errorMessage: '' }
  }
  return {
    status: tftpServer.status,
    errorMessage: tftpServer.errorMessage,
  }
})

ipcMain.handle('getLocalIPs', async () => {
  const interfaces = os.networkInterfaces()
  const ips: Array<{ name: string; address: string; family: string }> = []

  for (const [name, nets] of Object.entries(interfaces)) {
    if (!nets) continue
    for (const net of nets) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ name, address: net.address, family: net.family })
      }
    }
  }

  return ips
})

ipcMain.handle('writeClipboardText', async (_event, text: string) => {
  try {
    clipboard.writeText(text)
    return { success: true }
  } catch (error: any) {
    log.error('Failed to write clipboard text:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('injectToMobaXterm', async (_event, command: string, options?: MobaXtermInjectOptions) => {
  try {
    const result = await injectToMobaXterm(command, options)
    return result
  } catch (error: any) {
    log.error('Failed to inject command to MobaXterm:', error)
    return { success: false, error: error.message }
  }
})

async function injectToMobaXterm(command: string, options?: MobaXtermInjectOptions): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    clipboard.writeText(command)
    return { success: false, error: 'MobaXterm injection is only supported on Windows. Command copied to clipboard.' }
  }

  clipboard.writeText(command)

  const script = `
$ErrorActionPreference = 'Stop'
$keyword = [Environment]::GetEnvironmentVariable('MOBAXTERM_WINDOW_KEYWORD')
$autoEnter = [Environment]::GetEnvironmentVariable('MOBAXTERM_AUTO_ENTER') -eq '1'

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Window {
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@

function Find-MobaXtermProcess([string] $titleKeyword) {
  $processes = Get-Process | Where-Object {
    $_.MainWindowHandle -ne 0 -and
    ($_.ProcessName -like 'MobaXterm*' -or $_.MainWindowTitle -like '*MobaXterm*')
  }

  if ($titleKeyword -and $titleKeyword.Trim().Length -gt 0) {
    $key = $titleKeyword.Trim()
    $processes = $processes | Where-Object { $_.MainWindowTitle -like "*$key*" }
  }

  return $processes | Select-Object -First 1
}

if ($keyword -and $keyword.Trim().Length -gt 0) {
  $target = Find-MobaXtermProcess $keyword
} else {
  $target = Find-MobaXtermProcess ''
}

if (-not $target) {
  throw 'MobaXterm window not found.'
}

$hwnd = [IntPtr] $target.MainWindowHandle
[Win32Window]::ShowWindowAsync($hwnd, 9) | Out-Null
Start-Sleep -Milliseconds 150
$activated = [Win32Window]::SetForegroundWindow($hwnd)

if (-not $activated) {
  throw 'MobaXterm window found but could not be activated. If MobaXterm is running as Administrator, run this app as Administrator too.'
}

Start-Sleep -Milliseconds 250
$shell = New-Object -ComObject WScript.Shell
$shell.SendKeys('^v')
if ($autoEnter) {
  Start-Sleep -Milliseconds 100
  $shell.SendKeys('{ENTER}')
}
Start-Sleep -Milliseconds 100
`

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        timeout: 5000,
        windowsHide: true,
        env: {
          ...process.env,
          MOBAXTERM_WINDOW_KEYWORD: options?.windowKeyword?.trim() || '',
          MOBAXTERM_AUTO_ENTER: options?.autoEnter ? '1' : '0',
        },
      },
    )
  } catch (error: any) {
    const stderr = typeof error.stderr === 'string' ? error.stderr : ''
    const conciseError = stderr
      .split(/\r?\n/)
      .map((line: string) => line.trim())
      .find((line: string) => line.includes('MobaXterm window'))

    return {
      success: false,
      error: conciseError || 'MobaXterm injection failed. Command copied to clipboard.',
    }
  }

  return { success: true }
}

const SETTINGS_FILE = path.join(app.getPath('userData'), 'tftp-settings.json')

const DEFAULT_SETTINGS = {
  blksize: 512,
  timeout: 5000,
  retries: 5,
  defaultDownloadDir: '',
  serverPort: 69,
  serverBindAddress: '0.0.0.0',
  serverRootDir: '',
  enableOptions: false,
  allowOverwrite: true,
  commandTemplate: 'tftp -g -r {remoteArg} -l {targetArg} {host}{portSuffix}',
  commandHost: '',
  deviceTargetDir: '',
  mobaXtermWindowKeyword: '',
  mobaXtermAutoEnter: false,
}

ipcMain.handle('getSettings', async () => {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = fs.readFileSync(SETTINGS_FILE, 'utf-8')
      const settings = JSON.parse(data)
      return { success: true, data: { ...DEFAULT_SETTINGS, ...settings } }
    }
    return { success: true, data: DEFAULT_SETTINGS }
  } catch (error: any) {
    log.error('Failed to load settings:', error)
    return { success: false, error: error.message, data: DEFAULT_SETTINGS }
  }
})

ipcMain.handle('saveSettings', async (_event, settings: any) => {
  try {
    const dir = path.dirname(SETTINGS_FILE)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }

    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8')
    log.info('Settings saved successfully')
    return { success: true }
  } catch (error: any) {
    log.error('Failed to save settings:', error)
    return { success: false, error: error.message }
  }
})

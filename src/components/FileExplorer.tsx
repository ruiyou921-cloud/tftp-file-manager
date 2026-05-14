import React, { useState, useEffect, useCallback } from 'react'
import { Card, Tree, Button, Breadcrumb, Spin, Empty, message, Tooltip } from 'antd'
import {
  FolderOutlined,
  FileOutlined,
  ReloadOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  CopyOutlined,
  SendOutlined,
} from '@ant-design/icons'
import { AppStore } from '../store/appStore'
import { AppSettings, FileInfo, LocalIPInfo } from '../types'
import './FileExplorer.css'

const DEFAULT_COMMAND_TEMPLATE = 'tftp -g -r {remoteArg} -l {targetArg} {host}{portSuffix}'

const FileExplorer: React.FC = () => {
  const {
    localPath,
    localFiles,
    loading,
    serverStatus,
    serverRootDir,
    serverPort,
    serverBindAddress,
    localIPs,
    loadLocalFiles,
    setSelectedLocalFiles,
  } = AppStore()

  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const [isDragOver, setIsDragOver] = useState(false)

  const isServerRunning = serverStatus === 'running'

  useEffect(() => {
    if (localPath) {
      loadLocalFiles(localPath)
    }
  }, [localPath, loadLocalFiles])

  const handleRefresh = () => {
    if (localPath) {
      loadLocalFiles(localPath)
    }
  }

  const handleSelectDirectory = async () => {
    const result = await window.electronAPI.selectDirectory()
    if (result.filePaths && result.filePaths.length > 0) {
      loadLocalFiles(result.filePaths[0])
    }
  }

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }, [])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    message.info('TFTP Server mode requires the device to start the transfer. Click a file to copy a GET command.')
  }, [])

  const buildCommandForItem = useCallback(async (item: FileInfo): Promise<{ command: string; settings: Partial<AppSettings> } | null> => {
    if (item.isDirectory) return null

    if (!isServerRunning) {
      message.warning('Start the TFTP server before copying a device command.')
      return null
    }

    const rootDir = serverRootDir || localPath
    if (!rootDir) {
      message.error('No TFTP root directory is configured.')
      return null
    }

    const remotePath = getTftpRemotePath(item.path, rootDir, item.name)
    if (!remotePath) {
      message.error('The selected file is not under the TFTP root directory.')
      return null
    }

    try {
      const settingsResult = await window.electronAPI.getSettings()
      const settings = settingsResult.success && settingsResult.data
        ? settingsResult.data as Partial<AppSettings>
        : {}
      const host = resolveCommandHost(settings.commandHost, serverBindAddress, localIPs)

      if (!host) {
        message.error('No usable PC IP was found. Configure "PC IP in generated command" in Settings.')
        return null
      }

      const targetPath = buildDeviceTargetPath(settings.deviceTargetDir, item.name)
      const command = buildCommand(settings.commandTemplate, {
        host,
        port: String(serverPort),
        portSuffix: serverPort === 69 ? '' : ` ${serverPort}`,
        remote: remotePath,
        remoteArg: quoteShellArg(remotePath),
        target: targetPath,
        targetArg: quoteShellArg(targetPath),
        filename: item.name,
        filenameArg: quoteShellArg(item.name),
      })

      return { command, settings }
    } catch (error) {
      console.error('Failed to generate TFTP command:', error)
      message.error('Failed to generate the TFTP command.')
      return null
    }
  }, [isServerRunning, localPath, localIPs, serverBindAddress, serverPort, serverRootDir])

  const handleCopyCommand = useCallback(async (item: FileInfo) => {
    const commandInfo = await buildCommandForItem(item)
    if (!commandInfo) return

    try {
      const { command } = commandInfo
      const result = await window.electronAPI.writeClipboardText(command)
      if (result.success) {
        message.success(`Command copied: ${command}`)
      } else {
        message.error(result.error || 'Failed to write command to clipboard.')
      }
    } catch (error) {
      console.error('Failed to copy TFTP command:', error)
      message.error('Failed to generate or copy the TFTP command.')
    }
  }, [buildCommandForItem])

  const handleInjectCommand = useCallback(async (item: FileInfo) => {
    const commandInfo = await buildCommandForItem(item)
    if (!commandInfo) return

    const { command, settings } = commandInfo
    const result = await window.electronAPI.injectToMobaXterm(command, {
      windowKeyword: settings.mobaXtermWindowKeyword,
      autoEnter: settings.mobaXtermAutoEnter === true,
    })

    if (result.success) {
      if (settings.mobaXtermAutoEnter) {
        message.success('Command injected to MobaXterm and Enter was pressed.')
      } else {
        message.success('Command pasted to MobaXterm. Press Enter to execute.')
      }
      return
    }

    message.warning(result.error || 'MobaXterm injection failed. Command was copied to clipboard.')
  }, [buildCommandForItem])

  const handleFileItemClick = (e: React.MouseEvent, item: FileInfo) => {
    if (item.isDirectory) return
    e.stopPropagation()
    handleCopyCommand(item)
  }

  const getFileIcon = (item: FileInfo) => {
    return item.isDirectory ? <FolderOutlined /> : <FileOutlined />
  }

  const treeData = localFiles.map((item) => ({
    key: item.path,
    title: (
      <div
        className={`file-item ${item.isDirectory ? '' : 'file-item-clickable'}`}
        onClick={(e) => handleFileItemClick(e, item)}
      >
        <span className="file-icon">{getFileIcon(item)}</span>
        <span className="file-name">{item.name}</span>
        {item.size !== undefined && (
          <span className="file-size">{formatSize(item.size)}</span>
        )}
        {!item.isDirectory && (
          <>
            <Tooltip title="Copy TFTP GET command">
              <Button
                className="file-command-button"
                size="small"
                icon={<CopyOutlined />}
                onClick={(e) => {
                  e.stopPropagation()
                  handleCopyCommand(item)
                }}
              >
                Copy command
              </Button>
            </Tooltip>
            <Tooltip title="Inject command to MobaXterm">
              <Button
                className="file-command-button"
                size="small"
                icon={<SendOutlined />}
                onClick={(e) => {
                  e.stopPropagation()
                  handleInjectCommand(item)
                }}
              >
                Inject
              </Button>
            </Tooltip>
          </>
        )}
      </div>
    ),
    isLeaf: !item.isDirectory,
    icon: getFileIcon(item),
  }))

  const pathParts = localPath.split(/[/\\]/).filter(Boolean)

  return (
    <div className="file-explorer">
      <div className="file-explorer-toolbar">
        <Button icon={<FolderOpenOutlined />} onClick={handleSelectDirectory}>
          Select directory
        </Button>
        <Breadcrumb>
          {pathParts.map((part, index) => (
            <Breadcrumb.Item key={index}>{part}</Breadcrumb.Item>
          ))}
        </Breadcrumb>
        <div className="toolbar-actions">
          <Button icon={<ReloadOutlined />} onClick={handleRefresh}>
            Refresh
          </Button>
        </div>
      </div>

      {isServerRunning && (
        <div className="server-running-tip">
          TFTP server is running. Click a file to copy a device-side TFTP GET command.
        </div>
      )}

      <Card
        className={`file-explorer-content ${isDragOver ? 'drag-over' : ''}`}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <Spin spinning={loading}>
          {localFiles.length > 0 ? (
            <Tree
              showIcon
              treeData={treeData}
              expandedKeys={expandedKeys}
              onExpand={(keys) => setExpandedKeys(keys as string[])}
              onSelect={(keys) => setSelectedLocalFiles(keys as string[])}
              multiple
              blockNode
            />
          ) : (
            <Empty description={isServerRunning ? 'TFTP root directory is empty' : 'Please select a directory'} />
          )}
        </Spin>

        {isDragOver && (
          <div className="drag-overlay">
            <InboxOutlined className="drag-icon" />
            <div className="drag-text">Device starts TFTP transfers in Server mode</div>
            <div className="drag-hint">Click a file to copy the command for MobaXterm or another serial console.</div>
          </div>
        )}
      </Card>
    </div>
  )
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
}

function getTftpRemotePath(filePath: string, rootDir: string, fallbackName: string): string {
  const normalizedFile = normalizePath(filePath)
  const normalizedRoot = trimTrailingSlash(normalizePath(rootDir))
  const fileForCompare = normalizedFile.toLowerCase()
  const rootForCompare = normalizedRoot.toLowerCase()

  if (fileForCompare === rootForCompare) return fallbackName
  if (!fileForCompare.startsWith(rootForCompare + '/')) return ''

  return normalizedFile.slice(normalizedRoot.length + 1).replace(/^\/+/, '')
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/')
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function resolveCommandHost(configuredHost: string | undefined, bindAddress: string, localIPs: LocalIPInfo[]): string {
  const trimmedHost = configuredHost?.trim()
  if (trimmedHost) return trimmedHost
  if (bindAddress && bindAddress !== '0.0.0.0' && bindAddress !== '::') return bindAddress
  return localIPs[0]?.address || ''
}

function buildDeviceTargetPath(targetDir: string | undefined, filename: string): string {
  const dir = targetDir?.trim()
  if (!dir) return filename

  const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return dir.replace(/[\\/]+$/, '') + separator + filename
}

function buildCommand(template: string | undefined, values: Record<string, string>): string {
  const effectiveTemplate = template?.trim() || DEFAULT_COMMAND_TEMPLATE
  return effectiveTemplate.replace(/\{([a-zA-Z]+)\}/g, (match, key) => values[key] ?? match)
}

function quoteShellArg(value: string): string {
  if (/^[A-Za-z0-9._~/:@%+=,\\-]+$/.test(value)) return value
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

export default FileExplorer

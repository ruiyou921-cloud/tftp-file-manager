export interface TFTPOptions {
  blksize?: number
  timeout?: number
  retries?: number
  tsize?: number
  enableOptions?: boolean
}

export interface TransferProgress {
  taskId: string
  bytesTransferred: number
  totalBytes: number
  percentage: number
  speed: number
  blockNumber: number
}

export interface TransferResult {
  success: boolean
  bytesTransferred: number
  duration: number
  error?: string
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

export interface DeviceConnection {
  id: string
  name: string
  host: string
  port: number
  options: TFTPOptions
  lastConnected?: Date
  isFavorite?: boolean
}

export interface FileInfo {
  name: string
  path: string
  isDirectory: boolean
  size?: number
  modifiedTime?: Date
  permissions?: string
}

export interface TFTPError {
  code: number
  message: string
}

export enum TFTPErrorCode {
  NOT_DEFINED = 0,
  FILE_NOT_FOUND = 1,
  ACCESS_VIOLATION = 2,
  DISK_FULL = 3,
  ILLEGAL_OPERATION = 4,
  UNKNOWN_TID = 5,
  FILE_EXISTS = 6,
  NO_SUCH_USER = 7,
  INVALID_OPTIONS = 8,
}

export enum TFTPOpcode {
  RRQ = 1,
  WRQ = 2,
  DATA = 3,
  ACK = 4,
  ERROR = 5,
  OACK = 6,
}

export interface TFTPPacket {
  opcode: TFTPOpcode
  blockNumber?: number
  data?: Buffer
  filename?: string
  mode?: string
  options?: Record<string, string>
  errorCode?: number
  errorMsg?: string
}

import dgram from 'dgram'
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import log from 'electron-log'
import { PacketParser, PacketBuilder } from './protocol'
import { TFTPOpcode, TFTPErrorCode } from './types'

const DEFAULT_BLKSIZE = 512
const DEFAULT_TIMEOUT = 5000
const DEFAULT_RETRIES = 5

function nextBlockNumber(blockNumber: number): number {
  return (blockNumber + 1) & 0xffff
}

interface ServerSession {
  socket: dgram.Socket
  type: 'rrq' | 'wrq'
  filename: string
  localPath: string
  peerHost: string
  peerPort: number
  blockNumber: number
  fileHandle: fs.promises.FileHandle | null
  fileSize: number
  bytesTransferred: number
  retryCount: number
  timeoutId: NodeJS.Timeout | null
  lastSentPacket: Buffer | null
  blksize: number
  finalBlockNumber: number | null
  startTime: number
  lastBytesTransferred: number
  lastSpeedTime: number
  taskId: string
  nextReadOffset: number
  pendingDataOffset: number
  pendingDataLength: number
  completed: boolean
  finalAckPacket: Buffer | null
  lingerTimeoutId: NodeJS.Timeout | null
}

export interface ServerTransferProgress {
  taskId: string
  type: 'upload' | 'download'
  filename: string
  peerHost: string
  bytesTransferred: number
  totalBytes: number
  percentage: number
  speed: number
  blockNumber: number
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

export interface ServerRequestEvent {
  type: 'rrq' | 'wrq'
  filename: string
  peerHost: string
  peerPort: number
  options: Record<string, string>
}

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'error'

export class TFTPServer extends EventEmitter {
  private mainSocket: dgram.Socket | null = null
  private rootDir: string = ''
  private bindAddress: string = '0.0.0.0'
  private port: number = 69
  private sessions: Map<string, ServerSession> = new Map()
  private _status: ServerStatus = 'stopped'
  private _errorMessage: string = ''
  private blksize: number = DEFAULT_BLKSIZE
  private timeout: number = DEFAULT_TIMEOUT
  private retries: number = DEFAULT_RETRIES
  private allowOverwrite: boolean = true

  get status(): ServerStatus {
    return this._status
  }

  get errorMessage(): string {
    return this._errorMessage
  }

  async start(options: {
    rootDir: string
    port?: number
    bindAddress?: string
    blksize?: number
    timeout?: number
    retries?: number
    allowOverwrite?: boolean
  }): Promise<void> {
    if (this._status === 'running') {
      throw new Error('TFTP 服务已在运行')
    }

    this.rootDir = options.rootDir
    this.port = options.port ?? 69
    this.bindAddress = options.bindAddress ?? '0.0.0.0'
    this.blksize = options.blksize ?? DEFAULT_BLKSIZE
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT
    this.retries = options.retries ?? DEFAULT_RETRIES
    this.allowOverwrite = options.allowOverwrite ?? true

    if (!this.rootDir) {
      throw new Error('必须指定 TFTP 根目录')
    }

    try {
      await fs.promises.access(this.rootDir, fs.constants.R_OK)
    } catch {
      throw new Error(`根目录不可访问: ${this.rootDir}`)
    }

    this._status = 'starting'
    this._errorMessage = ''

    try {
      this.mainSocket = dgram.createSocket('udp4')

      this.mainSocket.on('error', (err: Error) => {
        log.error('TFTP Server socket error:', err)
        this._status = 'error'
        this._errorMessage = err.message
        this.emit('server-error', err.message)
        this.cleanupMainSocket()
      })

      this.mainSocket.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
        this.handleMainMessage(msg, rinfo).catch((err) => {
          log.error('Error handling main socket message:', err)
        })
      })

      await new Promise<void>((resolve, reject) => {
        this.mainSocket!.bind(this.port, this.bindAddress, () => {
          resolve()
        })
        this.mainSocket!.once('error', reject)
      })

      this._status = 'running'
      log.info(`TFTP Server started on ${this.bindAddress}:${this.port}, root: ${this.rootDir}`)
      this.emit('status-change', this._status)
    } catch (err: any) {
      this._status = 'error'
      this._errorMessage = this.translateBindError(err)
      this.cleanupMainSocket()
      this.emit('status-change', this._status)
      throw new Error(this._errorMessage)
    }
  }

  private translateBindError(err: Error): string {
    const msg = err.message || ''
    if (msg.includes('EADDRINUSE') || msg.includes('EACCES') || msg.includes('listen')) {
      return `UDP ${this.port} 端口已被占用或权限不足，请关闭 tftpd64 或修改端口。`
    }
    if (msg.includes('EADDRNOTAVAIL')) {
      return `当前绑定地址 ${this.bindAddress} 不可用，请选择正确网卡 IP 或使用 0.0.0.0。`
    }
    return `启动 TFTP 服务失败: ${msg}`
  }

  async stop(): Promise<void> {
    if (this._status === 'stopped') return

    for (const [sessionId, session] of this.sessions) {
      await this.cleanupSession(sessionId, session)
    }
    this.sessions.clear()

    this.cleanupMainSocket()
    this._status = 'stopped'
    this._errorMessage = ''
    this.emit('status-change', this._status)
    log.info('TFTP Server stopped')
  }

  private cleanupMainSocket(): void {
    if (this.mainSocket) {
      try {
        this.mainSocket.close()
      } catch (error) {
        log.debug('Ignoring main socket close error:', error)
      }
      this.mainSocket = null
    }
  }

  private handleMainMessage(msg: Buffer, rinfo: dgram.RemoteInfo): Promise<void> {
    let packet: any
    try {
      packet = PacketParser.parse(msg)
    } catch (err) {
      log.warn('Failed to parse incoming packet:', err)
      return Promise.resolve()
    }

    if (packet.opcode === TFTPOpcode.RRQ) {
      return this.handleRRQ(packet, rinfo)
    }

    if (packet.opcode === TFTPOpcode.WRQ) {
      return this.handleWRQ(packet, rinfo)
    }

    log.warn(`Unexpected opcode ${packet.opcode} on main socket from ${rinfo.address}:${rinfo.port}`)
    return Promise.resolve()
  }

  private validateFilename(filename: string): string | null {
    if (!filename || filename.length === 0) {
      return null
    }

    if (path.isAbsolute(filename)) {
      return null
    }

    if (/^[A-Za-z]:/.test(filename)) {
      return null
    }

    if (filename.includes('..')) {
      return null
    }

    const normalized = filename.replace(/^[/\\]+/, '')
    const root = path.resolve(this.rootDir)
    const resolved = path.resolve(this.rootDir, normalized)
    const relative = path.relative(root, resolved)

    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return null
    }

    return resolved
  }

  private validateOptions(options: Record<string, string>): boolean {
    const supportedOptions = new Set(['blksize', 'tsize'])
    for (const [rawKey, value] of Object.entries(options)) {
      const key = rawKey.toLowerCase()
      if (!supportedOptions.has(key)) {
        return false
      }

      if (key === 'blksize') {
        const parsed = Number.parseInt(value, 10)
        if (!Number.isFinite(parsed) || parsed < 8 || parsed > 65464) {
          return false
        }
      }

      if (key === 'tsize') {
        const parsed = Number.parseInt(value, 10)
        if (!Number.isFinite(parsed) || parsed < 0) {
          return false
        }
      }
    }

    return true
  }

  private async handleRRQ(packet: any, rinfo: dgram.RemoteInfo): Promise<void> {
    const filename = packet.filename as string
    const mode = (packet.mode || '').toLowerCase()
    const options = packet.options || {}

    const requestEvent: ServerRequestEvent = {
      type: 'rrq',
      filename,
      peerHost: rinfo.address,
      peerPort: rinfo.port,
      options,
    }
    this.emit('request', requestEvent)

    if (mode && mode !== 'octet') {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ILLEGAL_OPERATION, 'Only octet mode is supported')
      return
    }

    if (!this.validateOptions(options)) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.INVALID_OPTIONS, 'Unsupported TFTP option')
      return
    }

    const localPath = this.validateFilename(filename)
    if (!localPath) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Access violation')
      return
    }

    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(localPath)
    } catch {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.FILE_NOT_FOUND, 'File not found')
      return
    }

    if (!stat.isFile()) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Not a file')
      return
    }

    const sessionId = `${rinfo.address}:${rinfo.port}:${filename}`
    if (this.sessions.has(sessionId)) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ILLEGAL_OPERATION, 'Transfer already in progress')
      return
    }

    let fileHandle: fs.promises.FileHandle
    try {
      fileHandle = await fs.promises.open(localPath, 'r')
    } catch {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Cannot read file')
      return
    }

    const sessionSocket = dgram.createSocket('udp4')
    const taskId = `srv-rrq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    const negotiatedBlksize = this.negotiateBlksize(options.blksize)
    const hasOptions = Object.keys(options).length > 0

    const session: ServerSession = {
      socket: sessionSocket,
      type: 'rrq',
      filename,
      localPath,
      peerHost: rinfo.address,
      peerPort: rinfo.port,
      blockNumber: 0,
      fileHandle,
      fileSize: stat.size,
      bytesTransferred: 0,
      retryCount: 0,
      timeoutId: null,
      lastSentPacket: null,
      blksize: negotiatedBlksize,
      finalBlockNumber: null,
      startTime: Date.now(),
      lastBytesTransferred: 0,
      lastSpeedTime: Date.now(),
      taskId,
      nextReadOffset: 0,
      pendingDataOffset: 0,
      pendingDataLength: 0,
      completed: false,
      finalAckPacket: null,
      lingerTimeoutId: null,
    }

    this.sessions.set(sessionId, session)

    sessionSocket.on('message', (msg: Buffer, sessionRinfo: dgram.RemoteInfo) => {
      if (sessionRinfo.address !== session.peerHost || sessionRinfo.port !== session.peerPort) {
        this.sendErrorTo(sessionRinfo.address, sessionRinfo.port, TFTPErrorCode.UNKNOWN_TID, 'Unknown transfer ID')
        return
      }
      this.handleSessionMessage(sessionId, msg).catch((err) => {
        log.error(`Error handling session message for ${sessionId}:`, err)
      })
    })

    sessionSocket.on('error', (err: Error) => {
      log.error(`Session socket error for ${sessionId}:`, err)
      this.failSession(sessionId, `Socket error: ${err.message}`).catch(() => {})
    })

    await new Promise<void>((resolve) => {
      sessionSocket.bind(() => resolve())
    })

    if (hasOptions) {
      const oackOptions: Record<string, string> = {}
      if (options.blksize) {
        oackOptions.blksize = negotiatedBlksize.toString()
      }
      if (options.tsize) {
        oackOptions.tsize = stat.size.toString()
      }

      const oackPacket = this.buildOACK(oackOptions)
      this.sendSessionPacket(sessionId, oackPacket, 'OACK')
    } else {
      await this.sendNextRRQBlock(sessionId)
    }

    log.info(`RRQ session started: ${filename} -> ${rinfo.address}, size=${stat.size}`)
  }

  private async handleWRQ(packet: any, rinfo: dgram.RemoteInfo): Promise<void> {
    const filename = packet.filename as string
    const mode = (packet.mode || '').toLowerCase()
    const options = packet.options || {}

    const requestEvent: ServerRequestEvent = {
      type: 'wrq',
      filename,
      peerHost: rinfo.address,
      peerPort: rinfo.port,
      options,
    }
    this.emit('request', requestEvent)

    if (mode && mode !== 'octet') {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ILLEGAL_OPERATION, 'Only octet mode is supported')
      return
    }

    if (!this.validateOptions(options)) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.INVALID_OPTIONS, 'Unsupported TFTP option')
      return
    }

    const localPath = this.validateFilename(filename)
    if (!localPath) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Access violation')
      return
    }

    if (!this.allowOverwrite) {
      try {
        await fs.promises.access(localPath, fs.constants.F_OK)
        this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.FILE_EXISTS, 'File already exists')
        return
      } catch {
        // Target does not exist, so WRQ can proceed.
      }
    }

    const dir = path.dirname(localPath)
    try {
      await fs.promises.mkdir(dir, { recursive: true })
    } catch {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Cannot create directory')
      return
    }

    const partPath = localPath + '.part'

    const sessionId = `${rinfo.address}:${rinfo.port}:${filename}`
    if (this.sessions.has(sessionId)) {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ILLEGAL_OPERATION, 'Transfer already in progress')
      return
    }

    let fileHandle: fs.promises.FileHandle
    try {
      fileHandle = await fs.promises.open(partPath, 'w')
    } catch {
      this.sendErrorTo(rinfo.address, rinfo.port, TFTPErrorCode.ACCESS_VIOLATION, 'Cannot create file')
      return
    }

    const sessionSocket = dgram.createSocket('udp4')
    const taskId = `srv-wrq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    const negotiatedBlksize = this.negotiateBlksize(options.blksize)
    const hasOptions = Object.keys(options).length > 0

    const session: ServerSession = {
      socket: sessionSocket,
      type: 'wrq',
      filename,
      localPath: partPath,
      peerHost: rinfo.address,
      peerPort: rinfo.port,
      blockNumber: 0,
      fileHandle,
      fileSize: 0,
      bytesTransferred: 0,
      retryCount: 0,
      timeoutId: null,
      lastSentPacket: null,
      blksize: negotiatedBlksize,
      finalBlockNumber: null,
      startTime: Date.now(),
      lastBytesTransferred: 0,
      lastSpeedTime: Date.now(),
      taskId,
      nextReadOffset: 0,
      pendingDataOffset: 0,
      pendingDataLength: 0,
      completed: false,
      finalAckPacket: null,
      lingerTimeoutId: null,
    }

    this.sessions.set(sessionId, session)

    sessionSocket.on('message', (msg: Buffer, sessionRinfo: dgram.RemoteInfo) => {
      if (sessionRinfo.address !== session.peerHost || sessionRinfo.port !== session.peerPort) {
        this.sendErrorTo(sessionRinfo.address, sessionRinfo.port, TFTPErrorCode.UNKNOWN_TID, 'Unknown transfer ID')
        return
      }
      this.handleSessionMessage(sessionId, msg).catch((err) => {
        log.error(`Error handling session message for ${sessionId}:`, err)
      })
    })

    sessionSocket.on('error', (err: Error) => {
      log.error(`Session socket error for ${sessionId}:`, err)
      this.failSession(sessionId, `Socket error: ${err.message}`).catch(() => {})
    })

    await new Promise<void>((resolve) => {
      sessionSocket.bind(() => resolve())
    })

    if (hasOptions) {
      const oackOptions: Record<string, string> = {}
      if (options.blksize) {
        oackOptions.blksize = negotiatedBlksize.toString()
      }
      if (options.tsize) {
        oackOptions.tsize = '0'
      }

      const oackPacket = this.buildOACK(oackOptions)
      this.sendSessionPacket(sessionId, oackPacket, 'OACK')
    } else {
      const ack = PacketBuilder.buildACK(0)
      this.sendSessionPacket(sessionId, ack, 'ACK0')
    }

    log.info(`WRQ session started: ${filename} <- ${rinfo.address}`)
  }

  private negotiateBlksize(requested?: string): number {
    if (!requested) return DEFAULT_BLKSIZE
    const parsed = parseInt(requested, 10)
    if (!Number.isFinite(parsed) || parsed < 8) return DEFAULT_BLKSIZE
    return Math.min(parsed, this.blksize, 65464)
  }

  private buildOACK(options: Record<string, string>): Buffer {
    const parts: Buffer[] = [
      Buffer.from([0, TFTPOpcode.OACK]),
    ]

    for (const [key, value] of Object.entries(options)) {
      parts.push(Buffer.from(key, 'utf8'))
      parts.push(Buffer.from([0]))
      parts.push(Buffer.from(value, 'utf8'))
      parts.push(Buffer.from([0]))
    }

    return Buffer.concat(parts)
  }

  private async handleSessionMessage(sessionId: string, msg: Buffer): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    let packet: any
    try {
      packet = PacketParser.parse(msg)
    } catch {
      log.warn(`Failed to parse session packet from ${sessionId}`)
      return
    }

    session.retryCount = 0
    this.clearSessionTimeout(sessionId)

    switch (packet.opcode) {
      case TFTPOpcode.ACK:
        await this.handleSessionACK(sessionId, packet)
        break
      case TFTPOpcode.DATA:
        await this.handleSessionDATA(sessionId, packet)
        break
      case TFTPOpcode.ERROR:
        await this.failSession(sessionId, `设备报告错误 (${packet.errorCode}): ${packet.errorMsg || '未知'}`)
        break
      default:
        log.warn(`Unexpected opcode ${packet.opcode} in session ${sessionId}`)
    }
  }

  private async handleSessionACK(sessionId: string, packet: any): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session || session.type !== 'rrq') return

    const ackBlock = packet.blockNumber ?? -1

    const isAckForOack =
      ackBlock === 0 &&
      session.blockNumber === 0 &&
      session.nextReadOffset === 0 &&
      session.pendingDataOffset === 0 &&
      session.pendingDataLength === 0

    if (isAckForOack) {
      session.blockNumber = 0
      await this.sendNextRRQBlock(sessionId)
      return
    }

    if (ackBlock !== session.blockNumber) {
      log.debug(`Ignoring ACK ${ackBlock}, expected ${session.blockNumber}`)
      return
    }

    session.bytesTransferred = session.pendingDataOffset + session.pendingDataLength
    this.updateSessionProgress(sessionId)

    if (session.finalBlockNumber === session.blockNumber) {
      await this.completeSession(sessionId)
      return
    }

    await this.sendNextRRQBlock(sessionId)
  }

  private async sendNextRRQBlock(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session || session.type !== 'rrq' || !session.fileHandle) return

    const blockNumber = nextBlockNumber(session.blockNumber)
    const dataBuffer = Buffer.alloc(session.blksize)

    try {
      const { bytesRead } = await session.fileHandle.read(
        dataBuffer,
        0,
        session.blksize,
        session.nextReadOffset
      )

      const data = dataBuffer.slice(0, bytesRead)
      const packet = PacketBuilder.buildDATA(blockNumber, data)

      session.pendingDataOffset = session.nextReadOffset
      session.pendingDataLength = bytesRead
      session.blockNumber = blockNumber
      session.nextReadOffset += bytesRead

      if (bytesRead < session.blksize) {
        session.finalBlockNumber = blockNumber
      } else {
        session.finalBlockNumber = null
      }

      this.sendSessionPacket(sessionId, packet, `DATA${blockNumber}`)
    } catch (error) {
      log.error('Error reading file for RRQ:', error)
      await this.failSession(sessionId, 'Failed to read file')
    }
  }

  private async handleSessionDATA(sessionId: string, packet: any): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session || session.type !== 'wrq') return

    const block = packet.blockNumber ?? -1
    const data = packet.data || Buffer.alloc(0)
    const expectedBlock = nextBlockNumber(session.blockNumber)

    if (session.completed) {
      if (block === session.blockNumber && session.finalAckPacket) {
        this.sendSessionPacketNoTrack(sessionId, session.finalAckPacket, `ACK duplicate final DATA${block}`)
      }
      return
    }

    if (!session.fileHandle) return

    if (block === session.blockNumber) {
      const ack = PacketBuilder.buildACK(block)
      this.sendSessionPacket(sessionId, ack, `ACK duplicate DATA${block}`)
      return
    }

    if (block !== expectedBlock) {
      log.warn(`Unexpected DATA block ${block}, expected ${expectedBlock}`)
      const ack = PacketBuilder.buildACK(session.blockNumber)
      this.sendSessionPacket(sessionId, ack, `ACK last good block ${session.blockNumber}`)
      return
    }

    try {
      await session.fileHandle.write(data, 0, data.length, session.bytesTransferred)

      session.blockNumber = block
      session.bytesTransferred += data.length

      this.updateSessionProgress(sessionId)

      const ack = PacketBuilder.buildACK(block)

      if (data.length < session.blksize) {
        session.finalAckPacket = Buffer.from(ack)
        await this.sendSessionPacketAsync(sessionId, ack, `ACK final DATA${block}`)
        await this.completeSession(sessionId)
      } else {
        this.sendSessionPacket(sessionId, ack, `ACK DATA${block}`)
      }
    } catch (error) {
      log.error('Error writing file for WRQ:', error)
      await this.failSession(sessionId, 'Failed to write file')
    }
  }

  private sendSessionPacket(sessionId: string, packet: Buffer, description: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    session.lastSentPacket = Buffer.from(packet)

    session.socket.send(packet, session.peerPort, session.peerHost, (err) => {
      if (err) {
        log.error(`Error sending ${description} in session ${sessionId}:`, err)
      }
    })

    this.clearSessionTimeout(sessionId)
    this.setSessionTimeout(sessionId)
  }

  private sendSessionPacketNoTrack(sessionId: string, packet: Buffer, description: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    session.socket.send(packet, session.peerPort, session.peerHost, (err) => {
      if (err) {
        log.error(`Error sending ${description} in session ${sessionId}:`, err)
      }
    })
  }

  private async sendSessionPacketAsync(sessionId: string, packet: Buffer, description: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    session.lastSentPacket = Buffer.from(packet)
    this.clearSessionTimeout(sessionId)

    await new Promise<void>((resolve, reject) => {
      session.socket.send(packet, session.peerPort, session.peerHost, (err) => {
        if (err) {
          log.error(`Error sending ${description} in session ${sessionId}:`, err)
          reject(err)
          return
        }
        resolve()
      })
    })
  }

  private setSessionTimeout(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    session.timeoutId = setTimeout(() => {
      this.handleSessionTimeout(sessionId)
    }, this.timeout)
  }

  private clearSessionTimeout(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (session?.timeoutId) {
      clearTimeout(session.timeoutId)
      session.timeoutId = null
    }
  }

  private handleSessionTimeout(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    session.retryCount++
    if (session.retryCount >= this.retries) {
      this.failSession(sessionId, '传输超时: 已达到最大重试次数').catch(() => {})
      return
    }

    log.warn(`Session ${sessionId} timeout, retry ${session.retryCount}/${this.retries}`)

    if (session.lastSentPacket) {
      session.socket.send(session.lastSentPacket, session.peerPort, session.peerHost, (err) => {
        if (err) {
          log.error(`Error resending packet in session ${sessionId}:`, err)
        }
      })
      this.setSessionTimeout(sessionId)
    }
  }

  private updateSessionProgress(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const now = Date.now()
    const timeDiff = (now - session.lastSpeedTime) / 1000
    const bytesDiff = session.bytesTransferred - session.lastBytesTransferred
    const speed = timeDiff > 0 ? bytesDiff / timeDiff : 0

    session.lastSpeedTime = now
    session.lastBytesTransferred = session.bytesTransferred

    const totalBytes = session.fileSize > 0 ? session.fileSize : session.bytesTransferred

    const progress: ServerTransferProgress = {
      taskId: session.taskId,
      type: session.type === 'rrq' ? 'download' : 'upload',
      filename: session.filename,
      peerHost: session.peerHost,
      bytesTransferred: session.bytesTransferred,
      totalBytes,
      percentage: totalBytes > 0 ? (session.bytesTransferred / totalBytes) * 100 : 0,
      speed,
      blockNumber: session.blockNumber,
    }

    this.emit('progress', progress)
  }

  private async completeSession(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const duration = Date.now() - session.startTime

    try {
      if (session.fileHandle) {
        await session.fileHandle.close()
        session.fileHandle = null
      }
    } catch (e) {
      log.error('Error closing file handle on complete:', e)
    }

    if (session.type === 'wrq') {
      const partPath = session.localPath
      const finalPath = partPath.replace(/\.part$/, '')
      try {
        await fs.promises.rename(partPath, finalPath)
        log.info(`WRQ complete: renamed ${partPath} -> ${finalPath}`)
      } catch (e) {
        log.error(`WRQ complete: failed to rename ${partPath} -> ${finalPath}:`, e)
        await this.failSession(sessionId, `Failed to finalize uploaded file: ${(e as Error).message}`)
        return
      }
    }

    session.completed = true

    const result: ServerTransferResult = {
      taskId: session.taskId,
      type: session.type === 'rrq' ? 'download' : 'upload',
      filename: session.filename,
      peerHost: session.peerHost,
      success: true,
      bytesTransferred: session.bytesTransferred,
      duration,
    }

    this.emit('transfer-complete', result)

    if (session.type === 'wrq' && session.finalAckPacket) {
      this.clearSessionTimeout(sessionId)
      session.lingerTimeoutId = setTimeout(() => {
        const current = this.sessions.get(sessionId)
        if (current) {
          this.cleanupSession(sessionId, current).catch((error) => {
            log.error(`Error cleaning up lingered session ${sessionId}:`, error)
          })
        }
      }, 2000)
    } else {
      await this.cleanupSession(sessionId, session)
    }
    log.info(`Session ${sessionId} completed: ${session.bytesTransferred} bytes in ${(duration / 1000).toFixed(2)}s`)
  }

  private async failSession(sessionId: string, error: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    log.error(`Session ${sessionId} failed: ${error}`)

    try {
      if (session.fileHandle) {
        await session.fileHandle.close()
        session.fileHandle = null
      }
    } catch (e) {
      log.error('Error closing file handle on fail:', e)
    }

    if (session.type === 'wrq') {
      const partPath = session.localPath
      try {
        await fs.promises.unlink(partPath)
        log.info(`WRQ failed: deleted partial file ${partPath}`)
      } catch (error) {
        log.debug('Ignoring partial upload cleanup error:', error)
      }
    }

    const duration = Date.now() - session.startTime

    const result: ServerTransferResult = {
      taskId: session.taskId,
      type: session.type === 'rrq' ? 'download' : 'upload',
      filename: session.filename,
      peerHost: session.peerHost,
      success: false,
      bytesTransferred: session.bytesTransferred,
      duration,
      error,
    }

    this.emit('transfer-error', result)

    await this.cleanupSession(sessionId, session)
  }

  private async cleanupSession(sessionId: string, session: ServerSession): Promise<void> {
    this.clearSessionTimeout(sessionId)
    if (session.lingerTimeoutId) {
      clearTimeout(session.lingerTimeoutId)
      session.lingerTimeoutId = null
    }

    try {
      if (session.fileHandle) {
        await session.fileHandle.close()
      }
    } catch (error) {
      log.debug('Ignoring session file close error during cleanup:', error)
    }

    try {
      session.socket.close()
    } catch (error) {
      log.debug('Ignoring session socket close error during cleanup:', error)
    }

    this.sessions.delete(sessionId)
  }

  private sendErrorTo(host: string, port: number, errorCode: number, errorMsg: string): void {
    if (!this.mainSocket) return
    const packet = PacketBuilder.buildERROR(errorCode, errorMsg)
    this.mainSocket.send(packet, port, host, (err) => {
      if (err) {
        log.error('Error sending ERROR packet:', err)
      }
    })
  }
}

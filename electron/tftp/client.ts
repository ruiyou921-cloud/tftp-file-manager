import dgram from 'dgram'
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import log from 'electron-log'
import { PacketParser, PacketBuilder } from './protocol'
import { TFTPOptions, TransferProgress, TransferResult, TFTPPacket, TFTPOpcode, TFTPErrorCode } from './types'

const DEFAULT_BLKSIZE = 512
const DEFAULT_TIMEOUT = 5000
const DEFAULT_RETRIES = 5
const MAX_BLKSIZE = 65464
const MIN_BLKSIZE = 8

function nextBlockNumber(blockNumber: number): number {
  return (blockNumber + 1) & 0xffff
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const k = 1024
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${units[i]}`
}

interface TransferSession {
  type: 'upload' | 'download'
  localPath: string
  remotePath: string
  fileHandle: fs.promises.FileHandle | null
  fileSize: number
  bytesTransferred: number
  lastProcessedBlock: number
  expectedAckBlock: number | null
  expectedDataBlock: number
  pendingDataOffset: number
  pendingDataLength: number
  pendingDataBlock: number
  nextReadOffset: number
  finalBlockNumber: number | null
  retryCount: number
  timeoutId: NodeJS.Timeout | null
  startTime: number
  lastBytesTransferred: number
  lastSpeedTime: number
  transferPort: number
  transferHost: string
  transferPeerLocked: boolean
  taskId: string
  negotiatedBlksize: number
  requestedBlksize: number
  lastSentPacket: Buffer | null
  lastSentDescription: string
  lastSentHost: string
  lastSentPort: number
  useOptions: boolean
  partFilePath: string | null
}

export class TFTPClient extends EventEmitter {
  private socket: dgram.Socket | null = null
  private host = ''
  private port = 69
  private options: TFTPOptions = {}
  private blksize = DEFAULT_BLKSIZE
  private timeout = DEFAULT_TIMEOUT
  private retries = DEFAULT_RETRIES
  private currentTransfer: TransferSession | null = null
  private enableOptions: boolean = false

  constructor() {
    super()
  }

  async connect(host: string, port: number = 69, options?: TFTPOptions): Promise<void> {
    this.host = host
    this.port = port
    this.options = options || {}

    this.blksize = Math.min(this.options.blksize || DEFAULT_BLKSIZE, MAX_BLKSIZE)
    this.timeout = this.options.timeout || DEFAULT_TIMEOUT
    this.retries = this.options.retries || DEFAULT_RETRIES
    this.enableOptions = this.options.enableOptions === true

    if (this.socket) {
      try {
        this.socket.close()
      } catch (error) {
        log.debug('Ignoring socket close error before reconnect:', error)
      }
    }

    this.socket = dgram.createSocket('udp4')

    this.socket.on('error', (err) => {
      log.error('Socket error:', err)
      this.emit('error', err)
    })

    this.socket.on('message', (msg, rinfo) => {
      this.handleMessage(msg, rinfo)
    })

    await new Promise<void>((resolve) => {
      this.socket!.bind(() => resolve())
    })

    log.info(`TFTP client configured, target: ${host}:${port}`)
  }

  disconnect(): void {
    if (this.currentTransfer) {
      this.cancelTransfer().catch((error) => {
        log.error('Error cancelling transfer during disconnect:', error)
      })
    }

    if (this.socket) {
      this.socket.close()
      this.socket = null
    }
  }

  async upload(localPath: string, remotePath: string, taskId?: string): Promise<TransferResult> {
    if (!this.socket) {
      throw new Error('上传失败: 未连接到TFTP服务器，请先建立连接')
    }
    if (this.currentTransfer) {
      throw new Error(
        `上传失败: 当前有正在进行的${this.currentTransfer.type}任务 ` +
        `(${this.currentTransfer.remotePath})，请等待完成或取消后重试`
      )
    }

    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(localPath)
    } catch (error) {
      throw new Error(`上传失败: 无法访问本地文件 "${localPath}" - ${(error as Error).message}`)
    }

    if (!stat.isFile()) {
      throw new Error(`上传失败: "${localPath}" 不是一个有效的文件`)
    }

    let fileHandle: fs.promises.FileHandle
    try {
      fileHandle = await fs.promises.open(localPath, 'r')
    } catch (error) {
      throw new Error(`上传失败: 无法打开本地文件 "${localPath}" - ${(error as Error).message}`)
    }

    const fileSize = stat.size
    log.info(
      `开始上传: 本地文件="${localPath}" (${fileSize} bytes), ` +
      `远程路径="${remotePath}", taskId=${taskId || 'auto'}`
    )

    this.currentTransfer = {
      type: 'upload',
      localPath,
      remotePath,
      fileHandle,
      fileSize,
      bytesTransferred: 0,
      lastProcessedBlock: 0,
      expectedAckBlock: 0,
      expectedDataBlock: 1,
      pendingDataOffset: 0,
      pendingDataLength: 0,
      pendingDataBlock: 0,
      nextReadOffset: 0,
      finalBlockNumber: null,
      retryCount: 0,
      timeoutId: null,
      startTime: Date.now(),
      lastBytesTransferred: 0,
      lastSpeedTime: Date.now(),
      transferPort: this.port,
      transferHost: this.host,
      transferPeerLocked: false,
      taskId: taskId || '',
      negotiatedBlksize: this.blksize,
      requestedBlksize: this.blksize,
      lastSentPacket: null,
      lastSentDescription: '',
      lastSentHost: this.host,
      lastSentPort: this.port,
      useOptions: this.enableOptions,
      partFilePath: null,
    }

    return new Promise((resolve) => {
      const cleanup = (result: TransferResult) => {
        this.removeListener('transfer-complete', onComplete)
        this.removeListener('transfer-error', onError)
        resolve(result)
      }

      const onComplete = (result: TransferResult) => cleanup(result)
      const onError = (error: Error) => {
        cleanup({ success: false, bytesTransferred: 0, duration: 0, error: error.message })
      }

      this.once('transfer-complete', onComplete)
      this.once('transfer-error', onError)

      this.startUpload()
    })
  }

  async download(remotePath: string, localPath: string, taskId?: string): Promise<TransferResult> {
    if (!this.socket) {
      throw new Error('下载失败: 未连接到TFTP服务器，请先建立连接')
    }
    if (this.currentTransfer) {
      throw new Error(
        `下载失败: 当前有正在进行的${this.currentTransfer.type}任务 ` +
        `(${this.currentTransfer.remotePath})，请等待完成或取消后重试`
      )
    }

    const dir = path.dirname(localPath)
    try {
      await fs.promises.mkdir(dir, { recursive: true })
    } catch (error) {
      throw new Error(`下载失败: 无法创建本地目录 "${dir}" - ${(error as Error).message}`)
    }

    const partFilePath = localPath + '.part'

    let fileHandle: fs.promises.FileHandle
    try {
      fileHandle = await fs.promises.open(partFilePath, 'w')
    } catch (error) {
      throw new Error(`下载失败: 无法创建临时文件 "${partFilePath}" - ${(error as Error).message}`)
    }

    log.info(
      `开始下载: 远程路径="${remotePath}", 本地保存="${localPath}" (.part="${partFilePath}"), taskId=${taskId || 'auto'}`
    )

    this.currentTransfer = {
      type: 'download',
      localPath,
      remotePath,
      fileHandle,
      fileSize: 0,
      bytesTransferred: 0,
      lastProcessedBlock: 0,
      expectedAckBlock: null,
      expectedDataBlock: 1,
      pendingDataOffset: 0,
      pendingDataLength: 0,
      pendingDataBlock: 0,
      nextReadOffset: 0,
      finalBlockNumber: null,
      retryCount: 0,
      timeoutId: null,
      startTime: Date.now(),
      lastBytesTransferred: 0,
      lastSpeedTime: Date.now(),
      transferPort: this.port,
      transferHost: this.host,
      transferPeerLocked: false,
      taskId: taskId || '',
      negotiatedBlksize: this.blksize,
      requestedBlksize: this.blksize,
      lastSentPacket: null,
      lastSentDescription: '',
      lastSentHost: this.host,
      lastSentPort: this.port,
      useOptions: this.enableOptions,
      partFilePath,
    }

    return new Promise((resolve) => {
      const cleanup = (result: TransferResult) => {
        this.removeListener('transfer-complete', onComplete)
        this.removeListener('transfer-error', onError)
        resolve(result)
      }

      const onComplete = (result: TransferResult) => cleanup(result)
      const onError = (error: Error) => {
        cleanup({ success: false, bytesTransferred: 0, duration: 0, error: error.message })
      }

      this.once('transfer-complete', onComplete)
      this.once('transfer-error', onError)

      this.startDownload()
    })
  }

  async cancelTransfer(): Promise<void> {
    if (!this.currentTransfer) return

    await this.cleanupTransfer()
    this.emit('transfer-cancelled')
  }

  private startUpload(): void {
    if (!this.currentTransfer || !this.socket) return

    if (this.currentTransfer.useOptions) {
      const options: Record<string, string> = {
        blksize: this.currentTransfer.requestedBlksize.toString(),
        tsize: this.currentTransfer.fileSize.toString(),
      }
      const packet = PacketBuilder.buildWRQ(this.currentTransfer.remotePath, 'octet', options)
      this.sendTrackedPacket(packet, this.host, this.port, 'WRQ with options')
    } else {
      const packet = PacketBuilder.buildWRQ(this.currentTransfer.remotePath, 'octet')
      this.sendTrackedPacket(packet, this.host, this.port, 'WRQ')
    }
  }

  private startDownload(): void {
    if (!this.currentTransfer || !this.socket) return

    if (this.currentTransfer.useOptions) {
      const options: Record<string, string> = {
        blksize: this.currentTransfer.requestedBlksize.toString(),
      }
      const packet = PacketBuilder.buildRRQ(this.currentTransfer.remotePath, 'octet', options)
      this.sendTrackedPacket(packet, this.host, this.port, 'RRQ with options')
    } else {
      const packet = PacketBuilder.buildRRQ(this.currentTransfer.remotePath, 'octet')
      this.sendTrackedPacket(packet, this.host, this.port, 'RRQ')
    }
  }

  private retryWithoutOptions(): void {
    if (!this.currentTransfer || !this.socket) return

    this.currentTransfer.useOptions = false
    this.currentTransfer.negotiatedBlksize = DEFAULT_BLKSIZE
    this.currentTransfer.retryCount = 0

    if (this.currentTransfer.type === 'upload') {
      const packet = PacketBuilder.buildWRQ(this.currentTransfer.remotePath, 'octet')
      this.sendTrackedPacket(packet, this.host, this.port, 'WRQ (no options fallback)')
    } else {
      const packet = PacketBuilder.buildRRQ(this.currentTransfer.remotePath, 'octet')
      this.sendTrackedPacket(packet, this.host, this.port, 'RRQ (no options fallback)')
    }
  }

  private async handleMessage(msg: Buffer, rinfo: dgram.RemoteInfo): Promise<void> {
    if (!this.currentTransfer) return

    try {
      const packet = PacketParser.parse(msg)
      log.debug('Received packet:', packet)

      if (!this.validateTransferPeer(rinfo)) {
        return
      }

      switch (packet.opcode) {
        case TFTPOpcode.OACK:
          await this.handleOack(packet, rinfo)
          break
        case TFTPOpcode.ACK:
          await this.handleAck(packet, rinfo)
          break
        case TFTPOpcode.DATA:
          await this.handleData(packet, rinfo)
          break
        case TFTPOpcode.ERROR:
          await this.handleError(packet)
          break
        default:
          log.warn('Unexpected packet:', packet)
      }
    } catch (error) {
      log.error('Error parsing packet:', error)
    }
  }

  private validateTransferPeer(rinfo: dgram.RemoteInfo): boolean {
    if (!this.currentTransfer) {
      return false
    }

    if (!this.currentTransfer.transferPeerLocked) {
      this.currentTransfer.transferHost = rinfo.address
      this.currentTransfer.transferPort = rinfo.port
      this.currentTransfer.transferPeerLocked = true
      return true
    }

    const matched =
      this.currentTransfer.transferHost === rinfo.address &&
      this.currentTransfer.transferPort === rinfo.port

    if (!matched) {
      log.warn(
        `Ignoring packet from unexpected peer ${rinfo.address}:${rinfo.port}, expecting ${this.currentTransfer.transferHost}:${this.currentTransfer.transferPort}`
      )
    }

    return matched
  }

  private applyOackOptions(packet: TFTPPacket): void {
    if (!this.currentTransfer || !packet.options) return

    const blksizeRaw = packet.options.blksize
    if (blksizeRaw) {
      const parsed = Number.parseInt(blksizeRaw, 10)
      if (Number.isFinite(parsed) && parsed >= MIN_BLKSIZE) {
        this.currentTransfer.negotiatedBlksize = Math.min(
          parsed,
          this.currentTransfer.requestedBlksize,
          MAX_BLKSIZE
        )
      }
    }

    const tsizeRaw = packet.options.tsize
    if (tsizeRaw) {
      const parsed = Number.parseInt(tsizeRaw, 10)
      if (Number.isFinite(parsed) && parsed >= 0) {
        if (this.currentTransfer.type === 'download') {
          this.currentTransfer.fileSize = parsed
        }
      }
    }
  }

  private isWaitingForInitialUploadAck(): boolean {
    return this.currentTransfer?.type === 'upload' &&
      this.currentTransfer.expectedAckBlock === 0 &&
      this.currentTransfer.nextReadOffset === 0 &&
      this.currentTransfer.pendingDataOffset === 0 &&
      this.currentTransfer.pendingDataLength === 0
  }

  private async handleOack(packet: TFTPPacket, rinfo: dgram.RemoteInfo): Promise<void> {
    if (!this.currentTransfer) return

    this.applyOackOptions(packet)
    this.currentTransfer.retryCount = 0
    this.clearTimeout()

    if (this.currentTransfer.type === 'upload') {
      if (!this.isWaitingForInitialUploadAck()) {
        log.warn('Ignoring OACK after upload data phase started')
        return
      }
      await this.sendNextUploadBlock()
      return
    }

    const ack = PacketBuilder.buildACK(0)
    this.sendTrackedPacket(ack, rinfo.address, rinfo.port, 'ACK0 after OACK')
  }

  private async handleAck(packet: TFTPPacket, rinfo: dgram.RemoteInfo): Promise<void> {
    if (!this.currentTransfer || this.currentTransfer.type !== 'upload') return

    const ackBlock = packet.blockNumber ?? -1

    if (this.currentTransfer.expectedAckBlock === 0 && this.isWaitingForInitialUploadAck()) {
      if (ackBlock !== 0) {
        log.warn(`Unexpected initial ACK block: ${ackBlock}, expected ACK0`)
        return
      }

      this.currentTransfer.retryCount = 0
      this.clearTimeout()
      await this.sendNextUploadBlock()
      return
    }

    if (this.currentTransfer.expectedAckBlock === null) {
      log.warn(`Unexpected ACK block: ${ackBlock}, no ACK is currently expected`)
      return
    }

    if (ackBlock === this.currentTransfer.lastProcessedBlock) {
      log.debug(`Duplicate ACK block ${ackBlock}, ignored`)
      return
    }

    if (ackBlock !== this.currentTransfer.expectedAckBlock) {
      log.warn(
        `Unexpected ACK block: ${ackBlock}, expected: ${this.currentTransfer.expectedAckBlock}`
      )
      return
    }

    this.currentTransfer.retryCount = 0
    this.clearTimeout()

    this.currentTransfer.lastProcessedBlock = ackBlock
    this.currentTransfer.nextReadOffset =
      this.currentTransfer.pendingDataOffset + this.currentTransfer.pendingDataLength
    this.currentTransfer.bytesTransferred = this.currentTransfer.nextReadOffset
    this.currentTransfer.expectedAckBlock = null

    this.updateProgress()

    if (this.currentTransfer.finalBlockNumber === ackBlock) {
      await this.completeTransfer()
      return
    }

    await this.sendNextUploadBlock(rinfo.address, rinfo.port)
  }

  private async handleData(packet: TFTPPacket, rinfo: dgram.RemoteInfo): Promise<void> {
    if (!this.currentTransfer || this.currentTransfer.type !== 'download' || !this.currentTransfer.fileHandle) {
      return
    }

    const block = packet.blockNumber ?? -1
    const data = packet.data || Buffer.alloc(0)
    const expectedBlock = this.currentTransfer.expectedDataBlock

    if (block === this.currentTransfer.lastProcessedBlock) {
      const duplicateAck = PacketBuilder.buildACK(block)
      this.sendTrackedPacket(duplicateAck, rinfo.address, rinfo.port, `ACK duplicate DATA${block}`)
      return
    }

    if (block !== expectedBlock) {
      log.warn(`Unexpected DATA block: ${block}, expected: ${expectedBlock}`)
      const ack = PacketBuilder.buildACK(this.currentTransfer.lastProcessedBlock)
      this.sendTrackedPacket(
        ack,
        rinfo.address,
        rinfo.port,
        `ACK last good block ${this.currentTransfer.lastProcessedBlock}`
      )
      return
    }

    this.currentTransfer.retryCount = 0
    this.clearTimeout()

    try {
      await this.currentTransfer.fileHandle.write(
        data,
        0,
        data.length,
        this.currentTransfer.bytesTransferred
      )

      this.currentTransfer.bytesTransferred += data.length
      this.currentTransfer.lastProcessedBlock = block
      this.currentTransfer.expectedDataBlock = nextBlockNumber(block)

      this.updateProgress()

      const ack = PacketBuilder.buildACK(block)
      this.sendTrackedPacket(ack, rinfo.address, rinfo.port, `ACK DATA${block}`)

      if (data.length < this.currentTransfer.negotiatedBlksize) {
        await this.completeTransfer()
      }
    } catch (error) {
      log.error('Error writing file:', error)
      await this.failTransfer(new Error('Failed to write file'))
    }
  }

  private async handleError(packet: TFTPPacket): Promise<void> {
    const errorCode = packet.errorCode || 0
    const errorMsg = packet.errorMsg || PacketBuilder.getErrorMessage(errorCode)

    if (errorCode === TFTPErrorCode.INVALID_OPTIONS && this.currentTransfer?.useOptions) {
      log.warn('Server rejected options, retrying without options')
      this.clearTimeout()
      this.retryWithoutOptions()
      return
    }

    const errorContext = this.currentTransfer
      ? `${this.currentTransfer.type} ${this.currentTransfer.remotePath}`
      : 'unknown transfer'

    log.error(`TFTP error in ${errorContext}: [${errorCode}] ${errorMsg}`)

    const readableError = new Error(
      `TFTP协议错误 (${errorCode}): ${errorMsg}` +
      (this.currentTransfer ? ` - 操作: ${this.currentTransfer.type}, 文件: ${this.currentTransfer.remotePath}` : '')
    )

    await this.failTransfer(readableError)
  }

  private async sendNextUploadBlock(host?: string, port?: number): Promise<void> {
    if (!this.currentTransfer || this.currentTransfer.type !== 'upload' || !this.currentTransfer.fileHandle) {
      return
    }

    const blockNumber = nextBlockNumber(this.currentTransfer.lastProcessedBlock)
    const dataBuffer = Buffer.alloc(this.currentTransfer.negotiatedBlksize)

    try {
      const { bytesRead } = await this.currentTransfer.fileHandle.read(
        dataBuffer,
        0,
        this.currentTransfer.negotiatedBlksize,
        this.currentTransfer.nextReadOffset
      )

      const data = dataBuffer.slice(0, bytesRead)
      const packet = PacketBuilder.buildDATA(blockNumber, data)

      this.currentTransfer.pendingDataOffset = this.currentTransfer.nextReadOffset
      this.currentTransfer.pendingDataLength = bytesRead
      this.currentTransfer.pendingDataBlock = blockNumber
      this.currentTransfer.expectedAckBlock = blockNumber

      if (bytesRead < this.currentTransfer.negotiatedBlksize) {
        this.currentTransfer.finalBlockNumber = blockNumber
      } else {
        this.currentTransfer.finalBlockNumber = null
      }

      this.sendTrackedPacket(
        packet,
        host || this.currentTransfer.transferHost,
        port || this.currentTransfer.transferPort,
        `DATA${blockNumber}`
      )
    } catch (error) {
      log.error('Error reading file:', error)
      await this.failTransfer(new Error('Failed to read file'))
    }
  }

  private sendTrackedPacket(packet: Buffer, host: string, port: number, description: string): void {
    if (!this.currentTransfer) return

    this.currentTransfer.lastSentPacket = Buffer.from(packet)
    this.currentTransfer.lastSentDescription = description
    this.currentTransfer.lastSentHost = host
    this.currentTransfer.lastSentPort = port

    this.sendPacket(packet, host, port)

    this.clearTimeout()
    this.setTimeout()
  }

  private resendLastPacket(): void {
    if (!this.currentTransfer || !this.currentTransfer.lastSentPacket) {
      return
    }

    log.warn(`Resending packet: ${this.currentTransfer.lastSentDescription}`)
    this.sendPacket(
      this.currentTransfer.lastSentPacket,
      this.currentTransfer.lastSentHost,
      this.currentTransfer.lastSentPort
    )

    this.clearTimeout()
    this.setTimeout()
  }

  private sendPacket(packet: Buffer, host: string, port: number): void {
    if (!this.socket) return

    this.socket.send(packet, port, host, (err) => {
      if (err) {
        log.error('Error sending packet:', err)
      }
    })
  }

  private setTimeout(): void {
    if (!this.currentTransfer) return

    this.currentTransfer.timeoutId = setTimeout(() => {
      this.handleTimeout()
    }, this.timeout)
  }

  private clearTimeout(): void {
    if (this.currentTransfer?.timeoutId) {
      clearTimeout(this.currentTransfer.timeoutId)
      this.currentTransfer.timeoutId = null
    }
  }

  private handleTimeout(): void {
    if (!this.currentTransfer) return

    this.currentTransfer.retryCount++
    const maxRetries = this.retries
    log.warn(
      `传输超时 (${this.currentTransfer.type}) ${this.currentTransfer.remotePath}: ` +
      `重试 ${this.currentTransfer.retryCount}/${maxRetries}, ` +
      `已传输: ${this.currentTransfer.bytesTransferred} bytes`
    )

    if (this.currentTransfer.retryCount >= maxRetries) {
      const timeoutError = new Error(
        `传输超时: 已达到最大重试次数 (${maxRetries}次)。` +
        `可能原因: 网络不稳定、设备无响应、或防火墙阻止。` +
        (this.currentTransfer ? ` - 操作: ${this.currentTransfer.type}, 已传输: ${this.currentTransfer.bytesTransferred} bytes` : '')
      )
      this.failTransfer(timeoutError).catch((error) => {
        log.error('Error while failing timed out transfer:', error)
      })
      return
    }

    this.resendLastPacket()
  }

  private updateProgress(): void {
    if (!this.currentTransfer) return

    const now = Date.now()
    const timeDiff = (now - this.currentTransfer.lastSpeedTime) / 1000
    const bytesDiff = this.currentTransfer.bytesTransferred - this.currentTransfer.lastBytesTransferred
    const speed = timeDiff > 0 ? bytesDiff / timeDiff : 0

    this.currentTransfer.lastSpeedTime = now
    this.currentTransfer.lastBytesTransferred = this.currentTransfer.bytesTransferred

    const totalBytes =
      this.currentTransfer.fileSize > 0
        ? this.currentTransfer.fileSize
        : this.currentTransfer.bytesTransferred

    const progress: TransferProgress = {
      taskId: this.currentTransfer.taskId,
      bytesTransferred: this.currentTransfer.bytesTransferred,
      totalBytes,
      percentage:
        totalBytes > 0
          ? (this.currentTransfer.bytesTransferred / totalBytes) * 100
          : 0,
      speed,
      blockNumber: this.currentTransfer.lastProcessedBlock,
    }

    this.emit('progress', progress)
  }

  private async completeTransfer(): Promise<void> {
    if (!this.currentTransfer) return

    const duration = Date.now() - this.currentTransfer.startTime
    const speed = duration > 0 ? (this.currentTransfer.bytesTransferred / duration) * 1000 : 0
    const result: TransferResult = {
      success: true,
      bytesTransferred: this.currentTransfer.bytesTransferred,
      duration,
    }

    log.info(
      `传输完成 (${this.currentTransfer.type}): ` +
      `${this.currentTransfer.bytesTransferred} bytes in ${(duration / 1000).toFixed(2)}s, ` +
      `速度: ${formatBytes(speed)}/s`
    )

    try {
      if (this.currentTransfer.fileHandle) {
        await this.currentTransfer.fileHandle.close()
        this.currentTransfer.fileHandle = null
      }
    } catch (e) {
      log.error('Error closing file handle on complete:', e)
    }

    if (this.currentTransfer.partFilePath) {
      try {
        await fs.promises.rename(this.currentTransfer.partFilePath, this.currentTransfer.localPath)
        log.info(`Renamed ${this.currentTransfer.partFilePath} -> ${this.currentTransfer.localPath}`)
      } catch (e) {
        log.error(`Failed to rename ${this.currentTransfer.partFilePath} -> ${this.currentTransfer.localPath}:`, e)
        await this.failTransfer(new Error(`Failed to finalize downloaded file: ${(e as Error).message}`))
        return
      }
    }

    this.emit('transfer-complete', result)
    this.currentTransfer.fileHandle = null
    this.currentTransfer.partFilePath = null
    await this.cleanupTransfer()
  }

  private async failTransfer(error: Error): Promise<void> {
    if (!this.currentTransfer) return

    log.error(
      `传输失败 (${this.currentTransfer.type}): ${error.message}` +
      ` - 已传输: ${this.currentTransfer.bytesTransferred} bytes`
    )

    try {
      if (this.currentTransfer.fileHandle) {
        await this.currentTransfer.fileHandle.close()
        this.currentTransfer.fileHandle = null
      }
    } catch (e) {
      log.error('Error closing file handle on fail:', e)
    }

    if (this.currentTransfer.partFilePath) {
      try {
        await fs.promises.unlink(this.currentTransfer.partFilePath)
        log.info(`Deleted partial file: ${this.currentTransfer.partFilePath}`)
      } catch (unlinkError) {
        log.debug('Ignoring partial file cleanup error:', unlinkError)
      }
      this.currentTransfer.partFilePath = null
    } else if (this.currentTransfer.type === 'download' && this.currentTransfer.bytesTransferred === 0) {
      try {
        await fs.promises.unlink(this.currentTransfer.localPath)
        log.info(`Deleted empty file: ${this.currentTransfer.localPath}`)
      } catch (unlinkError) {
        log.debug('Ignoring empty file cleanup error:', unlinkError)
      }
    }

    this.emit('transfer-error', error)
    await this.cleanupTransfer()
  }

  private async cleanupTransfer(): Promise<void> {
    if (!this.currentTransfer) return

    this.clearTimeout()

    try {
      if (this.currentTransfer.fileHandle) {
        await this.currentTransfer.fileHandle.close()
      }
    } catch (e) {
      log.error('Error closing file:', e)
    }

    this.currentTransfer = null
  }
}

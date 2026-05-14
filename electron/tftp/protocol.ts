import { TFTPOpcode, TFTPPacket, TFTPErrorCode } from './types'

export class PacketParser {
  static parse(buffer: Buffer): TFTPPacket {
    if (buffer.length < 2) {
      throw new Error('Packet too short')
    }

    const opcode = buffer.readUInt16BE(0) as TFTPOpcode

    switch (opcode) {
      case TFTPOpcode.RRQ:
      case TFTPOpcode.WRQ:
        return this.parseRequest(buffer, opcode)
      case TFTPOpcode.DATA:
        return this.parseData(buffer)
      case TFTPOpcode.ACK:
        return this.parseAck(buffer)
      case TFTPOpcode.ERROR:
        return this.parseError(buffer)
      case TFTPOpcode.OACK:
        return this.parseOack(buffer)
      default:
        throw new Error(`Unknown opcode: ${opcode}`)
    }
  }

  private static parseRequest(buffer: Buffer, opcode: TFTPOpcode): TFTPPacket {
    let offset = 2
    const parts: string[] = []

    while (offset < buffer.length) {
      const nullIndex = buffer.indexOf(0, offset)
      if (nullIndex === -1) break

      const part = buffer.toString('utf8', offset, nullIndex)
      parts.push(part)
      offset = nullIndex + 1
    }

    if (parts.length < 2) {
      throw new Error('Invalid request packet')
    }

    const filename = parts[0]
    const mode = parts[1]
    const options: Record<string, string> = {}

    for (let i = 2; i < parts.length - 1; i += 2) {
      options[parts[i].toLowerCase()] = parts[i + 1]
    }

    return { opcode, filename, mode, options }
  }

  private static parseData(buffer: Buffer): TFTPPacket {
    if (buffer.length < 4) {
      throw new Error('DATA packet too short')
    }

    const blockNumber = buffer.readUInt16BE(2)
    const data = buffer.slice(4)

    return { opcode: TFTPOpcode.DATA, blockNumber, data }
  }

  private static parseAck(buffer: Buffer): TFTPPacket {
    if (buffer.length < 4) {
      throw new Error('ACK packet too short')
    }

    const blockNumber = buffer.readUInt16BE(2)

    return { opcode: TFTPOpcode.ACK, blockNumber }
  }

  private static parseError(buffer: Buffer): TFTPPacket {
    if (buffer.length < 5) {
      throw new Error('ERROR packet too short')
    }

    const errorCode = buffer.readUInt16BE(2)
    const errorMsg = buffer.toString('utf8', 4, buffer.length - 1)

    return { opcode: TFTPOpcode.ERROR, errorCode, errorMsg }
  }

  private static parseOack(buffer: Buffer): TFTPPacket {
    let offset = 2
    const options: Record<string, string> = {}

    while (offset < buffer.length) {
      const nullIndex = buffer.indexOf(0, offset)
      if (nullIndex === -1) break

      const key = buffer.toString('utf8', offset, nullIndex).toLowerCase()
      offset = nullIndex + 1

      const valueNullIndex = buffer.indexOf(0, offset)
      if (valueNullIndex === -1) break

      const value = buffer.toString('utf8', offset, valueNullIndex)
      offset = valueNullIndex + 1

      options[key] = value
    }

    return { opcode: TFTPOpcode.OACK, options }
  }
}

export class PacketBuilder {
  static buildRRQ(filename: string, mode: string = 'octet', options?: Record<string, string>): Buffer {
    return this.buildRequest(TFTPOpcode.RRQ, filename, mode, options)
  }

  static buildWRQ(filename: string, mode: string = 'octet', options?: Record<string, string>): Buffer {
    return this.buildRequest(TFTPOpcode.WRQ, filename, mode, options)
  }

  private static buildRequest(opcode: TFTPOpcode, filename: string, mode: string, options?: Record<string, string>): Buffer {
    const parts: Buffer[] = [
      Buffer.from([0, opcode]),
      Buffer.from(filename, 'utf8'),
      Buffer.from([0]),
      Buffer.from(mode, 'utf8'),
      Buffer.from([0]),
    ]

    if (options) {
      for (const [key, value] of Object.entries(options)) {
        parts.push(Buffer.from(key, 'utf8'))
        parts.push(Buffer.from([0]))
        parts.push(Buffer.from(value, 'utf8'))
        parts.push(Buffer.from([0]))
      }
    }

    return Buffer.concat(parts)
  }

  static buildDATA(blockNumber: number, data: Buffer): Buffer {
    const header = Buffer.alloc(4)
    header.writeUInt16BE(TFTPOpcode.DATA, 0)
    header.writeUInt16BE(blockNumber, 2)
    return Buffer.concat([header, data])
  }

  static buildACK(blockNumber: number): Buffer {
    const buffer = Buffer.alloc(4)
    buffer.writeUInt16BE(TFTPOpcode.ACK, 0)
    buffer.writeUInt16BE(blockNumber, 2)
    return buffer
  }

  static buildERROR(errorCode: number, errorMsg: string): Buffer {
    const parts: Buffer[] = [
      Buffer.from([0, TFTPOpcode.ERROR]),
      Buffer.from([0, errorCode]),
      Buffer.from(errorMsg, 'utf8'),
      Buffer.from([0]),
    ]
    return Buffer.concat(parts)
  }

  static getErrorMessage(code: number): string {
    const messages: Record<number, string> = {
      [TFTPErrorCode.NOT_DEFINED]: '未定义错误',
      [TFTPErrorCode.FILE_NOT_FOUND]: '文件未找到',
      [TFTPErrorCode.ACCESS_VIOLATION]: '访问被拒绝',
      [TFTPErrorCode.DISK_FULL]: '磁盘空间不足',
      [TFTPErrorCode.ILLEGAL_OPERATION]: '非法操作',
      [TFTPErrorCode.UNKNOWN_TID]: '未知的传输ID',
      [TFTPErrorCode.FILE_EXISTS]: '文件已存在',
      [TFTPErrorCode.NO_SUCH_USER]: '用户不存在',
      [TFTPErrorCode.INVALID_OPTIONS]: '无效的选项',
    }
    return messages[code] || '未知错误'
  }
}

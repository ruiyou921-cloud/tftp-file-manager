import fs from 'fs'
import path from 'path'
import { FileInfo } from './types'

export class FileManager {
  async listDirectory(dirPath: string): Promise<FileInfo[]> {
    try {
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true })

      const files: FileInfo[] = await Promise.all(
        entries.map(async (entry): Promise<FileInfo> => {
          const fullPath = path.join(dirPath, entry.name)
          const stat = entry.isSymbolicLink()
            ? await fs.promises.stat(fullPath)
            : await fs.promises.lstat(fullPath)

          return {
            name: entry.name,
            path: fullPath,
            isDirectory: entry.isDirectory(),
            size: stat.size,
            modifiedTime: stat.mtime,
          }
        })
      )

      return files.sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1
        if (!a.isDirectory && b.isDirectory) return 1
        return a.name.localeCompare(b.name)
      })
    } catch (error: any) {
      throw new Error(`Failed to list directory: ${error.message}`)
    }
  }

  async getHomeDirectory(): Promise<string> {
    return process.env.USERPROFILE || process.env.HOME || '/'
  }

  async getDrives(): Promise<string[]> {
    if (process.platform === 'win32') {
      const drives: string[] = []
      for (let i = 65; i <= 90; i++) {
        const drive = String.fromCharCode(i) + ':\\'
        try {
          await fs.promises.access(drive, fs.constants.R_OK)
          drives.push(drive)
        } catch {
          // Drive not accessible
        }
      }
      return drives
    }
    return ['/']
  }

  async createDirectory(dirPath: string): Promise<void> {
    await fs.promises.mkdir(dirPath, { recursive: true })
  }

  async deleteFile(filePath: string): Promise<void> {
    await fs.promises.unlink(filePath)
  }

  async deleteDirectory(dirPath: string): Promise<void> {
    await fs.promises.rm(dirPath, { recursive: true, force: true })
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    await fs.promises.rename(oldPath, newPath)
  }

  async exists(filePath: string): Promise<boolean> {
    try {
      await fs.promises.access(filePath, fs.constants.F_OK)
      return true
    } catch {
      return false
    }
  }

  async getStats(filePath: string): Promise<fs.Stats> {
    return await fs.promises.stat(filePath)
  }
}

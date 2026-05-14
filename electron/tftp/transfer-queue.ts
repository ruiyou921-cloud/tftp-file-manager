import { EventEmitter } from 'events'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { TFTPClient } from './client'
import { TransferTask } from './types'

export class TransferQueue extends EventEmitter {
  private queue: TransferTask[] = []
  private client: TFTPClient
  private activeTaskId: string | null = null
  private processing: boolean = false
  private activeCancellationReject: ((reason?: any) => void) | null = null

  constructor(client: TFTPClient) {
    super()
    this.client = client

    log.info('TransferQueue initialized with serial execution model')

    this.client.on('progress', (progress: any) => {
      const task = this.queue.find(t => t.id === progress.taskId && t.status === 'running')
      if (task) {
        task.bytesTransferred = progress.bytesTransferred
        task.totalBytes = progress.totalBytes
        task.progress = progress.percentage
        task.speed = progress.speed
        this.emit('taskUpdate', task)
      }
    })
  }

  add(taskData: Omit<TransferTask, 'id' | 'status' | 'progress' | 'bytesTransferred' | 'totalBytes'>): string {
    const task: TransferTask = {
      ...taskData,
      id: uuidv4(),
      status: 'pending',
      progress: 0,
      bytesTransferred: 0,
      totalBytes: 0,
    }

    this.queue.push(task)
    log.debug(`Task added to queue: ${task.id} (${task.type}) ${task.source} -> ${task.target}, queue size: ${this.queue.length}`)
    this.emit('taskUpdate', task)
    void this.processQueue()

    return task.id
  }

  pause(taskId: string): void {
    log.warn(`Pause requested for task ${taskId} - TFTP protocol does not support real pause, converting to cancel`)
    this.cancel(taskId)
  }

  resume(taskId: string): void {
    const task = this.queue.find(t => t.id === taskId)
    if (task && task.status === 'paused') {
      log.info(`Resuming task ${taskId}`)
      task.status = 'pending'
      this.emit('taskUpdate', task)
      void this.processQueue()
    }
  }

  cancel(taskId: string): void {
    const task = this.queue.find(t => t.id === taskId)
    if (!task) return

    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
      return
    }

    log.info(`Cancelling task ${taskId} (${task.type})`)
    task.status = 'cancelled'
    task.endTime = new Date()
    this.emit('taskUpdate', task)

    if (task.id === this.activeTaskId) {
      log.debug(`Active task ${taskId} is being cancelled, triggering client cancellation`)
      this.activeCancellationReject?.(new Error('Transfer cancelled'))
      this.activeCancellationReject = null
      void this.client.cancelTransfer()
    }

    void this.processQueue()
  }

  retry(taskId: string): void {
    const task = this.queue.find(t => t.id === taskId)
    if (task && (task.status === 'failed' || task.status === 'cancelled')) {
      log.info(`Retrying task ${taskId} (${task.type})`)
      task.status = 'pending'
      task.progress = 0
      task.bytesTransferred = 0
      task.error = undefined
      task.startTime = undefined
      task.endTime = undefined
      this.emit('taskUpdate', task)
      void this.processQueue()
    }
  }

  remove(taskId: string): void {
    const index = this.queue.findIndex(t => t.id === taskId)
    if (index !== -1) {
      const task = this.queue[index]
      if (task.status === 'running') {
        this.cancel(taskId)
      }
      this.queue.splice(index, 1)
    }
  }

  getQueue(): TransferTask[] {
    return [...this.queue]
  }

  clear(): void {
    this.queue.forEach(task => {
      if (task.status === 'running') {
        this.cancel(task.id)
      }
    })
    this.queue = []
  }

  private async processQueue(): Promise<void> {
    if (this.processing) {
      log.debug('Queue is already processing, skipping')
      return
    }

    const task = this.queue.find(t => t.status === 'pending')
    if (!task) {
      log.debug('No pending tasks in queue')
      return
    }

    this.processing = true
    this.activeTaskId = task.id
    task.status = 'running'
    task.startTime = new Date()
    log.info(
      `Starting task ${task.id} (${task.type}): ${task.source} -> ${task.target}, ` +
      `queue position: ${this.queue.indexOf(task) + 1}/${this.queue.length}`
    )
    this.emit('taskUpdate', task)

    const transferPromise =
      task.type === 'upload'
        ? this.client.upload(task.source, task.target, task.id)
        : this.client.download(task.source, task.target, task.id)

    const cancellationPromise = new Promise<never>((_resolve, reject) => {
      this.activeCancellationReject = reject
    })

    try {
      const result = await Promise.race([transferPromise, cancellationPromise])
      if (this.isTaskCancelled(task.id)) return

      task.bytesTransferred = result.bytesTransferred
      task.totalBytes = result.bytesTransferred
      task.status = 'completed'
      task.endTime = new Date()
      log.info(
        `Task ${task.id} (${task.type}) completed: ${result.bytesTransferred} bytes in ` +
        `${((task.endTime!.getTime() - task.startTime!.getTime()) / 1000).toFixed(2)}s`
      )
      this.emit('taskUpdate', task)
    } catch (error: any) {
      if (this.isTaskCancelled(task.id)) {
        log.info(`Task ${task.id} was cancelled`)
        return
      }

      task.status = 'failed'
      task.error = error.message
      task.endTime = new Date()
      log.error(
        `Task ${task.id} (${task.type}) failed after ` +
        `${((task.endTime!.getTime() - task.startTime!.getTime()) / 1000).toFixed(2)}s: ${error.message}`
      )
      this.emit('taskUpdate', task)
    } finally {
      this.activeCancellationReject = null
      this.activeTaskId = null
      this.processing = false

      const pendingCount = this.queue.filter(t => t.status === 'pending').length
      log.debug(`Task processing finished, pending tasks remaining: ${pendingCount}`)

      queueMicrotask(() => {
        void this.processQueue()
      })
    }
  }

  private isTaskCancelled(taskId: string): boolean {
    const task = this.queue.find(item => item.id === taskId)
    return task?.status === 'cancelled'
  }
}

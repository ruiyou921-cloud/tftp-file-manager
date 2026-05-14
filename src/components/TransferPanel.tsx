import React, { useState } from 'react'
import { List, Progress, Button, Empty, Tag, Space, Typography, Popconfirm, Tooltip } from 'antd'
import {
  CloseCircleOutlined,
  ReloadOutlined,
  UploadOutlined,
  DownloadOutlined,
  InfoCircleOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { AppStore } from '../store/appStore'
import { TransferTask } from '../types'
import './TransferPanel.css'

const { Text } = Typography

interface TransferPanelProps {
  collapsed: boolean
  onToggle: () => void
}

const TransferPanel: React.FC<TransferPanelProps> = ({ collapsed, onToggle }) => {
  const { transferQueue } = AppStore()
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null)

  const getStatusTag = (status: TransferTask['status']) => {
    const colors: Record<TransferTask['status'], string> = {
      pending: 'default',
      running: 'processing',
      paused: 'warning',
      completed: 'success',
      failed: 'error',
      cancelled: 'default',
    }
    const labels: Record<TransferTask['status'], string> = {
      pending: '等待中',
      running: '传输中',
      paused: '已暂停',
      completed: '已完成',
      failed: '失败',
      cancelled: '已取消',
    }
    return <Tag color={colors[status]}>{labels[status]}</Tag>
  }

  const handleCancel = (taskId: string) => {
    window.electronAPI.cancelTransfer(taskId)
  }

  const handleRetry = (taskId: string) => {
    const task = transferQueue.find(t => t.id === taskId)
    if (task) {
      window.electronAPI.addToQueue({
        type: task.type,
        source: task.source,
        target: task.target,
      })
    }
  }

  const toggleErrorDetails = (taskId: string) => {
    setExpandedErrorId(expandedErrorId === taskId ? null : taskId)
  }

  const getElapsedTime = (task: TransferTask): string => {
    if (!task.startTime) return '-'
    const end = task.endTime || new Date()
    const seconds = Math.floor((end.getTime() - task.startTime.getTime()) / 1000)
    if (seconds < 60) return `${seconds}秒`
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    return `${minutes}分${remainingSeconds}秒`
  }

  return (
    <div className={`transfer-panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="transfer-panel-header" onClick={onToggle}>
        <span>传输队列 ({transferQueue.length})</span>
        <span className="toggle-icon">{collapsed ? '▲' : '▼'}</span>
      </div>

      {!collapsed && (
        <div className="transfer-panel-content">
          {transferQueue.length > 0 ? (
            <List
              dataSource={transferQueue}
              renderItem={(task) => (
                <List.Item className="transfer-item">
                  <div className="transfer-item-content">
                    <div className="transfer-item-header">
                      <Space>
                        {task.type === 'upload' ? <UploadOutlined /> : <DownloadOutlined />}
                        <span className="transfer-filename" title={`${task.source} → ${task.target}`}>
                          {task.source.split(/[/\\]/).pop()}
                        </span>
                        {getStatusTag(task.status)}
                      </Space>
                      <Space size="small">
                        {task.status === 'running' && (
                          <Popconfirm
                            title="确定要取消此传输任务吗？"
                            onConfirm={() => handleCancel(task.id)}
                            okText="确定取消"
                            cancelText="返回"
                          >
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<CloseCircleOutlined />}
                            />
                          </Popconfirm>
                        )}
                        {(task.status === 'failed' || task.status === 'cancelled') && (
                          <Tooltip title="重新发起任务">
                            <Button
                              type="text"
                              size="small"
                              icon={<ReloadOutlined />}
                              onClick={() => handleRetry(task.id)}
                            />
                          </Tooltip>
                        )}
                      </Space>
                    </div>

                    {task.status === 'running' && (
                      <Progress
                        percent={Math.round(task.progress)}
                        size="small"
                        status="active"
                        format={(percent) => `${percent}%`}
                      />
                    )}

                    <div className="transfer-item-info">
                      <Space direction="vertical" size={2} style={{ width: '100%' }}>
                        <div>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            进度: {formatSize(task.bytesTransferred)} / {formatSize(task.totalBytes || 0)}
                            {task.speed && task.speed > 0 && ` | 速度: ${formatSize(task.speed)}/s`}
                          </Text>
                        </div>
                        <div>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            耗时: {getElapsedTime(task)}
                          </Text>
                        </div>
                        {task.error && (
                          <div
                            className="error-container"
                            onClick={() => toggleErrorDetails(task.id)}
                            style={{ cursor: 'pointer', marginTop: 4 }}
                          >
                            <Space>
                              <WarningOutlined style={{ color: '#ff4d4f' }} />
                              <Text type="danger" style={{ fontSize: 12 }}>
                                {expandedErrorId === task.id ? task.error : '点击查看错误详情'}
                              </Text>
                              <InfoCircleOutlined style={{ color: '#999', fontSize: 12 }} />
                            </Space>
                          </div>
                        )}
                      </Space>
                    </div>
                  </div>
                </List.Item>
              )}
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无传输任务"
            />
          )}
        </div>
      )}
    </div>
  )
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
}

export default TransferPanel

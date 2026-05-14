import React from 'react'
import { Button, Space, Badge, Tag } from 'antd'
import { SettingOutlined, CloudServerOutlined, PlayCircleOutlined, StopOutlined } from '@ant-design/icons'
import { AppStore } from '../store/appStore'
import './Header.css'

interface HeaderProps {
  onConnect: () => void
  onSettings: () => void
}

const Header: React.FC<HeaderProps> = ({ onConnect, onSettings }) => {
  const { serverStatus, serverErrorMessage, serverPort, localIPs } = AppStore()

  const getStatusBadge = () => {
    switch (serverStatus) {
      case 'running':
        return <Badge status="success" />
      case 'starting':
        return <Badge status="processing" />
      case 'error':
        return <Badge status="error" />
      default:
        return <Badge status="default" />
    }
  }

  const getStatusText = () => {
    switch (serverStatus) {
      case 'running':
        return `服务运行中 (端口 ${serverPort})`
      case 'starting':
        return '服务启动中...'
      case 'error':
        return serverErrorMessage || '服务错误'
      default:
        return '服务未启动'
    }
  }

  return (
    <div className="app-header">
      <div className="app-header-title">
        <CloudServerOutlined style={{ fontSize: 24, color: '#1890ff' }} />
        <h1>TFTP文件管理器</h1>
      </div>

      <div className="app-header-actions">
        <div className={`status-indicator ${serverStatus === 'running' ? 'connected' : 'disconnected'}`}>
          {getStatusBadge()}
          <span>{getStatusText()}</span>
          {serverStatus === 'running' && localIPs.length > 0 && (
            <Tag color="blue" style={{ marginLeft: 8 }}>
              {localIPs[0].address}:{serverPort}
            </Tag>
          )}
        </div>

        <Space>
          {serverStatus === 'running' ? (
            <Button
              danger
              icon={<StopOutlined />}
              onClick={() => AppStore.getState().stopServer()}
            >
              停止服务
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={onConnect}
            >
              启动服务
            </Button>
          )}
          <Button
            icon={<SettingOutlined />}
            onClick={onSettings}
          >
            设置
          </Button>
        </Space>
      </div>
    </div>
  )
}

export default Header

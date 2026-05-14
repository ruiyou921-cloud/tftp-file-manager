import React from 'react'
import { Button, Empty, List, Tag, Typography, Alert } from 'antd'
import {
  PlayCircleOutlined,
  LaptopOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  GlobalOutlined,
} from '@ant-design/icons'
import { AppStore } from '../store/appStore'
import './Sidebar.css'

const { Text } = Typography

interface SidebarProps {
  onNewConnection: () => void
}

const Sidebar: React.FC<SidebarProps> = ({ onNewConnection }) => {
  const { serverStatus, serverPort, localIPs, serverRequests, serverTransfers } = AppStore()

  const isRunning = serverStatus === 'running'

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        {isRunning ? (
          <Alert
            message="TFTP 服务运行中"
            description={
              <div>
                {localIPs.map(ip => (
                  <div key={ip.address}>
                    <Text code>{ip.address}:{serverPort}</Text>
                  </div>
                ))}
              </div>
            }
            type="success"
            showIcon
            icon={<GlobalOutlined />}
          />
        ) : (
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={onNewConnection}
            block
          >
            启动 TFTP 服务
          </Button>
        )}
      </div>

      <div className="sidebar-content">
        <div className="sidebar-section">
          <div className="sidebar-section-title">
            <ArrowUpOutlined /> 最近设备请求
          </div>
          {serverRequests.length > 0 ? (
            <List
              dataSource={serverRequests.slice(0, 10)}
              renderItem={(item) => (
                <List.Item className="sidebar-connection-item">
                  <div className="connection-info">
                    {item.type === 'rrq' ? (
                      <ArrowDownOutlined style={{ color: '#52c41a' }} />
                    ) : (
                      <ArrowUpOutlined style={{ color: '#1890ff' }} />
                    )}
                    <span className="connection-name" title={item.filename}>
                      {item.filename.length > 15 ? '...' + item.filename.slice(-15) : item.filename}
                    </span>
                  </div>
                  <Tag color={item.type === 'rrq' ? 'green' : 'blue'}>
                    {item.type === 'rrq' ? 'GET' : 'PUT'}
                  </Tag>
                </List.Item>
              )}
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无设备请求"
            />
          )}
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-title">
            <LaptopOutlined /> 最近传输
          </div>
          {serverTransfers.length > 0 ? (
            <List
              dataSource={serverTransfers.slice(0, 10)}
              renderItem={(item) => (
                <List.Item className="sidebar-connection-item">
                  <div className="connection-info">
                    {item.type === 'download' ? (
                      <ArrowDownOutlined style={{ color: '#52c41a' }} />
                    ) : (
                      <ArrowUpOutlined style={{ color: '#1890ff' }} />
                    )}
                    <span className="connection-name" title={item.filename}>
                      {item.filename.length > 15 ? '...' + item.filename.slice(-15) : item.filename}
                    </span>
                  </div>
                  <Tag color={item.success ? 'success' : 'error'}>
                    {item.success ? '成功' : '失败'}
                  </Tag>
                </List.Item>
              )}
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无传输记录"
            />
          )}
        </div>
      </div>
    </div>
  )
}

export default Sidebar

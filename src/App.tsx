import React, { useState, useEffect } from 'react'
import { Layout, message } from 'antd'
import { AppStore } from './store/appStore'
import Header from './components/Header'
import Sidebar from './components/Sidebar'
import FileExplorer from './components/FileExplorer'
import TransferPanel from './components/TransferPanel'
import ConnectionModal from './components/ConnectionModal'
import SettingsModal from './components/SettingsModal'
import './App.css'

const { Content, Sider } = Layout

const App: React.FC = () => {
  const [connectionModalVisible, setConnectionModalVisible] = useState(false)
  const [settingsModalVisible, setSettingsModalVisible] = useState(false)
  const [transferPanelCollapsed, setTransferPanelCollapsed] = useState(false)
  const { init, setTransferQueue, setServerStatus, setServerErrorMessage, addServerRequest, addServerTransfer } = AppStore()

  useEffect(() => {
    init()

    const loadQueue = async () => {
      const queue = await window.electronAPI.getTransferQueue()
      setTransferQueue(queue || [])
    }
    loadQueue()

    window.electronAPI.onTransferProgress((progress) => {
      console.log('Transfer progress:', progress)
    })

    window.electronAPI.onTransferError((error) => {
      message.error(`传输错误: ${error.message}`)
    })

    window.electronAPI.onTaskUpdate(async () => {
      const queue = await window.electronAPI.getTransferQueue()
      setTransferQueue(queue || [])
    })

    window.electronAPI.onServerStatusChange((status) => {
      setServerStatus(status)
      if (status === 'error') {
        window.electronAPI.getServerStatus().then((result) => {
          setServerErrorMessage(result.errorMessage)
        })
      }
    })

    window.electronAPI.onServerRequest((request) => {
      addServerRequest(request)
    })

    window.electronAPI.onServerTransferComplete((result) => {
      addServerTransfer(result)
      if (result.success) {
        message.success(`${result.type === 'download' ? '下载' : '上传'}完成: ${result.filename} (${result.bytesTransferred} bytes)`)
      }
    })

    window.electronAPI.onServerTransferError((result) => {
      addServerTransfer(result)
      message.error(`${result.type === 'download' ? '下载' : '上传'}失败: ${result.filename} - ${result.error}`)
    })

    window.electronAPI.onServerError((errorMsg) => {
      message.error(`服务错误: ${errorMsg}`)
    })

    return () => {
      window.electronAPI.removeAllListeners('transfer-progress')
      window.electronAPI.removeAllListeners('transfer-error')
      window.electronAPI.removeAllListeners('task-update')
      window.electronAPI.removeAllListeners('server-status-change')
      window.electronAPI.removeAllListeners('server-transfer-progress')
      window.electronAPI.removeAllListeners('server-transfer-complete')
      window.electronAPI.removeAllListeners('server-transfer-error')
      window.electronAPI.removeAllListeners('server-request')
      window.electronAPI.removeAllListeners('server-error')
    }
  }, [init, setTransferQueue, setServerStatus, setServerErrorMessage, addServerRequest, addServerTransfer])

  return (
    <Layout className="app-layout">
      <Header
        onConnect={() => setConnectionModalVisible(true)}
        onSettings={() => setSettingsModalVisible(true)}
      />
      <Layout>
        <Sider width={250} className="app-sider" theme="light">
          <Sidebar
            onNewConnection={() => setConnectionModalVisible(true)}
          />
        </Sider>
        <Content className="app-content">
          <FileExplorer />
        </Content>
      </Layout>
      <TransferPanel
        collapsed={transferPanelCollapsed}
        onToggle={() => setTransferPanelCollapsed(!transferPanelCollapsed)}
      />
      <ConnectionModal
        visible={connectionModalVisible}
        onClose={() => setConnectionModalVisible(false)}
      />
      <SettingsModal
        visible={settingsModalVisible}
        onClose={() => setSettingsModalVisible(false)}
      />
    </Layout>
  )
}

export default App

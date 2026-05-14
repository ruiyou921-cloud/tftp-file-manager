import React, { useState, useEffect } from 'react'
import { Modal, Form, Input, InputNumber, Button, Space, Alert, Select, Typography, message } from 'antd'
import { FolderOpenOutlined } from '@ant-design/icons'
import { AppStore } from '../store/appStore'

const { Text } = Typography

interface ConnectionModalProps {
  visible: boolean
  onClose: () => void
}

const ConnectionModal: React.FC<ConnectionModalProps> = ({ visible, onClose }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const { serverStatus, localIPs, startServer, setServerRootDir, setServerPort, setServerBindAddress } = AppStore()

  useEffect(() => {
    if (visible) {
      const state = AppStore.getState()
      form.setFieldsValue({
        rootDir: state.serverRootDir,
        port: state.serverPort,
        bindAddress: state.serverBindAddress,
      })
    }
  }, [visible, form])

  const handleSelectDirectory = async () => {
    const result = await window.electronAPI.selectDirectory()
    if (result.filePaths && result.filePaths.length > 0) {
      form.setFieldsValue({ rootDir: result.filePaths[0] })
    }
  }

  const handleStart = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)

      setServerRootDir(values.rootDir)
      setServerPort(values.port)
      setServerBindAddress(values.bindAddress)

      await startServer()

      if (AppStore.getState().serverStatus === 'running') {
        message.success('TFTP 服务已启动')
        onClose()
      }
    } catch (error: any) {
      message.error(`启动失败: ${error.message || '未知错误'}`)
    } finally {
      setLoading(false)
    }
  }

  const bindAddressOptions = [
    { label: '0.0.0.0 (所有网卡)', value: '0.0.0.0' },
    ...localIPs.map(ip => ({
      label: `${ip.address} (${ip.name})`,
      value: ip.address,
    })),
  ]

  return (
    <Modal
      title="启动 TFTP 服务"
      open={visible}
      onCancel={onClose}
      onOk={handleStart}
      confirmLoading={loading}
      okText="启动服务"
      cancelText="取消"
      width={520}
    >
      <Alert
        message="TFTP 服务模式"
        description="启动后，本机将作为 TFTP 服务器监听指定端口，设备可以通过 TFTP 客户端从本机下载或上传文件。"
        type="info"
        showIcon
        closable
        style={{ marginBottom: 16 }}
      />

      <Form
        form={form}
        layout="vertical"
        initialValues={{
          port: 69,
          bindAddress: '0.0.0.0',
        }}
      >
        <Form.Item
          name="rootDir"
          label="TFTP 根目录"
          rules={[{ required: true, message: '请选择 TFTP 根目录' }]}
          extra={<Text type="secondary">设备通过 TFTP 访问的 PC 本地目录</Text>}
        >
          <Space.Compact style={{ width: '100%' }}>
            <Input placeholder="选择 TFTP 根目录..." style={{ flex: 1 }} />
            <Button icon={<FolderOpenOutlined />} onClick={handleSelectDirectory}>
              浏览
            </Button>
          </Space.Compact>
        </Form.Item>

        <Form.Item
          name="port"
          label="监听端口"
          extra={<Text type="secondary">默认 69，标准 TFTP 端口。Windows 可能需要管理员权限。</Text>}
        >
          <InputNumber min={1} max={65535} style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item
          name="bindAddress"
          label="绑定地址"
          extra={<Text type="secondary">选择监听的网卡 IP，0.0.0.0 表示所有网卡</Text>}
        >
          <Select options={bindAddressOptions} />
        </Form.Item>
      </Form>

      {serverStatus === 'error' && AppStore.getState().serverErrorMessage && (
        <Alert
          message="启动错误"
          description={AppStore.getState().serverErrorMessage}
          type="error"
          showIcon
          style={{ marginTop: 16 }}
        />
      )}

      <Alert
        message="注意事项"
        description={
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>端口 69 可能需要管理员权限才能绑定</li>
            <li>如果端口被 tftpd64 占用，请先关闭 tftpd64</li>
            <li>防火墙可能阻止 TFTP 服务，请允许本应用通过专用网络</li>
            <li>设备端使用本机 IP 和端口 69 进行 TFTP 传输</li>
          </ul>
        }
        type="warning"
        showIcon
        closable
        style={{ marginTop: 16 }}
      />
    </Modal>
  )
}

export default ConnectionModal

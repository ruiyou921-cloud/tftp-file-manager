import React, { useCallback, useEffect, useState } from 'react'
import { Modal, Form, InputNumber, Input, Button, Space, Typography, Alert, Switch, message } from 'antd'

const { Title, Text } = Typography

interface TFTPSettings {
  blksize: number
  timeout: number
  retries: number
  defaultDownloadDir: string
  serverPort: number
  serverBindAddress: string
  serverRootDir: string
  enableOptions: boolean
  allowOverwrite: boolean
  commandTemplate: string
  commandHost: string
  deviceTargetDir: string
  mobaXtermWindowKeyword: string
  mobaXtermAutoEnter: boolean
}

interface SettingsModalProps {
  visible: boolean
  onClose: () => void
}

const DEFAULT_SETTINGS: TFTPSettings = {
  blksize: 512,
  timeout: 5000,
  retries: 5,
  defaultDownloadDir: '',
  serverPort: 69,
  serverBindAddress: '0.0.0.0',
  serverRootDir: '',
  enableOptions: false,
  allowOverwrite: true,
  commandTemplate: 'tftp -g -r {remoteArg} -l {targetArg} {host}{portSuffix}',
  commandHost: '',
  deviceTargetDir: '',
  mobaXtermWindowKeyword: '',
  mobaXtermAutoEnter: false,
}

const SettingsModal: React.FC<SettingsModalProps> = ({ visible, onClose }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true)
      const settings = await window.electronAPI.getSettings?.()
      if (settings?.success && settings.data) {
        form.setFieldsValue(settings.data)
      } else {
        form.setFieldsValue(DEFAULT_SETTINGS)
      }
    } catch (error) {
      console.error('Failed to load settings:', error)
      form.setFieldsValue(DEFAULT_SETTINGS)
    } finally {
      setLoading(false)
      setSaved(false)
    }
  }, [form])

  useEffect(() => {
    if (visible) {
      loadSettings()
    }
  }, [visible, loadSettings])

  const handleSave = async () => {
    try {
      setLoading(true)
      const values = await form.validateFields()

      const result = await window.electronAPI.saveSettings?.(values)
      if (result?.success) {
        message.success('设置已保存')
        setSaved(true)
        setTimeout(() => {
          onClose()
        }, 1000)
      } else {
        message.error(result?.error || '保存设置失败')
      }
    } catch (error) {
      console.error('Failed to save settings:', error)
      message.error('保存失败，请检查输入')
    } finally {
      setLoading(false)
    }
  }

  const handleSelectDownloadDir = async () => {
    try {
      const result = await window.electronAPI.selectDirectory()
      if (result.filePaths && result.filePaths.length > 0) {
        form.setFieldsValue({ defaultDownloadDir: result.filePaths[0] })
      }
    } catch (error) {
      console.error('Failed to select directory:', error)
    }
  }

  const handleSelectServerRootDir = async () => {
    try {
      const result = await window.electronAPI.selectDirectory()
      if (result.filePaths && result.filePaths.length > 0) {
        form.setFieldsValue({ serverRootDir: result.filePaths[0] })
      }
    } catch (error) {
      console.error('Failed to select directory:', error)
    }
  }

  return (
    <Modal
      title="TFTP 设置"
      open={visible}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="save" type="primary" loading={loading} onClick={handleSave}>
          {saved ? '已保存' : '保存设置'}
        </Button>,
      ]}
      width={560}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={DEFAULT_SETTINGS}
      >
        <Title level={5}>TFTP 服务设置</Title>

        <Form.Item
          name="serverRootDir"
          label="TFTP 根目录"
          extra={<Text type="secondary">设备通过 TFTP 访问的 PC 本地目录</Text>}
        >
          <Space.Compact style={{ width: '100%' }}>
            <Input placeholder="选择 TFTP 根目录..." style={{ flex: 1 }} />
            <Button onClick={handleSelectServerRootDir}>浏览</Button>
          </Space.Compact>
        </Form.Item>

        <Form.Item
          name="serverPort"
          label="默认服务端口"
          extra={<Text type="secondary">TFTP 服务监听端口，默认 69</Text>}
        >
          <InputNumber min={1} max={65535} style={{ width: '100%' }} addonAfter="端口" />
        </Form.Item>

        <Form.Item
          name="allowOverwrite"
          label="允许覆盖文件"
          valuePropName="checked"
          extra={<Text type="secondary">设备上传同名文件时是否允许覆盖已有文件</Text>}
        >
          <Switch checkedChildren="允许" unCheckedChildren="禁止" />
        </Form.Item>

        <Title level={5}>Command copy</Title>

        <Form.Item
          name="commandTemplate"
          label="TFTP command template"
          extra={
            <Text type="secondary">
              Placeholders: {'{host}'}, {'{port}'}, {'{portSuffix}'}, {'{remote}'}, {'{remoteArg}'}, {'{target}'}, {'{targetArg}'}, {'{filename}'}.
            </Text>
          }
          rules={[{ required: true, message: 'Please input a command template' }]}
        >
          <Input placeholder="tftp -g -r {remoteArg} -l {targetArg} {host}{portSuffix}" />
        </Form.Item>

        <Form.Item
          name="deviceTargetDir"
          label="Device target directory"
          extra={<Text type="secondary">Optional. The generated -l target path uses this directory plus the clicked file name.</Text>}
        >
          <Input placeholder="/tmp" />
        </Form.Item>

        <Form.Item
          name="commandHost"
          label="PC IP in generated command"
          extra={<Text type="secondary">Optional. Leave empty to use the bound IP, or the first detected local IPv4 when bound to 0.0.0.0.</Text>}
        >
          <Input placeholder="192.168.1.100" />
        </Form.Item>

        <Form.Item
          name="mobaXtermWindowKeyword"
          label="MobaXterm window keyword"
          extra={<Text type="secondary">Optional. Match a specific MobaXterm window title, for example COM3, device name, or project name.</Text>}
        >
          <Input placeholder="COM3" />
        </Form.Item>

        <Form.Item
          name="mobaXtermAutoEnter"
          label="Auto press Enter after inject"
          valuePropName="checked"
          extra={<Text type="secondary">Default off. Keep it off to paste the command for manual confirmation before execution.</Text>}
        >
          <Switch checkedChildren="Auto Enter" unCheckedChildren="Paste only" />
        </Form.Item>

        <Title level={5}>TFTP 协议参数</Title>

        <Form.Item
          name="enableOptions"
          label="启用 TFTP 扩展选项"
          valuePropName="checked"
          extra={
            <Text type="secondary">
              启用后将在请求中附带 blksize/tsize 选项。部分设备不支持扩展选项，建议默认关闭。
            </Text>
          }
        >
          <Switch checkedChildren="启用" unCheckedChildren="关闭" />
        </Form.Item>

        <Form.Item
          name="blksize"
          label="默认块大小 (blksize)"
          extra={
            <Text type="secondary">
              每次传输的数据块大小（字节）。标准值 512，较大值可提升速度但兼容性较低。
            </Text>
          }
          rules={[
            { required: true, message: '请输入块大小' },
            { type: 'number', min: 8, max: 65464, message: '范围：8 - 65464' },
          ]}
        >
          <InputNumber
            min={8}
            max={65464}
            step={512}
            style={{ width: '100%' }}
            addonAfter="字节"
            placeholder="512"
          />
        </Form.Item>

        <Form.Item
          name="timeout"
          label="超时时间 (timeout)"
          extra={<Text type="secondary">等待响应的最大时间（毫秒）</Text>}
          rules={[
            { required: true, message: '请输入超时时间' },
            { type: 'number', min: 1000, max: 30000, message: '范围：1000 - 30000 ms' },
          ]}
        >
          <InputNumber
            min={1000}
            max={30000}
            step={1000}
            style={{ width: '100%' }}
            addonAfter="毫秒"
            placeholder="5000"
          />
        </Form.Item>

        <Form.Item
          name="retries"
          label="重试次数 (retries)"
          extra={<Text type="secondary">超时后的最大重试次数</Text>}
          rules={[
            { required: true, message: '请输入重试次数' },
            { type: 'number', min: 1, max: 20, message: '范围：1 - 20' },
          ]}
        >
          <InputNumber
            min={1}
            max={20}
            step={1}
            style={{ width: '100%' }}
            addonAfter="次"
            placeholder="5"
          />
        </Form.Item>

        <Title level={5}>客户端模式 (可选)</Title>

        <Form.Item
          name="defaultDownloadDir"
          label="默认下载目录"
          extra={<Text type="secondary">客户端模式下载文件时的默认保存位置</Text>}
        >
          <Space.Compact style={{ width: '100%' }}>
            <Input placeholder="选择或输入目录路径..." style={{ flex: 1 }} />
            <Button onClick={handleSelectDownloadDir}>浏览</Button>
          </Space.Compact>
        </Form.Item>
      </Form>

      <Alert
        message="技术说明"
        description={
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>块大小(blksize)：标准TFTP默认512，扩展协议最大支持65464</li>
            <li>扩展选项默认关闭，开启后如服务端不支持会自动降级</li>
            <li>超时时间：建议5000ms，高延迟网络可增至10000ms</li>
            <li>重试次数：建议3-5次，过多可能导致长时间等待</li>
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

export default SettingsModal

import React, { useState } from 'react'
import {
  Modal,
  Input,
  Button,
  Form,
  Space,
  Typography,
  Alert,
} from 'antd'
import {
  FolderOpenOutlined,
  DownloadOutlined,
} from '@ant-design/icons'

const { Text } = Typography

interface DownloadDialogProps {
  visible: boolean
  connected: boolean
  onOk: (remotePath: string, localPath: string) => void
  onCancel: () => void
  confirmLoading?: boolean
}

const DownloadDialog: React.FC<DownloadDialogProps> = ({
  visible,
  connected,
  onOk,
  onCancel,
  confirmLoading = false,
}) => {
  const [form] = Form.useForm()
  const [localPath, setLocalPath] = useState<string>('')

  const handleSelectLocalPath = async () => {
    try {
      const result = await window.electronAPI.selectDirectory()
      if (result.filePaths && result.filePaths.length > 0) {
        setLocalPath(result.filePaths[0])
        form.setFieldsValue({ localSavePath: result.filePaths[0] })
      }
    } catch (error) {
      console.error('Failed to select directory:', error)
    }
  }

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      onOk(values.remoteFilePath, values.localSavePath)
      form.resetFields()
      setLocalPath('')
    } catch (error) {
      console.error('Validation failed:', error)
    }
  }

  const handleCancel = () => {
    form.resetFields()
    setLocalPath('')
    onCancel()
  }

  return (
    <Modal
      title={
        <Space>
          <DownloadOutlined />
          <span>下载文件</span>
        </Space>
      }
      open={visible}
      onOk={handleOk}
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      width={520}
      okText="开始下载"
      cancelText="取消"
      destroyOnClose
    >
      {!connected && (
        <Alert
          message="未连接到设备"
          description="请先连接到TFTP服务器后再进行下载操作"
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      <Form
        form={form}
        layout="vertical"
        initialValues={{
          remoteFilePath: '',
          localSavePath: '',
        }}
      >
        <Form.Item
          label="远程文件路径"
          name="remoteFilePath"
          rules={[
            { required: true, message: '请输入远程文件路径' },
            {
              pattern: /^[^\s].*$/,
              message: '路径不能以空格开头',
            },
          ]}
          extra={
            <Text type="secondary">
              输入设备上的完整文件路径，例如：/boot/kernel.img 或 config.txt
            </Text>
          }
        >
          <Input
            placeholder="/boot/kernel.img"
            prefix={<DownloadOutlined style={{ color: '#999' }} />}
            size="large"
            disabled={!connected}
            autoFocus
          />
        </Form.Item>

        <Form.Item
          label="本地保存位置"
          name="localSavePath"
          rules={[{ required: true, message: '请选择本地保存位置' }]}
          extra={
            <Text type="secondary">
              文件将保存到此目录下，文件名与远程文件相同
            </Text>
          }
        >
          <Space.Compact style={{ width: '100%' }}>
            <Input
              placeholder="选择保存目录..."
              value={localPath}
              size="large"
              disabled={!connected}
              onChange={(e) => setLocalPath(e.target.value)}
              style={{ flex: 1 }}
            />
            <Button
              icon={<FolderOpenOutlined />}
              onClick={handleSelectLocalPath}
              size="large"
              disabled={!connected}
            >
              浏览
            </Button>
          </Space.Compact>
        </Form.Item>
      </Form>

      <Alert
        message="提示"
        description={
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>TFTP协议不支持远程目录浏览，需要手动输入完整的远程文件路径</li>
            <li>确保设备上存在指定路径的文件</li>
            <li>确保本地目录有足够的写入权限和磁盘空间</li>
          </ul>
        }
        type="info"
        showIcon
        closable
      />
    </Modal>
  )
}

export default DownloadDialog

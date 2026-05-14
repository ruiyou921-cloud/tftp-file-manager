import React from 'react'
import {
  Modal,
  Input,
  Form,
  Space,
  Typography,
  Alert,
  List,
} from 'antd'
import {
  UploadOutlined,
  FileOutlined,
} from '@ant-design/icons'

const { Text } = Typography

interface UploadConfirmDialogProps {
  visible: boolean
  connected: boolean
  files: string[]
  onOk: (fileMappings: Array<{ localPath: string; remotePath: string }>) => void
  onCancel: () => void
  confirmLoading?: boolean
}

const UploadConfirmDialog: React.FC<UploadConfirmDialogProps> = ({
  visible,
  connected,
  files,
  onOk,
  onCancel,
  confirmLoading = false,
}) => {
  const [form] = Form.useForm()

  const getFileName = (filePath: string) => {
    return filePath.split(/[/\\]/).pop() || 'unknown'
  }

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      const mappings = files.map((localPath, index) => ({
        localPath,
        remotePath: values[`remotePath_${index}`] || `/${getFileName(localPath)}`,
      }))
      onOk(mappings)
      form.resetFields()
    } catch (error) {
      console.error('Validation failed:', error)
    }
  }

  const handleCancel = () => {
    form.resetFields()
    onCancel()
  }

  const initialValues: Record<string, string> = {}
  files.forEach((file, index) => {
    initialValues[`remotePath_${index}`] = `/${getFileName(file)}`
  })

  return (
    <Modal
      title={
        <Space>
          <UploadOutlined />
          <span>确认上传</span>
        </Space>
      }
      open={visible}
      onOk={handleOk}
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      width={560}
      okText="开始上传"
      cancelText="取消"
      destroyOnClose
    >
      {!connected && (
        <Alert
          message="未连接到设备"
          description="请先连接到TFTP服务器后再进行上传操作"
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      <Alert
        message={`即将上传 ${files.length} 个文件`}
        description="请确认每个文件的远程目标路径"
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
      >
        <List
          dataSource={files}
          renderItem={(item, index) => (
            <List.Item>
              <div style={{ width: '100%' }}>
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  <Text strong>
                    <FileOutlined /> {getFileName(item)}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    本地路径: {item}
                  </Text>
                </Space>

                <Form.Item
                  name={`remotePath_${index}`}
                  rules={[{ required: true, message: '请输入远程路径' }]}
                  style={{ marginBottom: 0, marginTop: 8 }}
                >
                  <Input
                    placeholder="/remote/path/filename"
                    prefix={<UploadOutlined style={{ color: '#999' }} />}
                    size="middle"
                    disabled={!connected}
                    addonBefore="→"
                  />
                </Form.Item>
              </div>
            </List.Item>
          )}
        />
      </Form>

      <Alert
        message="提示"
        description={
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>可以修改每个文件的目标远程路径</li>
            <li>确保目标设备有写入权限</li>
            <li>如果文件已存在，将会被覆盖</li>
          </ul>
        }
        type="info"
        showIcon
        closable
        style={{ marginTop: 16 }}
      />
    </Modal>
  )
}

export default UploadConfirmDialog

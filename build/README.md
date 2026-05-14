# 构建资源目录

此目录用于存放Electron应用打包所需的资源文件。

## 需要的文件

### Windows
- `icon.ico` - 应用图标（256x256或更大）
  - 格式：ICO
  - 推荐尺寸：256x256, 128x128, 64x64, 48x48, 32x32, 16x16

### macOS
- `icon.icns` - 应用图标
  - 格式：ICNS
  - 推荐尺寸：512x512, 256x256, 128x128, 64x64, 32x32, 16x16

### Linux
- `icons/` - 图标目录
  - 包含不同尺寸的PNG图标

## 如何创建图标

### 在线工具
1. https://icoconvert.com/ - 在线ICO转换
2. https://cloudconvert.com/png-to-ico - PNG转ICO
3. https://iconifier.net/ - 在线图标生成器

### 本地工具
1. **ImageMagick** - 命令行工具
   ```bash
   convert logo.png -define icon:auto-resize=256,128,64,48,32,16 icon.ico
   ```

2. **GIMP** - 图像编辑软件
   - 导出为ICO格式

## 临时解决方案

如果没有图标文件，electron-builder会使用默认图标。
您可以稍后添加自定义图标并重新构建。

## 当前状态

⚠️ 暂时使用默认图标进行构建。

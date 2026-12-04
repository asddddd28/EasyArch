# EasyArch 源码与验证

| 修改范围 | 入口与验证 |
| --- | --- |
| 工程格式、层级和网表 | `web/model.mjs`、`web/module-design.mjs`。针对旧文件、引脚 ID、递归定义、Diagram/HDL 切换和按位网络验证。 |
| 布线、吸附与选框 | `web/app.mjs`、`web/wiring.mjs`、`web/geometry.mjs`、`web/marquee.mjs`。检查实际引脚起线、接入线段、拖动线段、删支路和撤销。两段线合并时保留折点，并核对总线位段与位宽约束。 |
| 符号与用户库 | `web/symbols.mjs`、`web/symbol-editor.mjs`、`web/user-library.mjs`。确认共享定义更新传播到实例，已有导线随新锚点保持连接。 |
| 图片与超链接 | `web/annotations.mjs`、`web/app.mjs`、`tests/annotations.test.mjs`。检查保存重开、SVG 的链接目标和嵌入图片。桌面文件链接经过 `pick_link_file` 和 `open_file_link`，用带空格或 `#` 的文件验证选择、双击打开及文件移动后的提示。 |
| 图纸导出与更新 | `web/diagram-export.mjs`、`web/settings.mjs`、`src-tauri/src/updater.rs`。核对 PNG/SVG/PDF 的图纸范围与内容。应用内更新用隔离的旧版本副本验证下载、SHA-256 校验、保存工程、取消安装和平台安装流程。 |
| 打开、保存和打包 | `src-tauri/src/main.rs` 与平台选择器 `picker.rs`、`picker_linux.rs`。保存与另存为要测路径记忆及取消，导出后要核对工程保存状态。 |

在根目录运行 `node --test tests/*.test.mjs`。DOM 或原生流程改动需要相应的页面或桌面验证。用临时项目测试打开、保存、导出，以免操作正在编辑的工程。

- Windows 在仓库根目录运行 `./build.ps1`。需要 Rust MSVC、C++ Build Tools 与 Windows SDK，运行时使用 WebView2。WiX MSI 入口为 `packaging/windows.wxs`，需要核对 MSI 中的 x64 程序与本次构建一致。
- Linux amd64 在具有对应开发依赖的原生 Linux 环境或本机虚拟机中运行 `bash packaging/debian.sh`。用 `dpkg-deb -I` 查看版本、架构和依赖，在对应桌面环境验证启动及文件对话框。
- 发版改动时，核对 `src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json` 和 `web/index.html` 上的版本显示与包名。保留已有应用标识、工程格式和本机存储键的兼容性。

---
name: easyarch
description: 创建、修改和校验 EasyArch 电路工程，设计分层模块、引脚、总线和符号，维护 Diagram 与 Verilog 实现，在图纸中添加图片、网页或本地文件链接，导出图纸和网表，或维护 EasyArch 源码。
---

# EasyArch

EasyArch 用于数字电路架构设计。模块可以先保留为黑盒，随后补充 Diagram 或 Verilog 约束。

## 创建和编辑工程

1. 确认交付物是可编辑工程、网表、PNG/SVG/PDF，还是几种一起交付。优先使用工作区中的 EasyArch 源码。通过 `web/model.mjs`、`web/app.mjs` 和工程 README 确认仓库根目录与当前功能。
2. 编程创建或精确修改工程时，阅读 [工程格式与验证](references/project.md)。复用 `web/model.mjs` 的构造器和校验器。修改现有工程时保留相关定义、实例和引脚 ID，以及用户已保存的布局和另一种实现。
3. 在合适的层级放置模块并接线。接口可以先明确方向和位宽，内部未知时保持黑盒。用引脚 ID 和位段声明电气连接，折点与标注用于表达图面布局。
4. 写入前用 `validate(project)` 校验，写入后从磁盘重新读取并检查实际网络。可运行 `node <技能目录>/scripts/inspect-project.mjs <EasyArch 仓库目录> <工程文件>` 查看各层的实现、按位网络和待解决的连接。对用户要求的连接逐条核对关键端点与位号。
5. 图纸交付使用顶部「导出」中的当前图纸选项。进入子模块后，先确认目标层级处于 Diagram，再导出整张图。SVG 保留矢量，PNG 是位图，PDF 使用单页 A4。需要复核布局时，打开工程或检查实际导出的图纸，确认符号、引脚、名称和走线清楚。

为图纸附上规格书、引脚表或参考图时，按[图片与超链接](references/project.md#图片与超链接)选择文件链接或嵌入图片，并核对目标 EasyArch 版本的支持情况。

## 修改 EasyArch 本身

需要开发、排查或打包 EasyArch 时，阅读 [源码与验证](references/development.md)。根据改动测试 model、实际画布或原生桌面流程。涉及网络检查时使用仓库当前配置的正式发布端点。上传代码、安装包或创建 Release 按该次任务的授权范围执行。

# EasyArch 工程格式与验证

## 项目数据与接线

- 文件常用扩展名为 `.easyarch.json`，也接受旧版 `.easyarc.json`。v1 顶层为 `{ format: "easyarc", version: 1, name, root, defs }`。扩展名和 JSON 格式标识各有用途。
- `root` 是顶层，`definition.body` 是模块内部图纸，`body: null` 表示黑盒。图纸保存 `nodes`、`links`，以及可选的 `junctions`、`annotations`。模块实例的 `def` 指定义 ID，实例位置为 `x`、`y`，旋转为 0、90、180 或 270 度。
- 定义的 `pins` 以 ID 区分。方向为 `in`、`out`、`io`，位宽为 1 至 4096 的整数或 `null`（待定）。顶层 `input` 器件按电路视角声明为 `in`，在图上向内部供给信号。使用 `definition()` 或 `fromTemplate()` 创建这类器件以获得当前版本的端口元数据。
- `wire(a,b)` 的每端使用 `endpoint(nodeId,pinId,range)`。位段为 `null`（整端口）或包含两端的 `[高位,低位]`。8 位端口的 `[7,4]` 与 4 位端口全宽配对时，位 4 对位 0，位 7 对位 3。
- 内部图纸边界使用 `endpoint(boundary, pinId)`，其中 `boundary` 是 `"$interface"`。由该层所属定义的引脚生成边界端口，`body.interfacePorts` 只保存位置等布局信息。显式接点使用 `endpoint(junctionNode, junctionId)`，`junctionNode` 是 `"$junction"`。几何交叉本身没有电气连接。
- `link.route` 是从 `a` 至 `b` 的画布坐标点列，省略时由编辑器生成初始路线。引脚坐标以 `symbolFor(def)` 的锚点为准，再应用实例位置和旋转。使用 8 单位网格是默认布局，可按目标工程设定调整。定制符号时从 `defaultSymbol` 或 `symbolFor` 开始，并通过 `validSymbol` 或 `validate` 验证。
- 多个实例可共用定义。局部修改需要先区分实例属性和共享定义。修改引脚名称时继续用原 ID。删除引脚前处理各层引用。检查定义依赖，避免递归引用。
- `designMode: "hdl"` 选择 Verilog 作为模块实现，并要求存在 `body`。把模块内声明和逻辑放进 `hdlBody`，`web/module-design.mjs` 会生成模块头、接口和 `endmodule`。切回 Diagram 时保留代码和原有图纸。

## 图片与超链接

- **给文字加链接**。在顶层或内部图纸的 `annotations` 中使用 `kind: "text"`，`text` 保存显示文字，`url` 保存目标。桌面版可在底部选择「插入超链接」，点击放置位置，再输入网址或点击「选择本地文件」。显示文字留空时，编辑器会填入文件名或网址。双击打开，右键「编辑超链接」可更换目标。
- **链接本地规格书**。支持本地文件链接的构建接受本机绝对路径和 `file:///` 地址。生成工程时，使用 `web/annotations.mjs` 的 `linkAddress` 将原始路径转成文件 URI，检查返回值再写入 `url`。直接传入含中文、空格、`#` 或 `%` 的原始路径，由函数编码。官方桌面版从 0.9.2 开始支持本地文件链接；0.9.1 支持网页链接。
- **文件移动与导出**。工程保存绝对文件地址，原文件移动后需要重新选择。在桌面版重开工程并双击，确认打开预期文件。SVG 保留链接目标，查看器决定是否允许打开本地文件。PNG、PDF 保留显示文字和图片外观。
- **把图片放在图纸上**。使用「插入图片」嵌入单张 8 MiB 以内的 PNG、JPEG 或 WebP。`kind: "image"` 使用 `src` 保存完整的图像 data URL，`name` 保存文件名，`a`、`b` 定义显示范围。原图移动后，工程和导出图纸仍能显示图片。

在支持本地链接的仓库根目录中，可以这样检查一条含特殊字符的路径：

```js
import assert from "node:assert/strict";
import { linkAddress } from "./web/annotations.mjs";

const url = linkAddress("D:/设计资料/接口 #1%.pdf");
assert.ok(url?.startsWith("file:///D:/"));
assert.equal(new URL(url).hash, "");
assert.equal(decodeURIComponent(new URL(url).pathname), "/D:/设计资料/接口 #1%.pdf");
```

## 从仓库根目录运行示例

下列脚本生成一个 8 位直通模块的工程。将脚本放在仓库根目录运行，或调整导入路径。它使用排他写入，避免覆盖同名工程。

```js
import { writeFile } from "node:fs/promises";
import {
  blank, boundary, definition, endpoint, graph, netlist, node, pin, validate, wire,
} from "./web/model.mjs";

const project = blank("8 位直通模块");
const input = pin("din", "in", 8);
const output = pin("dout", "out", 8);
const pass = definition("Pass8", [input, output]);
pass.body = graph();
pass.body.links.push(
  wire(endpoint(boundary, input.id), endpoint(boundary, output.id)),
);
project.defs.push(pass);
project.root.nodes.push(node(pass, "U0", 0, 0));

validate(project);
const { nets, unresolved } = netlist(project).definitions[0].implementation;
if (nets.length !== 8 || unresolved.length) throw Error("直通网络校验失败");
await writeFile("pass8.easyarch.json", JSON.stringify(project, null, 2) + "\n", { flag: "wx" });
```

打开生成的工程后，选中 U0 并进入模块内部，可以看到边界引脚和连线。跨层连接和非等宽位段的实测用例见仓库的 `tests/model.test.mjs`。

## 核对交付物

- `validate(project)` 会拒绝失效端点、非法位段和循环层级，也会原地迁移旧格式并同步内部端口位置。先在内存中操作，再按任务要求保存工程。
- `netlist(project)` 产出 `top` 与 `definitions`。Diagram 层级的网络端点包含 `node`、`port`、`bit`。HDL 实现含 `language`、`source` 和端口标识映射。若引脚位宽待定或切片位数不同，`unresolved` 会记录原因，需结合任务确认是否预期。
- 查看工程摘要，或加上 `--netlist <输出路径>` 另存结构网表。脚本需要 Node.js 22 或以上版本与 EasyArch 源码，通过该仓库的 model 实现处理工程。

```text
node <技能目录>/scripts/inspect-project.mjs <仓库目录> <项目文件> [--netlist <输出文件>]
```

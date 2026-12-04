const lessons = [
  {
    title: "放置模块和定义引脚",
    goal: "做一个 8 位直通模块，从外部接口开始画。",
    steps: [
      "先保存手头的工程，再从「工程」菜单新建空白工程。双击画布空白处创建通用模块，也可以从左边的元件库拖入器件。",
      "双击模块，将共享定义命名为 Pass8，实例命名为 U0。在接口列表中编辑或增删引脚，最后保留一个输入 din 和一个输出 dout，两者位宽都设为 8。",
      "点击「应用」。画布上的 U0 现在有两个可接线的引脚。要调整脚名或端点的位置，可在右侧打开符号编辑器，用选择工具拖动，再应用符号。",
    ],
  },
  {
    title: "画线、转弯和接分支",
    goal: "给 Pass8 加入内部连线，使 din 和 dout 组成一条 8 位通路。",
    steps: [
      "在画布上选中 U0，按 Shift+I 进入模块内部。找到由接口属性生成的 din 和 dout 端口。",
      "点击 din 的接线端开始画线，单击空白处放置折点，再点击 dout 的接线端完成。右下角可以设置正交、吸附和网格间距。",
      "选中导线并拖动其中一段可平移线段。要接分支，可从另一引脚画到现有导线，连接处会出现实心点。右键或 Esc 结束布线，Ctrl+Z 撤销刚才的改动。",
    ],
  },
  {
    title: "检查层级与 Verilog 实现",
    goal: "为同一个模块选择图纸或 Verilog 作为导出的实现。",
    steps: [
      "在 Pass8 内部点击画布空白处，在右侧选择「切换至 HDL 设计」。检查模板中 din 和 dout 的方向及位宽。",
      "在正文输入 assign dout = din; 。模块头和端口声明由 EasyArch 根据引脚属性生成。",
      "点击「切换至 Diagram 设计」可找回刚画的线。工程会保留两种内容，最后选中的方式决定网表里的实现。在画布中按 Shift+O 返回外层。",
    ],
  },
  {
    title: "添加规格书和参考图",
    goal: "给 U0 放一条能打开规格书的链接，或直接在图纸中展示参考图。",
    steps: [
      "点击底部「插入超链接」，再点图纸上的放置位置。输入网址，或在桌面版点击「选择本地文件」挑选 PDF 等文档。",
      "输入显示文字并应用。双击文字打开目标，右键可编辑链接。若移动了本地文档，请重新选择文件。",
      "要把图片随工程一起保存，选择「插入图片」，点击放置位置并选择 PNG、JPEG 或 WebP。右键「图片尺寸」可等比缩放。",
    ],
  },
  {
    title: "保存工程和导出图纸",
    goal: "保存可继续编辑的工程，并导出交付用的图纸或网表。",
    steps: [
      "按 Ctrl+S 选择工程保存位置。再次保存会写回同一文件，Ctrl+Shift+S 可另存一份。",
      "进入要交付的层级，在「导出」中选择当前图纸的 SVG、PNG 或 PDF。SVG 保留矢量图形和链接，PNG 和 PDF 保留图面外观。",
      "选择「结构网表（JSON）」导出连接关系。在前面的 Pass8 练习中，如果最后选了 Diagram，可以在该模块的实现中核对 8 个按位网络。",
    ],
  },
  {
    title: "快捷键与画布操作",
    goal: "在画布上选中一个模块，试着旋转、翻转，再撤销。",
    steps: [
      "选择与移动：V 切换选择工具。由左向右拖框选完整包住的对象，由右向左拖框可选相交对象。Ctrl+单击或 Ctrl+框选可追加选择。",
      "编辑：空格旋转 90°，Shift+X 上下翻转，Shift+Y 左右翻转。Ctrl+C / Ctrl+V 复制粘贴，Delete 删除，Ctrl+Z / Ctrl+Y 撤销与重做。",
      "导航与绘制：中键拖动平移，滚轮缩放，F 适应画布。L 开始布线，Shift 临时正交，T 插入文字。Shift+I 进入模块内部，Shift+O 返回外层。",
    ],
  },
  {
    title: "在 Codex 中使用 EasyArch Skill",
    goal: "让 Codex 按 EasyArch 工程格式创建、修改和检查设计。",
    steps: [
      "桌面版可用下方按钮导出随应用提供的 Skill。GitHub 发布页也提供同版本的 Skill 压缩包。",
      "解压后，将包含 SKILL.md、agents、references 和 scripts 的 easyarch 文件夹放进用户目录的 .codex/skills 下。如果设置了 CODEX_HOME，请使用该目录下的 skills。",
      "在含有 EasyArch 源码的工作区打开 Codex，可以这样提问：“用 $easyarch 创建一个 8 位直通模块，保存为工程，并检查 din 到 dout 的连接。”",
    ],
  },
];

export function initTutorial(desktop) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId("tutorial"), topic = byId("tutorial-topic");
  const back = byId("tutorial-prev"), next = byId("tutorial-next");
  const skill = byId("tutorial-skill"), status = byId("tutorial-status");
  for (const [index, lesson] of lessons.entries()) topic.add(new Option(lesson.title, index));
  function render(index) {
    const {goal, steps} = lessons[index];
    topic.selectedIndex = index;
    const intro = document.createElement("p"), list = document.createElement("ol");
    intro.textContent = goal;
    for (const text of steps) {
      const item = document.createElement("li");
      item.textContent = text;
      list.append(item);
    }
    byId("tutorial-lesson").replaceChildren(intro, list);
    back.disabled = index === 0;
    const last = index === lessons.length - 1;
    next.textContent = last ? "完成教学" : "下一节";
    skill.hidden = !desktop || !last;
    status.hidden = true;
    byId("tutorial-lesson").parentElement.scrollTop = 0;
  }
  function open() {
    render(topic.selectedIndex);
    dialog.showModal();
    topic.focus();
  }
  topic.onchange = () => render(topic.selectedIndex);
  back.onclick = () => render(topic.selectedIndex - 1);
  next.onclick = () => {
    if (topic.selectedIndex < lessons.length - 1) render(topic.selectedIndex + 1);
    else { dialog.close(); render(0); }
  };
  skill.onclick = async () => {
    skill.disabled = true;
    try {
      const path = await desktop.invoke("export_skill");
      status.hidden = !path;
      if (path) status.textContent = "Skill 已保存到 " + path;
    } catch (err) {
      status.hidden = false;
      status.textContent = "导出失败：" + err;
    } finally { skill.disabled = false; }
  };
  byId("tutorial-close").onclick = () => dialog.close();
  byId("settings-tutorial").onclick = byId("help").onclick = open;
}

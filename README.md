# PaperPilot · 英文论文速读

> **一句话定位**：英文论文速读工具——翻译对照 + 结构化精读 + 证据回查。
> 检索或上传 PDF，原文/译文对照着读，10 分钟拿到结构化笔记，每条结论都能跳回原文页码核对，最后导出 Markdown / DOCX 进自己的笔记软件。

给懒得逐句翻译英文论文、又不想让 AI 总结「查无此句」的人。默认离线规则模式可用，不填任何 API Key 也能跑完主线；接入自己的云端大模型后可整篇翻译、增强精读提取。

**在线入口**

- **真实应用（ModelScope 创空间）**：https://modelscope.cn/studios/shenliuyu/paperpilot
- **展示页（含实录视频）**：https://paperpilot-showcase.pages.dev/
- **GitHub Pages**：https://shenliuyu18.github.io/paperpilot-agent/
- **GitHub 仓库**：https://github.com/shenliuyu18/paperpilot-agent

ModelScope 免费 CPU 资源可能受配额或休眠影响；上传文件与笔记存在当前实例本地。两个 Pages 是静态展示页，不运行后端。

## 主线：五步读完一篇

首页只呈现这一条链路，打开论文默认进入翻译对照阅读：

1. **检索 / 上传 PDF** —— arXiv / Crossref / Europe PMC 等多源聚合检索，或直接上传本地 PDF（可多篇）自动解析章节与页码。
2. **翻译对照阅读** —— 逐节原文/译文对照，公式、引用、URL 用占位符保护，数字与占位符自动校验；已翻译章节默认全部展开对照。无密钥时走公共翻译接口（Microsoft Edge 内置翻译优先、Google 次之、MyMemory 兜底，自动切换；可用环境变量 `PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS=mymemory` 只用某一条通道，或自定顺序如 `google,edge`），配置模型后整篇翻译。
3. **精读提取** —— 结构化抽出研究问题、方法、关键指标（含数值与测试条件）、局限；每条结论绑定章节、页码与逐字原文引句。
4. **多篇对比** —— 勾选多篇生成横向对比表，并给出可比性判定（条件不同就明说不可直接比较）。
5. **导出笔记** —— Markdown / DOCX，含证据账本与原文定位，方便进 Obsidian、Notion 等笔记软件继续整理。

**证据回查**是这条链路的底线：精读与对比里的每条证据都能点「原文 p.N」跳回 PDF 对应页并高亮原句；没有文本层时明确返回「未定位」，不伪造坐标；数值缺失时明说缺失，不编造。

## 快速开始

```bash
python -m venv .venv
.venv/bin/pip install -r paperpilot/requirements.txt
cd paperpilot
../.venv/bin/python run.py             # http://127.0.0.1:8765
```

Windows 上把 `.venv/bin/` 换成 `.venv\Scripts\`。第一次来可以点首页「一键看演示」，用内置演示语料跑一遍主线，不消耗任何模型额度。

## 云端大模型配置（可选，Key 自填）

翻译整篇与精读增强走你自己的云端大模型，费用自理、Key 只存当前实例：

- 界面配置：顶栏「模型设置」→ 选供应商（DeepSeek / Kimi / 任意 OpenAI-compatible 接口）→ 填接口地址、模型名与 API Key → 先「测试连接」→「保存并启用」，无需重启。
- 或环境变量：

```bash
export PAPERPILOT_LLM_API_KEY=...
export PAPERPILOT_LLM_BASE_URL=https://api.deepseek.com/v1
export PAPERPILOT_LLM_MODEL=deepseek-chat
```

不配置也能用：检索、解析、精读、对比、导出走离线规则，翻译走公共接口预览；模型调用失败时自动回退规则结果并标记，不会静默出错。所有模型调用统一走网关并留审计记录（用途、模型、时延、降级原因）。

## 高级工具

主线之外的功能都收在顶栏「高级工具」抽屉里，点任意一项在旧界面（`/static/legacy/`）直达对应面板，后端完整保留、按需打开：引用网络、概念图谱、创新点、研究空白、选题、草稿写作与证据核查、证据问答、研究任务（Agent 自主运行）、研究项目、研究档案、Copilot、我的库、评测。它们不是默认路径，第一次用不需要碰。

## 边界（明确不做什么）

- **机器译文只是阅读辅助**：引用前请对照原文；数字/公式占位符校验异常会标黄。
- **不做事实真伪裁决**：核查衡量「措辞重合 + 数值是否出现」，不是判断对错；模型回答质量没有人工评分。
- **单实例本地存储**：上传文件与笔记是本地 JSON，没有多租户隔离；不要把不可信用户接到同一实例。
- **扫描件效果有限**：无文本层的 PDF 无法词级定位高亮，会明确提示而不是假装成功。

## 质量

```bash
cd paperpilot
../.venv/bin/python -m unittest discover -s tests -p 'test_*.py'   # 729 个测试
```

## 目录结构

```
paperpilot/
├── app/             FastAPI 应用：路由、服务、存储
├── static/          单页前端（原生 JS，无构建步骤）
├── tests/           单元测试
├── scripts/         验收、审计、评测脚本
├── data/            演示语料（运行时数据不进仓库）
└── run.py           本地启动入口
```

完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。

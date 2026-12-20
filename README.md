# PaperPilot · 英文论文速读

> 英文论文速读工具——**翻译对照 + 结构化精读 + 证据回查**。检索或上传 PDF，原文/译文对照着读，拿到结构化笔记，每条结论都能跳回原文页码核对，最后导出 Markdown / DOCX 进自己的笔记软件。

[![CI](https://github.com/shenliuyu18/paperpilot-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/shenliuyu18/paperpilot-agent/actions/workflows/ci.yml)

给懒得逐句翻译英文论文、又不想让 AI 总结「查无此句」的人。默认离线规则模式可用，**不填任何 API Key 也能跑完主线**；接入自己的云端大模型后可整篇翻译、增强精读提取。

**在线入口**

- **真实应用（ModelScope 创空间）**：<https://modelscope.cn/studios/shenliuyu/paperpilot>
- **展示页（含实录视频）**：<https://paperpilot-showcase.pages.dev/>
- **GitHub Pages**：<https://shenliuyu18.github.io/paperpilot-agent/>
- **GitHub 仓库**：<https://github.com/shenliuyu18/paperpilot-agent>

ModelScope 免费 CPU 资源可能受配额或休眠影响；上传文件与笔记存在当前实例本地。两个 Pages 是静态展示页，不运行后端。

## 功能特性

首页只呈现一条主线，打开论文默认进入翻译对照阅读，五步读完一篇：

1. **检索 / 上传 PDF** —— arXiv / Crossref / Europe PMC 等多源聚合检索，或直接上传本地 PDF（可多篇），自动解析章节与页码。
2. **翻译对照阅读** —— 逐节原文/译文对照，公式、引用、URL 用占位符保护，数字与占位符自动校验；已翻译章节默认全部展开对照。无密钥时走公共翻译接口（Microsoft Edge 内置翻译优先、Google 次之、MyMemory 兜底，自动切换），配置模型后整篇翻译。
3. **精读提取** —— 结构化抽出研究问题、方法、关键指标（含数值与测试条件）、局限；每条结论绑定章节、页码与逐字原文引句。
4. **多篇对比** —— 勾选多篇生成横向对比表，并给出可比性判定（条件不同就明说不可直接比较）。
5. **导出笔记** —— Markdown / DOCX，含证据账本与原文定位，方便进 Obsidian、Notion 等笔记软件继续整理。

**证据回查**是这条链路的底线：精读与对比里的每条证据都能点「原文 p.N」跳回 PDF 对应页并高亮原句；没有文本层时明确返回「未定位」，不伪造坐标；数值缺失时明说缺失，不编造。

### 高级工具

主线之外的功能都收在顶栏「高级工具」抽屉里，点任意一项在旧界面（`/static/legacy/`）直达对应面板，后端完整保留、按需打开：引用网络、概念图谱、创新点、研究空白、选题、草稿写作与证据核查、证据问答、研究任务（Agent 自主运行）、研究项目、研究档案、Copilot、我的库、评测。它们不是默认路径，第一次用不需要碰。

## 快速开始

前置：Python 3.12（CI 与 Docker 镜像均使用 3.12）。

```bash
git clone https://github.com/shenliuyu18/paperpilot-agent.git
cd paperpilot-agent
python -m venv .venv
.venv/bin/pip install -r paperpilot/requirements.txt
cd paperpilot
../.venv/bin/python run.py             # http://127.0.0.1:8765
```

Windows 上把 `.venv/bin/` 换成 `.venv\Scripts\`，也可以在 `paperpilot/` 目录双击 `start.bat`。启动参数：`python run.py --host 127.0.0.1 --port 8765 --no-browser`。

第一次来可以点首页「一键看演示」，用内置演示语料跑一遍主线，不消耗任何模型额度。

也可以用 Docker（在 `paperpilot/` 目录）：

```bash
docker compose up --build             # http://127.0.0.1:8765
```

## 使用说明

1. 在首页检索论文，或上传本地 PDF；打开论文后默认进入翻译对照阅读。
2. 逐节对照原文/译文；校验异常的数字/公式占位符会标黄，引用前请对照原文。
3. 切到精读查看结构化提取，点「原文 p.N」回查证据所在页与原句。
4. 需要横向比较时勾选多篇生成对比表；注意可比性判定，不可直接比较时会明说。
5. 导出 Markdown / DOCX 笔记，带证据账本与原文定位。

## 配置

### 云端大模型（可选，Key 自填）

翻译整篇与精读增强走你自己的云端大模型，费用自理、Key 只存当前实例：

- 界面配置：顶栏「模型设置」→ 选供应商（DeepSeek / Kimi / 任意 OpenAI-compatible 接口）→ 填接口地址、模型名与 API Key → 先「测试连接」→「保存并启用」，无需重启。
- 或环境变量：

```bash
export PAPERPILOT_LLM_API_KEY=你的Key
export PAPERPILOT_LLM_BASE_URL=https://api.deepseek.com/v1
export PAPERPILOT_LLM_MODEL=deepseek-chat
```

更多可选变量（超时、重试、Key 是否落盘、Embedding 重排、Crossref 联系邮箱、订阅调度等）见 [`paperpilot/.env.example`](paperpilot/.env.example)。共享/公开实例建议设 `PAPERPILOT_LLM_PERSIST_KEY=0`，Key 只存进程内存、不写盘、不回显。

不配置也能用：检索、解析、精读、对比、导出走离线规则，翻译走公共接口预览；模型调用失败时自动回退规则结果并标记，不会静默出错。所有模型调用统一走网关并留审计记录（用途、模型、时延、降级原因）。

### 公共翻译通道

无密钥时默认按 `edge,google,mymemory` 顺序自动切换，可用环境变量调整：

```bash
export PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS=mymemory   # 只用某一条通道
export PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS=google,edge  # 自定顺序
```

注意：公共翻译会把所选文本发送到对应的公共翻译服务，涉密论文请改用自己的模型或离线模式，不要走公共通道。

## 边界（明确不做什么）

- **机器译文只是阅读辅助**：引用前请对照原文；数字/公式占位符校验异常会标黄。
- **不做事实真伪裁决**：核查衡量「措辞重合 + 数值是否出现」，不是判断对错；模型回答质量没有人工评分。
- **单实例本地存储**：上传文件与笔记是本地 JSON，没有多租户隔离；不要把不可信用户接到同一实例。
- **扫描件效果有限**：无文本层的 PDF 无法词级定位高亮，会明确提示而不是假装成功。

## 开发与测试

后端为 FastAPI，前端为原生 JS 单页应用（无构建步骤）。CI（`.github/workflows/ci.yml`）在 Python 3.12 上跑编译检查与 pytest：

```bash
cd paperpilot
../.venv/bin/pip install -r requirements.txt pytest
../.venv/bin/python -m pytest tests -q
```

也可以用标准库 unittest 运行同一套测试：

```bash
../.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
```

## 项目结构

```text
paperpilot-agent/
├── paperpilot/          应用本体
│   ├── app/             FastAPI 应用：路由、服务（app/services/）、存储
│   ├── static/          新界面单页前端（原生 JS，无构建步骤）
│   │   └── legacy/      旧界面，高级工具抽屉深链到这里
│   ├── tests/           单元测试
│   ├── scripts/         验收、审计、评测脚本
│   ├── data/            演示语料（运行时数据不进仓库）
│   ├── prompts/         提示词
│   ├── docs/            设计规格
│   ├── Dockerfile       容器镜像（Python 3.12 + Tesseract OCR）
│   ├── docker-compose.yml
│   ├── requirements.txt
│   └── run.py           本地启动入口（默认 127.0.0.1:8765）
├── modelscope_space/    ModelScope 创空间部署文件
├── showcase/            静态展示页（Cloudflare Pages / GitHub Pages）
├── demo/                演示脚本与音频素材
├── deploy/              各平台部署脚本
└── CHANGELOG.md         完整版本记录
```

完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

本仓库暂未提供 `LICENSE` 文件、未声明开源许可证；在许可证补齐之前，默认保留所有权利，使用或分发前请先联系作者确认。

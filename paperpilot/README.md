# PaperPilot · 英文论文速读

> 翻译对照 + 结构化精读 + 证据回查。主线五步：检索/上传 PDF → 翻译对照阅读 → 精读提取 → 多篇对比 → 导出 Markdown/DOCX。

完整说明（定位、主线功能、云端模型配置、边界）见仓库根目录 [README.md](../README.md)。

## 本地运行

```bash
pip install -r requirements.txt
python run.py             # http://127.0.0.1:8765
```

或用 uvicorn 直接起：

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8765
```

默认离线规则模式可用；接入自己的云端大模型（顶栏「模型设置」填 API Key，或设 `PAPERPILOT_LLM_API_KEY` / `PAPERPILOT_LLM_BASE_URL` / `PAPERPILOT_LLM_MODEL` 环境变量）后可整篇翻译并增强精读。

## 测试

```bash
python -m unittest discover -s tests -p 'test_*.py'
```

# TopLeftMemo

一个原生 macOS（Swift / SwiftUI）**左上角悬浮备忘录与强提醒小组件**，支持 **DDL 前 24h / 12h / 3h 三次强制手动确认提醒**，并通过 **标准 MCP Server** 与 **内置多模型 OpenAI 兼容 API** 同时联动 **Antigravity、Codex、DeepSeek API、Gemini** 等多种 AI。

---

## 核心特性

1. **左上角极简毛玻璃悬浮窗**
   - 平时折叠为屏幕左上角（菜单栏下方）的半透明小胶囊，显示未完成待办数量与最近 DDL 倒计时。
   - **鼠标悬停自动展开**为完整备忘卡片，**移开自动收起**；正在输入或点击图钉锁定时保持展开。
2. **DDL 三次强提醒（24h / 12h / 3h）**
   - 对设有截止时间（DDL）的任务，默认在距截止 **24 小时、12 小时、3 小时** 时分别触发置顶强提醒浮层。
   - 弹窗不会自动消失，必须由用户手动点击 **「现在完成」**、**「延后提醒（15m / 1h / 3h）」** 或 **「已知晓本轮，等待下一节点」**。
3. **多 AI 双向联动**
   - **MCP Server 通道（零依赖 Python）**：支持 **Antigravity**、**Codex CLI**、**Claude Code / Cursor** 等任意 MCP 客户端直接读写备忘、拆解任务、排优先级和设置 DDL，小组件毫秒级实时同步刷新。
   - **内置 API 引擎**：支持在小组件设置面板直接配置 **DeepSeek API**、**OpenAI / Codex**、**Gemini (OpenAI 兼容)** 或 **自定义 Base URL（如 Ollama）**，一键点击「AI 整理」即可自动评估优先级与行动建议。

---

## 快速构建与运行

环境要求：macOS 14+、Swift 6+（Xcode Command Line Tools）、Python 3.9+。

```bash
git clone <your-repo-url>
cd TopLeftMemo
./scripts/build_app.sh
open dist/TopLeftMemo.app
```

构建完成后可将 `dist/TopLeftMemo.app` 拖入 `/Applications` 目录开机使用。

---

## 配置 AI 联动（MCP 客户端）

本地共享数据文件位于：
`~/Library/Application Support/TopLeftMemo/memos.json`

### 1. Antigravity / Cursor / Claude Desktop (`mcp_config.json`)

```json
{
  "mcpServers": {
    "topleft-memo": {
      "command": "python3",
      "args": ["/path/to/TopLeftMemo/mcp-server/server.py"]
    }
  }
}
```

### 2. Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.topleft-memo]
command = "python3"
args = ["/path/to/TopLeftMemo/mcp-server/server.py"]
```

### 3. DeepSeek / OpenAI / 自定义 API

打开左上角小组件右上角 ⚙️ **设置**，选择预设（DeepSeek / OpenAI / Gemini / 自定义），填入 `API Key` 后点击完成。API Key 仅保存在本机 `~/Library/Application Support/TopLeftMemo/ai_config.json`（已被 `.gitignore` 忽略，不会进入 Git 仓库）。

---

## MCP 工具列表

- `list_memos`：列出待办 / 已完成 / 全部备忘
- `add_memo`：新增备忘（支持 `priority`、`due_at`、`reminder_hours` 默认 `[24, 12, 3]`）
- `update_memo`：修改标题、备注、优先级或 DDL
- `prioritize_memos`：批量整理优先级与行动建议
- `complete_memo`：标记完成
- `snooze_memo`：延后提醒（分钟）
- `delete_memo`：删除备忘

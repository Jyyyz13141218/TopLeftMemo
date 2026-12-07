# TopLeftMemo (macOS + Windows 跨平台多设备互联版)

一个支持 **macOS / Windows 双系统** 的**左上角悬浮备忘录与强提醒小组件**（同时保留原生 macOS SwiftUI 版本与手机网页端），支持 **DDL 前 24h / 12h / 3h 强制手动确认提醒**、**账号登录与多设备实时互联同步**，并通过 **标准 MCP Server** 与 **内置多模型 OpenAI 兼容 API** 联动 **Antigravity、Codex、DeepSeek API、Gemini** 等多种 AI。

---

## 核心特性

1. **macOS & Windows 双系统左上角毛玻璃悬浮窗**
   - 平时折叠为屏幕左上角的半透明小胶囊，显示未完成待办数量、最近 DDL 倒计时与云端在线状态点。
   - **鼠标悬停自动展开**为完整备忘卡片，**移开自动收起**；正在输入、打开设置/登录或点击图钉锁定时保持展开。
   - 支持系统托盘 / 菜单栏图标快捷控制。
2. **多端同步与登录互联**
   - **自建实时同步后端（`backend/`，Node.js + WebSocket + SQLite）**：支持账号注册 / 登录，多台 macOS / Windows 设备登录后毫秒级实时推送同步，支持离线编辑与 LWW 自动合并。
   - **原生 macOS 生态同步（`Sources/`）**：支持 iCloud Drive、GitHub Gist 及手机网页端（`web/index.html` / `docs/index.html`）。
3. **DDL 强提醒**
   - 默认在截止前 **24h、12h、3h** 分三次触发置顶强提醒浮层与系统通知，必须手动点击 **「现在完成」**、**「延后提醒（15m / 1h / 3h）」** 或 **「已知晓本轮，等待下一节点」**。
4. **多 AI 双向联动**
   - **MCP Server（`mcp-server/server.py`）**：零依赖 Python stdio 服务，自动适配 macOS / Windows 数据目录，并支持云端同步。
   - **内置 API 引擎**：支持 DeepSeek API、OpenAI / Codex、Gemini (OpenAI 兼容) 或自定义 Base URL（如 Ollama）。

---

## 快速启动

### 1. 启动多设备同步后端（可本地运行或 Docker 部署）

```bash
cd backend
npm install
npm start
# 默认监听 http://localhost:3789
```

或使用 Docker Compose 一键部署：

```bash
JWT_SECRET=your-long-random-secret docker compose up -d
```

### 2. 启动跨平台桌面端（macOS / Windows）

```bash
cd desktop
npm install
npm start
```

打包安装包：
- Windows (`.exe` 安装包 / 便携版)：`npm run build:win`
- macOS (`.dmg` / `.zip`)：`npm run build:mac`

### 3. 原生 macOS SwiftUI 版构建与一键接入 MCP

```bash
./scripts/build_app.sh
./scripts/setup_mcp.sh
open dist/TopLeftMemo.app
```

---

## 配置 AI 联动（MCP 客户端）

本地数据目录：
- **macOS**：`~/Library/Application Support/TopLeftMemo/`
- **Windows**：`%APPDATA%\TopLeftMemo\`

在 Antigravity / Cursor / Claude Desktop (`mcp_config.json`) 中配置：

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

Windows 下若命令为 `python`，将 `"command"` 改为 `"python"` 即可。

---

## MCP 工具列表

- `list_memos`：列出待办 / 已完成 / 全部备忘
- `add_memo`：新增备忘（支持 `priority`、`due_at`、`deadline_mode`、`reminder_hours`）
- `update_memo`：修改标题、备注、优先级或 DDL
- `prioritize_memos`：批量整理优先级与行动建议
- `complete_memo`：标记完成
- `snooze_memo`：延后提醒（分钟）
- `delete_memo`：删除备忘

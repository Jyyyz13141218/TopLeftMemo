# TopLeftMemo

一个原生 macOS（Swift / SwiftUI）**左上角悬浮备忘录与强提醒小组件**，支持**自定义日期时间 DDL**、区分 **「在此之前完成（24h/12h/3h 提醒）」** 与 **「准点必须完成（1h/准点提醒）」**、**多端云同步（iCloud Drive + GitHub Gist + 手机网页端）**，并可与 **Antigravity、Codex、DeepSeek API、Gemini** 等多种 AI 双向联动。

---

## 核心特性

1. **左上角极简毛玻璃悬浮窗**
   - 平时折叠为屏幕左上角（菜单栏下方）的半透明小胶囊，显示未完成待办数量与最近 DDL 倒计时。
   - **鼠标悬停自动展开**为完整备忘卡片，**移开自动收起**；正在输入或点击图钉锁定时保持展开。
2. **DDL 日期时间与双模式强提醒**
   - 支持快捷预设或直接选择 **具体日期与时间**。
   - **在此之前完成（`before`）**：默认在截止前 **24h、12h、3h** 分三次触发置顶强提醒。
   - **准点必须完成（`exact`）**：默认在提前 **1h** 与 **准点时刻（0h）** 触发强提醒。
   - 提醒浮层不会自动消失，必须手动点击 **「现在完成」**、**「延后提醒（15m / 1h / 3h）」** 或 **「已知晓本轮」**。
3. **多端同步（Mac / 其他电脑 / 手机端）**
   - **iCloud Drive（Apple 生态）**：在设置 →「多端同步」选择 `iCloud Drive`，同一 Apple ID 下的 Mac 自动同步。
   - **GitHub Gist 私有云同步（全平台电脑 & 手机）**：在设置 →「多端同步」选择 `GitHub Gist`，填入 GitHub Token（勾选 `gist` 权限）即可自动创建私有 Gist 并按 `id + updatedAt` 双向合并。
   - **手机 / 浏览器通用端（`web/index.html`）**：可直接在手机浏览器打开（或部署到 GitHub Pages），填入同一个 Token 与 Gist ID，即可随时查看、添加和勾选备忘。
4. **多 AI 双向联动**
   - **MCP Server（Antigravity / Codex CLI / Cursor）**：零依赖 Python stdio 服务，直接读写备忘并实时刷新小组件。
   - **内置 API 引擎**：支持配置 DeepSeek API、OpenAI / Codex、Gemini (OpenAI 兼容) 或自定义 Base URL，点击「AI 整理」自动排优先级。

---

## 快速构建与一键接入 Antigravity / Codex

```bash
git clone https://github.com/Jyyyz13141218/TopLeftMemo.git
cd TopLeftMemo
./scripts/build_app.sh
./scripts/setup_mcp.sh
open dist/TopLeftMemo.app
```

运行 `./scripts/setup_mcp.sh` 后，会自动将 `topleft-memo` 写入：
- Antigravity: `~/.gemini/antigravity/mcp_config.json`
- Codex CLI: `~/.codex/config.toml`

重启 Antigravity / Codex 后，即可直接在对话里说：
> 「帮我记一条今天 18:00 去动车站接对象，设为准点必须完成」
> 「帮我查看并整理一下左上角备忘录的优先级」

---

## MCP 工具列表

- `list_memos`：列出待办 / 已完成 / 全部备忘
- `add_memo`：新增备忘（支持 `priority`、`due_at`、`deadline_mode`: `before`/`exact`、`reminder_hours`）
- `update_memo`：修改标题、备注、优先级或 DDL
- `prioritize_memos`：批量整理优先级与行动建议
- `complete_memo`：标记完成
- `snooze_memo`：延后提醒（分钟）
- `delete_memo`：删除备忘

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SERVER_PATH="$ROOT_DIR/mcp-server/server.py"
chmod +x "$SERVER_PATH"

# 1. Antigravity (~/.gemini/antigravity/mcp_config.json)
AGY_CFG="$HOME/.gemini/antigravity/mcp_config.json"
mkdir -p "$(dirname "$AGY_CFG")"
python3 - "$AGY_CFG" "$SERVER_PATH" << 'PY'
import json, sys
from pathlib import Path

cfg_path = Path(sys.argv[1])
server_path = sys.argv[2]
data = {}
if cfg_path.exists():
    try:
        data = json.loads(cfg_path.read_text(encoding="utf-8"))
    except Exception:
        data = {}
data.setdefault("mcpServers", {})
data["mcpServers"]["topleft-memo"] = {
    "command": "python3",
    "args": [server_path],
}
cfg_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Updated Antigravity MCP config: {cfg_path}")
PY

# 2. Codex CLI (~/.codex/config.toml)
CODEX_CFG="$HOME/.codex/config.toml"
if [ -d "$HOME/.codex" ]; then
  if [ -f "$CODEX_CFG" ] && grep -q '\[mcp_servers\.topleft-memo\]' "$CODEX_CFG"; then
    echo "Codex MCP config already contains topleft-memo: $CODEX_CFG"
  else
    cat >> "$CODEX_CFG" << EOF

[mcp_servers.topleft-memo]
command = "python3"
args = ["$SERVER_PATH"]
EOF
    echo "Updated Codex MCP config: $CODEX_CFG"
  fi
fi

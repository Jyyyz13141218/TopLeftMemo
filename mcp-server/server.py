#!/usr/bin/env python3
"""
TopLeftMemo MCP Server (stdio, zero external dependencies).
Compatible with Antigravity, Codex CLI, Claude Code, Cursor, and any MCP client.
Reads and writes ~/Library/Application Support/TopLeftMemo/memos.json atomically.
"""

import json
import os
import sys
import tempfile
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional


def get_app_dir() -> Path:
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA")
        if appdata:
            return Path(appdata) / "TopLeftMemo"
        return Path.home() / "AppData" / "Roaming" / "TopLeftMemo"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "TopLeftMemo"
    xdg = os.environ.get("XDG_CONFIG_HOME")
    if xdg:
        return Path(xdg) / "TopLeftMemo"
    return Path.home() / ".config" / "TopLeftMemo"


def get_memos_path() -> Path:
    custom = os.environ.get("TOPLEFT_MEMO_FILE")
    if custom:
        return Path(custom).expanduser()
    app_dir = get_app_dir()
    if sys.platform == "darwin":
        sync_cfg_path = app_dir / "sync_config.json"
        if sync_cfg_path.exists():
            try:
                cfg = json.loads(sync_cfg_path.read_text(encoding="utf-8"))
                if cfg.get("mode") == "iCloudDrive":
                    icloud = Path.home() / "Library" / "Mobile Documents" / "com~apple~CloudDocs" / "TopLeftMemo" / "memos.json"
                    if icloud.parent.parent.exists():
                        return icloud
            except Exception:
                pass
    return app_dir / "memos.json"


def sync_to_cloud_if_configured(db: Dict[str, Any]) -> None:
    server_url = os.environ.get("TOPLEFT_MEMO_API_URL", "").strip()
    token = os.environ.get("TOPLEFT_MEMO_TOKEN", "").strip()
    device_id = "mcp-server"

    if not server_url or not token:
        auth_file = get_app_dir() / "auth_config.json"
        if auth_file.exists():
            try:
                auth = json.loads(auth_file.read_text(encoding="utf-8"))
                server_url = str(auth.get("serverUrl") or "").strip()
                token = str(auth.get("token") or "").strip()
                device_id = str(auth.get("deviceId") or "mcp-server")
            except Exception:
                return

    if not server_url or not token:
        return

    url = server_url.rstrip("/") + "/api/memos/sync"
    body = json.dumps({"deviceId": device_id, "memos": db.get("memos", [])}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=3):
            pass
    except Exception:
        # Local atomic save already succeeded; desktop app will sync when online.
        pass


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_db() -> Dict[str, Any]:
    path = get_memos_path()
    if not path.exists():
        return {"version": 1, "memos": []}
    raw = path.read_text(encoding="utf-8").strip()
    if not raw:
        return {"version": 1, "memos": []}
    data = json.loads(raw)
    if "memos" not in data or not isinstance(data["memos"], list):
        data["memos"] = []
    return data


def save_db(db: Dict[str, Any]) -> None:
    path = get_memos_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=str(path.parent), prefix=".memos.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(db, f, ensure_ascii=False, indent=2, sort_keys=True)
        os.replace(tmp_path, path)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise
    sync_to_cloud_if_configured(db)


TOOLS: List[Dict[str, Any]] = [
    {
        "name": "list_memos",
        "description": "List memos from TopLeftMemo. Filter by status: pending, completed, or all.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "enum": ["pending", "completed", "all"],
                    "default": "pending",
                }
            },
        },
    },
    {
        "name": "add_memo",
        "description": (
            "Add a new memo/reminder to TopLeftMemo. "
            "IMPORTANT FOR AI: Before calling this tool, if the user has NOT clearly specified "
            "(1) the exact date and time (due_at), or "
            "(2) whether it should be completed BEFORE that time ('before': 24h/12h/3h reminders) "
            "or AT that exact time ('exact': 1h/0h reminders), "
            "you MUST ask the user to clarify both before calling add_memo (unless they explicitly say no deadline)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "Memo title"},
                "notes": {"type": "string", "default": "", "description": "Optional details or action steps"},
                "priority": {"type": "string", "enum": ["high", "medium", "low"], "default": "medium"},
                "due_at": {"type": "string", "description": "Specific ISO8601 date and time, e.g. 2026-12-07T18:00:00+08:00"},
                "deadline_mode": {
                    "type": "string",
                    "enum": ["before", "exact"],
                    "description": "'before' = 在此之前完成 (24h/12h/3h reminders); 'exact' = 准点/到点必须完成 (1h/0h reminders). Always confirm with user if unclear.",
                },
                "reminder_hours": {
                    "type": "array",
                    "items": {"type": "integer"},
                    "description": "Hours before due_at to trigger strong reminders",
                },
            },
            "required": ["title"],
        },
    },
    {
        "name": "update_memo",
        "description": "Update an existing memo's title, notes, priority, due_at, or reminder_hours.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "Memo UUID"},
                "title": {"type": "string"},
                "notes": {"type": "string"},
                "priority": {"type": "string", "enum": ["high", "medium", "low"]},
                "due_at": {"type": "string", "description": "ISO8601 deadline or empty string to clear"},
                "reminder_hours": {"type": "array", "items": {"type": "integer"}},
            },
            "required": ["id"],
        },
    },
    {
        "name": "complete_memo",
        "description": "Mark a memo as completed by its UUID.",
        "inputSchema": {
            "type": "object",
            "properties": {"id": {"type": "string"}},
            "required": ["id"],
        },
    },
    {
        "name": "snooze_memo",
        "description": "Snooze an active memo reminder for N minutes.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "minutes": {"type": "integer", "default": 60},
            },
            "required": ["id"],
        },
    },
    {
        "name": "delete_memo",
        "description": "Delete a memo by its UUID.",
        "inputSchema": {
            "type": "object",
            "properties": {"id": {"type": "string"}},
            "required": ["id"],
        },
    },
    {
        "name": "prioritize_memos",
        "description": "Batch update priorities, notes, or due_at for multiple memos.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "updates": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": {"type": "string"},
                            "priority": {"type": "string", "enum": ["high", "medium", "low"]},
                            "notes": {"type": "string"},
                            "due_at": {"type": "string"},
                        },
                        "required": ["id"],
                    },
                }
            },
            "required": ["updates"],
        },
    },
]


def handle_tool_call(name: str, args: Dict[str, Any]) -> str:
    db = load_db()
    memos: List[Dict[str, Any]] = db["memos"]
    ts = now_iso()

    if name == "list_memos":
        status = args.get("status", "pending")
        active = [m for m in memos if not m.get("deletedAt")]
        if status == "pending":
            filtered = [m for m in active if not m.get("isCompleted", False)]
        elif status == "completed":
            filtered = [m for m in active if m.get("isCompleted", False)]
        else:
            filtered = active
        return json.dumps({"count": len(filtered), "memos": filtered}, ensure_ascii=False, indent=2)

    if name == "add_memo":
        deadline_mode = args.get("deadline_mode", "before")
        default_hours = [1, 0] if deadline_mode == "exact" else [24, 12, 3]
        item: Dict[str, Any] = {
            "id": str(uuid.uuid4()).upper(),
            "title": args["title"].strip(),
            "notes": args.get("notes", ""),
            "priority": args.get("priority", "medium"),
            "deadlineMode": deadline_mode,
            "reminderHours": sorted(args.get("reminder_hours") or default_hours, reverse=True),
            "triggeredStages": [],
            "isCompleted": False,
            "createdAt": ts,
            "updatedAt": ts,
            "source": "ai",
        }
        if args.get("due_at"):
            item["dueAt"] = args["due_at"]
        memos.insert(0, item)
        save_db(db)
        return json.dumps({"added": item}, ensure_ascii=False, indent=2)

    if name == "update_memo":
        target_id = args["id"].upper()
        for m in memos:
            if m.get("id", "").upper() == target_id:
                for k_arg, k_json in [("title", "title"), ("notes", "notes"), ("priority", "priority")]:
                    if k_arg in args and args[k_arg] is not None:
                        m[k_json] = args[k_arg]
                if "due_at" in args:
                    if args["due_at"]:
                        m["dueAt"] = args["due_at"]
                    else:
                        m.pop("dueAt", None)
                if "reminder_hours" in args and args["reminder_hours"]:
                    m["reminderHours"] = sorted(args["reminder_hours"], reverse=True)
                m["updatedAt"] = ts
                m["source"] = "ai"
                save_db(db)
                return json.dumps({"updated": m}, ensure_ascii=False, indent=2)
        raise ValueError(f"Memo not found: {args['id']}")

    if name == "complete_memo":
        target_id = args["id"].upper()
        for m in memos:
            if m.get("id", "").upper() == target_id:
                m["isCompleted"] = True
                m["completedAt"] = ts
                m.pop("snoozedUntil", None)
                m["updatedAt"] = ts
                save_db(db)
                return json.dumps({"completed": m}, ensure_ascii=False, indent=2)
        raise ValueError(f"Memo not found: {args['id']}")

    if name == "snooze_memo":
        target_id = args["id"].upper()
        minutes = int(args.get("minutes", 60))
        snooze_ts = (datetime.now(timezone.utc) + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")
        for m in memos:
            if m.get("id", "").upper() == target_id:
                m["snoozedUntil"] = snooze_ts
                m["updatedAt"] = ts
                save_db(db)
                return json.dumps({"snoozed": m}, ensure_ascii=False, indent=2)
        raise ValueError(f"Memo not found: {args['id']}")

    if name == "delete_memo":
        target_id = args["id"].upper()
        found = False
        for m in memos:
            if m.get("id", "").upper() == target_id and not m.get("deletedAt"):
                m["deletedAt"] = ts
                m["updatedAt"] = ts
                found = True
                break
        if not found:
            raise ValueError(f"Memo not found: {args['id']}")
        save_db(db)
        return json.dumps({"deleted_id": args["id"]}, ensure_ascii=False)

    if name == "prioritize_memos":
        updates = {u["id"].upper(): u for u in args.get("updates", []) if "id" in u}
        changed = 0
        for m in memos:
            u = updates.get(m.get("id", "").upper())
            if not u:
                continue
            if "priority" in u:
                m["priority"] = u["priority"]
            if "notes" in u:
                m["notes"] = u["notes"]
            if "due_at" in u and u["due_at"]:
                m["dueAt"] = u["due_at"]
            m["updatedAt"] = ts
            m["source"] = "ai"
            changed += 1
        save_db(db)
        return json.dumps({"updated_count": changed}, ensure_ascii=False)

    raise ValueError(f"Unknown tool: {name}")


def send_response(msg: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main() -> None:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue

        req_id = req.get("id")
        method = req.get("method", "")
        params = req.get("params") or {}

        if method == "notifications/initialized":
            continue

        if req_id is None:
            continue

        try:
            if method == "initialize":
                result = {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "topleft-memo-mcp", "version": "1.0.0"},
                }
                send_response({"jsonrpc": "2.0", "id": req_id, "result": result})
            elif method == "tools/list":
                send_response({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}})
            elif method == "tools/call":
                tool_name = params.get("name", "")
                tool_args = params.get("arguments") or {}
                text = handle_tool_call(tool_name, tool_args)
                send_response({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"content": [{"type": "text", "text": text}]},
                })
            elif method == "ping":
                send_response({"jsonrpc": "2.0", "id": req_id, "result": {}})
            else:
                send_response({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Method not found: {method}"},
                })
        except Exception as exc:
            send_response({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": str(exc)},
            })


if __name__ == "__main__":
    main()

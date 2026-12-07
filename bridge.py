#!/usr/bin/env python3
"""Muse <-> MemHub 文件桥。

Muse 只能读写本机文件、跑不了本机程序，所以由 launchd 盯着 ~/MuseBridge/inbox：
Muse 放一个请求 JSON 进去，这里调用 memhub CLI，把结果写到 ~/MuseBridge/outbox/<id>.json。

只做两件事：
  recall   查记忆（memhub recall，本地只读）
  remember 加一条结论式记忆（memhub memories add，正文前加 "[来自 Muse]"）
别的一律拒绝。不经过 shell，参数用列表传；每次请求记日志到 ~/MuseBridge/bridge.log。
"""

from __future__ import annotations

import datetime as dt
import fcntl
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

HOME = Path.home()
ROOT = HOME / "MuseBridge"
INBOX, OUTBOX, DONE = ROOT / "inbox", ROOT / "outbox", ROOT / "done"
LOG = ROOT / "bridge.log"
LOCK = Path(__file__).resolve().parent / ".lock"
MEMHUB = str(HOME / ".local" / "bin" / "memhub")

MAX_REQUEST_BYTES = 20_000
MAX_QUERY_CHARS = 1_000
MAX_REMEMBER_CHARS = 2_000
RATE_LIMIT_PER_HOUR = 60
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def now_iso() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def log(msg: str) -> None:
    with LOG.open("a", encoding="utf-8") as fh:
        fh.write(f"[{now_iso()}] {msg}\n")


def write_out(req_id: str, payload: dict) -> None:
    payload = {"id": req_id, "finished_at": now_iso(), **payload}
    fd, tmp = tempfile.mkstemp(dir=OUTBOX, prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, OUTBOX / f"{req_id}.json")


def recent_count() -> int:
    """过去一小时处理过的请求数（看 done/ 里文件的修改时间）。"""
    cutoff = time.time() - 3600
    return sum(1 for p in DONE.iterdir() if p.is_file() and p.stat().st_mtime > cutoff)


def run_memhub(args: list[str], timeout: int = 40) -> tuple[int, str, str]:
    proc = subprocess.run([MEMHUB, *args], capture_output=True, text=True, timeout=timeout, check=False)
    return proc.returncode, proc.stdout, proc.stderr


def parse_json(text: str):
    try:
        return json.loads(text)
    except Exception:
        return None


def do_recall(req: dict) -> dict:
    query = req.get("query")
    if not isinstance(query, str) or not query.strip():
        return {"ok": False, "error": "recall 需要非空字符串字段 query"}
    query = query.strip()[:MAX_QUERY_CHARS]
    limit = req.get("limit", 8)
    limit = limit if isinstance(limit, int) and 1 <= limit <= 20 else 8
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".txt", delete=False) as tf:
        tf.write(query)
        qfile = tf.name
    try:
        rc, out, err = run_memhub(
            ["recall", "--query-file", qfile, "--limit", str(limit),
             "--character-budget", "8000", "--timeout-ms", "15000", "--json"]
        )
    finally:
        os.unlink(qfile)
    log(f"recall rc={rc} limit={limit} query={query[:200]!r}")
    data = parse_json(out)
    if rc in (0, 3) and data is not None:
        return {"ok": True, "op": "recall", "result": data}
    return {"ok": False, "op": "recall", "error": (err or out).strip()[:500] or f"memhub 退出码 {rc}"}


def do_remember(req: dict) -> dict:
    text = req.get("text")
    if not isinstance(text, str) or not text.strip():
        return {"ok": False, "error": "remember 需要非空字符串字段 text"}
    text = text.strip()
    if len(text) > MAX_REMEMBER_CHARS:
        return {"ok": False, "error": f"text 超过 {MAX_REMEMBER_CHARS} 字，请只写一条精简结论"}
    body = f"[来自 Muse] {text}"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".txt", delete=False) as tf:
        tf.write(body)
        cfile = tf.name
    try:
        rc, out, err = run_memhub(["memories", "add", "--content-file", cfile, "--json"])
    finally:
        os.unlink(cfile)
    log(f"remember rc={rc} text={text[:200]!r}")
    data = parse_json(out)
    if rc == 0:
        return {"ok": True, "op": "remember", "result": data if data is not None else out.strip()[:500]}
    return {"ok": False, "op": "remember", "error": (err or out).strip()[:500] or f"memhub 退出码 {rc}"}


def handle(path: Path) -> None:
    req_id = path.stem if ID_RE.match(path.stem) else f"bad-{int(time.time() * 1000)}"
    try:
        if path.stat().st_size > MAX_REQUEST_BYTES:
            result = {"ok": False, "error": "请求文件太大"}
        else:
            req = parse_json(path.read_text(encoding="utf-8"))
            if req is None:
                # Muse 可能还没写完：太新的先跳过，下次再看
                if time.time() - path.stat().st_mtime < 5:
                    return
                result = {"ok": False, "error": "不是合法 JSON"}
            elif not isinstance(req, dict):
                result = {"ok": False, "error": "请求必须是 JSON 对象"}
            elif recent_count() >= RATE_LIMIT_PER_HOUR:
                result = {"ok": False, "error": f"一小时内超过 {RATE_LIMIT_PER_HOUR} 次请求，稍后再试"}
            elif req.get("op") == "recall":
                result = do_recall(req)
            elif req.get("op") == "remember":
                result = do_remember(req)
            else:
                result = {"ok": False, "error": "op 只能是 recall 或 remember"}
    except subprocess.TimeoutExpired:
        result = {"ok": False, "error": "memhub 超时"}
    except Exception as exc:  # 保底：别让一个坏请求卡住整个队列
        result = {"ok": False, "error": f"内部错误：{exc}"}
    if not result.get("ok"):
        log(f"reject id={req_id} error={result.get('error')!r}")
    write_out(req_id, result)
    shutil.move(str(path), str(DONE / f"{req_id}-{int(time.time())}.json"))


def main() -> None:
    for d in (INBOX, OUTBOX, DONE):
        d.mkdir(parents=True, exist_ok=True)
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    with LOCK.open("w") as lock_fh:
        try:
            fcntl.flock(lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        # 处理到 inbox 空为止；中途有新文件进来也一并处理
        for _ in range(100):
            files = sorted(p for p in INBOX.iterdir() if p.is_file() and p.suffix == ".json" and not p.name.startswith("."))
            if not files:
                break
            progressed = False
            for p in files:
                before = p.exists()
                handle(p)
                progressed = progressed or (before and not p.exists())
            if not progressed:
                break


if __name__ == "__main__":
    main()

#!/usr/bin/python3
"""Muse 跟进文件的已读记录（给 dsh 的 muse-followups skill 用）。

  followups.py new          列出新的或有追加的文件（JSON），不改已读记录
  followups.py mark FILE…   把这些文件按当前大小/修改时间记为已读（同名 .md 和 .json 一起记）
  followups.py mark --all   全部记为已读

已读记录：~/.dsh/muse-followups-read.json（{文件名: {"size", "mtime"}}）。
只读 ~/MuseBridge/followups/ 的 .md（文字）和同名 .json（卡片），不写那个目录。
和 dsh 插件 dsh-plugin/lib/feed.js 共用已读记录，判断规则要保持一致。Python 3.9。
"""
import json
import os
import sys
import tempfile

DIR = os.path.expanduser("~/MuseBridge/followups")
STATE = os.path.expanduser("~/.dsh/muse-followups-read.json")


def base(n):
    for ext in (".md", ".json"):
        if n.endswith(ext):
            return n[: -len(ext)]
    return n


def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(d):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(STATE), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STATE)


def files():
    try:
        names = os.listdir(DIR)
    except OSError:
        return []
    out = []
    for n in names:
        if (n.endswith(".md") or n.endswith(".json")) and not n.startswith("."):
            st = os.stat(os.path.join(DIR, n))
            out.append((n, st.st_size, int(st.st_mtime)))
    return sorted(out)


def cmd_new():
    seen = load_state()
    res = []
    for n, size, mtime in files():
        old = seen.get(n)
        if old is None:
            res.append({"file": os.path.join(DIR, n), "status": "new", "readFromByte": 0})
        elif size != old.get("size") or mtime != old.get("mtime"):
            # 只追加时从上次读到的位置往后读即可；变小了说明被改写，整份重读
            start = old.get("size", 0) if size > old.get("size", 0) else 0
            res.append({"file": os.path.join(DIR, n), "status": "appended" if start else "changed", "readFromByte": start})
    print(json.dumps({"dir": DIR, "total": len(files()), "unread": res}, ensure_ascii=False, indent=1))


def cmd_mark(args):
    seen = load_state()
    cur = {n: (size, mtime) for n, size, mtime in files()}
    if args == ["--all"]:
        want = list(cur)
    else:
        bases = {base(os.path.basename(a)) for a in args}
        want = [n for n in cur if base(n) in bases]
    marked = []
    for n in want:
        if n in cur:
            seen[n] = {"size": cur[n][0], "mtime": cur[n][1]}
            marked.append(n)
    save_state(seen)
    print(json.dumps({"marked": marked}, ensure_ascii=False))


def main(argv):
    if argv[:1] == ["new"]:
        cmd_new()
    elif argv[:1] == ["mark"] and len(argv) > 1:
        cmd_mark(argv[1:])
    else:
        sys.stderr.write(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

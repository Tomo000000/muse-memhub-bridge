# muse-memhub-bridge

**Give a cloud AI assistant access to your local memory store, through files only.**

English · [中文](#中文)

Some assistants (here: Meta's Muse) can read and write files on your Mac but cannot run local programs or reach `localhost`. MemHub keeps your AI memory on your machine. This bridge connects the two with a folder and nothing else:

```
Muse ──writes──▶ ~/MuseBridge/inbox/<id>.json
                        │  launchd WatchPaths fires
                        ▼
                  bridge.py ──▶ memhub recall / memhub memories add
                        │
Muse ◀──reads─── ~/MuseBridge/outbox/<id>.json
```

## Safety model

- Two operations only: `recall` (read-only search) and `remember` (adds one short conclusion, prefixed with `[来自 Muse]` so you can tell where it came from). Anything else is rejected.
- No shell: `memhub` is called with an argument list; ids are restricted to `[A-Za-z0-9_-]`.
- Rate limit: 60 requests per hour.
- Every request is logged to `~/MuseBridge/bridge.log`.
- Results returned to the assistant leave your machine through its provider. Only install this if you accept that.

## Install (macOS)

```bash
git clone https://github.com/Tomo000000/muse-memhub-bridge.git ~/muse-memhub-bridge
mkdir -p ~/MuseBridge/inbox && cp ~/muse-memhub-bridge/PROTOCOL.md ~/MuseBridge/README.md
sed "s#/Users/YOU#$HOME#g" ~/muse-memhub-bridge/com.local.muse-memhub-bridge.plist \
  > ~/Library/LaunchAgents/com.local.muse-memhub-bridge.plist
launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.local.muse-memhub-bridge.plist
```

Requires `/usr/bin/python3` (3.9 is fine) and the `memhub` CLI at `~/.local/bin/memhub`. Then tell the assistant to read `~/MuseBridge/README.md` — [PROTOCOL.md](PROTOCOL.md) is written for it.

Uninstall: `launchctl bootout gui/$UID/com.local.muse-memhub-bridge` and delete the plist.

## Follow-up cards (optional)

[PROTOCOL.md](PROTOCOL.md) also defines a small JSON "card" format (status, deadline, progress, decisions with options) that the assistant writes to `~/MuseBridge/followups/`. `dsh-plugin/` renders those cards in a sidebar of DeepSeek Harness (dsh) and writes your button clicks back to `~/MuseBridge/replies/`; `followups.py` is the CLI equivalent. The same pattern works for any assistant that can only touch files.

## License

MIT

---

## 中文

有的 AI 助手（这里是 Meta 的 Muse）能读写 Mac 上的文件，但跑不了本机程序、连不了 localhost；而 MemHub 的记忆只在本机。这个桥只用一个文件夹把两边接起来：Muse 往 `~/MuseBridge/inbox/` 放请求，launchd 触发 `bridge.py` 调 `memhub`，结果写到 `outbox/`。

- 只允许 `recall`（查）和 `remember`（存一条结论，前面自动加「[来自 Muse]」），其他一律拒绝；
- 不经 shell，id 只允许字母数字和 `-_`；一小时最多 60 次；每次请求都记日志；
- 查到的记忆会经过助手的云端，介意的话别装。

安装见上方英文部分。`PROTOCOL.md` 是写给 Muse 看的协议说明（中文），复制到 `~/MuseBridge/README.md` 让它读即可。

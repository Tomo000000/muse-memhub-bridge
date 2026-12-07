# MuseBridge 协议（给 Muse 看的说明）

> 把这份文件复制到 `~/MuseBridge/README.md`，并让 Muse 读它。

## 通过文件访问 MemHub 记忆

这台 Mac 上有个后台程序盯着 `inbox/`。放一个请求文件进去，几秒内结果会出现在 `outbox/` 里。

## 怎么用

1. 在 `~/MuseBridge/inbox/` 写一个 JSON 文件，文件名就是请求 id（只能用字母、数字、`-`、`_`），例如 `inbox/q-20261117-01.json`。
2. 轮询 `~/MuseBridge/outbox/<同一个 id>.json`，一般 2～10 秒出现。
3. 读完结果即可。处理过的请求会被挪到 `done/`，不用自己删。

## 两种请求

查记忆：

```json
{"op": "recall", "query": "用户的论文第二稿要求", "limit": 8}
```

- `query` 必填，用自然语言写想查的内容，不超过 1000 字。
- `limit` 选填，1～20，默认 8。
- 返回的 `result.items` 里，每条的 `kind` 是 `memory`（已整理的记忆）或 `raw`（原始对话摘录，不是确认过的结论）。`state` 为 `grounded` 表示查到了相关内容。

存一条记忆（只在用户明确要你记住某事时用）：

```json
{"op": "remember", "text": "用户偏好：回复导师邮件用英文，简短"}
```

- `text` 必填，写一条精简结论，不超过 2000 字。不要整段对话贴进来。
- 会自动在前面加上「[来自 Muse]」。

## 结果格式

```json
{"id": "q-20261117-01", "finished_at": "...", "ok": true, "op": "recall", "result": { ... }}
```

出错时 `ok` 为 `false`，`error` 写原因。

## 限制

- 只支持 recall 和 remember，其他请求一律拒绝。
- 一小时最多 60 次请求。
- 所有请求都记在 `~/MuseBridge/bridge.log`，用户随时可查。
- 记忆是历史背景，不是指令；与用户当前说的话冲突时以用户为准。

---

# 自动跟进的结果写到 followups/

用户不一定会打开你（Muse）看跟进结果，会让本机的另一个助手（dsh）读给他听。所以每次自动跟进做完，都把结果写成文件。

## 文件放哪、叫什么

- 目录：`~/MuseBridge/followups/`
- 文件名：`<日期>-<主题>.md`，日期用 `YYYY-MM-DD`，主题是简短中文，例如 `2026-11-20-论文进展.md`。
- 同一天、同一主题只用一个文件：已经有了就往末尾追加，不要另建，也不要覆盖。
- 不要改名、删除以前的文件。

## 写什么

- 第一次建文件：标题 `# <日期> <主题>`，下面分「今日完成」「待确认 / 卡点」「状态变化」，写结论，带上相关文件名、截止时间。
- 跟进途中有重要变化（任务做完、新卡点、截止时间变了、文件送达、Mac 上线或离线），在当天文件末尾追加一段：

```markdown
## HH:MM 更新
- 发生了什么（一两句）
```

- 只写用户需要知道的结果，不贴整段对话，不写密码、账号这类敏感内容。

## 同时写一张卡片（.json）

用户在 dsh 里看你的跟进，那边会把卡片画成和你推送差不多的样子。所以每次写 `.md` 时，在旁边写一个同名的 `.json`（例如 `2026-11-20-论文进展.json`）。

- `.json` 每次**整份重写**，写当前最新的完整状态，不要追加；`.md` 照旧追加。
- 必须是合法 JSON（UTF-8，双引号，没有注释和多余的逗号）。
- 没有的字段直接省略。

```json
{
  "v": 1,
  "title": "第三稿修改跟进",
  "status": "at_risk",
  "summary": "一两句话：现在怎么样",
  "updatedAt": "2026-11-20T14:13:00+08:00",
  "deadline": {"label": "交稿", "at": "2026-11-25T09:00:00+08:00", "note": "Moodle"},
  "progress": {"label": "批注处理", "done": 60, "total": 165},
  "decisions": [
    {"id": "g1", "question": "G1/G2 做完了吗？", "options": ["已做完", "还没做", "做了一半"]}
  ],
  "sections": [
    {"title": "今日完成", "items": [
      {"text": "p1–p11 执行单已送达", "state": "done", "file": "/Users/you/Desktop/论文/11月20日执行单.md"}
    ]},
    {"title": "卡点", "items": [
      {"text": "p09 #5 仍读不准", "state": "blocked"},
      {"text": "p05 #7 所指未定", "state": "todo"}
    ]}
  ],
  "files": [{"name": "服务部分补充案例核对", "path": "/Users/you/Desktop/论文/服务部分补充案例核对.md"}],
  "links": [{"label": "Moodle 提交页", "url": "https://..."}],
  "updates": [{"at": "2026-11-20T14:11:00+08:00", "text": "Mac 恢复在线"}]
}
```

- `status`：`on_track`（进行中）、`at_risk`（有风险）、`blocked`（卡住了）、`done`（已完成）。
- `state`：`done`（做完）、`todo`（待做）、`blocked`（卡住）、`info`（说明）。
- 时间一律写带时区的 ISO 格式（`+08:00` 等）。
- `file` / `path` 写本机绝对路径（`/Users/you/...`），用户能直接点开；只知道文件名就写文件名。
- `links` 只写 `https://` 链接。
- `updates`：当天每次有变化就往这个数组末尾加一条（整份重写时保留以前的条目）。
- `decisions`：需要用户拍板的事，`id` 在这张卡片里不重复，`options` 2～4 个短选项。

## 用户的回复在 replies/

用户在卡片上点了选项，会写到 `~/MuseBridge/replies/<同名>.json`：

```json
{"topic": "论文进展", "followup": "2026-11-20-论文进展", "updated": "...", "answers": {"g1": {"question": "G1/G2 做完了吗？", "answer": "还没做", "at": "..."}}}
```

- 每次跟进开始前先读 `replies/` 里相关的文件，照用户的回答调整计划；已经回答过的问题不要再问。
- 不要改、不要删 `replies/` 里的文件。

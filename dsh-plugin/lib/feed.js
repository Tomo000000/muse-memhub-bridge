/**
 * Muse 跟进文件的数据层（宿主半用）。
 * - 读 ~/MuseBridge/followups/：`<日期>-<主题>.md`（文字，同日同主题追加 `## HH:MM 更新`）和同名 `.json`（卡片，Muse 每次整份重写，格式见 ~/MuseBridge/README.md）。
 *   同名的 .md 和 .json 算一条推送（base = 去掉扩展名）。本插件只读不写 followups/。
 * - 已读记录和 dsh skill 的 followups.py 共用 ~/.dsh/muse-followups-read.json：{文件名: {size, mtime(秒，取整)}}，
 *   格式必须和 Python 那边一致（mtime = int(st_mtime)），两边才认得同一份"已读"。
 * - 用户在卡片上点的选项写到 ~/MuseBridge/replies/<base>.json，Muse 下次跟进时读（用户 2026-11-20 选的方案 A）。
 */
import { readFile, writeFile, readdir, stat, rename, mkdir, open } from 'node:fs/promises';
import { join, dirname, resolve, extname } from 'node:path';
import { homedir } from 'node:os';

export const FEED_DIR = join(homedir(), 'MuseBridge', 'followups');
export const REPLY_DIR = join(homedir(), 'MuseBridge', 'replies');
export const STATE_FILE = join(homedir(), '.dsh', 'muse-followups-read.json');
const MAX_BYTES = 512 * 1024, MAX_CARD = 256 * 1024;

export const validName = (n) => typeof n === 'string' && /^[^/\\]+\.(md|json)$/.test(n) && !n.startsWith('.') && n.length <= 200;
export const validBase = (b) => typeof b === 'string' && b.length > 0 && b.length <= 190 && !/[/\\]/.test(b) && !b.startsWith('.');
export const baseOf = (n) => String(n || '').replace(/\.(md|json)$/, '');

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } };
async function writeJson(f, d) {
  await mkdir(dirname(f), { recursive: true });
  const t = `${f}.${process.pid}.tmp`;
  await writeFile(t, JSON.stringify(d, null, 1)); await rename(t, f);
}

export async function loadState(stateFile = STATE_FILE) {
  const d = await readJson(stateFile);
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}

async function scan(dir) {
  let names = [];
  try { names = await readdir(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!validName(n)) continue;
    try { const s = await stat(join(dir, n)); if (s.isFile()) out.push({ name: n, size: s.size, mtime: Math.floor(s.mtimeMs / 1000) }); } catch { }
  }
  return out;
}

/** 文件名 `2026-11-20-论文进展.md` → {date, topic}；不合格式时 topic 用整个 base。 */
export function parseName(n) {
  const base = baseOf(n), m = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(base);
  return m ? { date: m[1], topic: m[2] } : { date: '', topic: base };
}

/** 单个文件，和 followups.py 的 new 同一套判断：new / appended（从 readFrom 字节往后是新的）/ changed / read。 */
export function statusOf(f, seen) {
  const old = seen[f.name];
  if (!old) return { status: 'new', readFrom: 0 };
  if (f.size === old.size && f.mtime === old.mtime) return { status: 'read', readFrom: f.size };
  const prev = +old.size || 0;
  return f.size > prev ? { status: 'appended', readFrom: prev } : { status: 'changed', readFrom: 0 };
}

/** 一条推送（.md + .json）的合并状态：都没见过 = new；都读过 = read；文字有追加 = appended；只是卡片变了 = updated。 */
export function groupStatus(md, card) {
  const xs = [md, card].filter(Boolean);
  if (xs.every((x) => x.status === 'new')) return 'new';
  if (xs.every((x) => x.status === 'read')) return 'read';
  if (md && md.status !== 'read' && md.status !== 'new') return md.status;
  return 'updated';
}

function groups(files, seen) {
  const by = new Map();
  for (const f of files) {
    const b = baseOf(f.name), g = by.get(b) || { base: b };
    g[f.name.endsWith('.json') ? 'card' : 'md'] = { ...f, ...statusOf(f, seen) };
    by.set(b, g);
  }
  return [...by.values()].map((g) => ({
    base: g.base, ...parseName(g.base), hasCard: !!g.card, hasText: !!g.md,
    size: (g.md?.size || 0) + (g.card?.size || 0), mtime: Math.max(g.md?.mtime || 0, g.card?.mtime || 0),
    status: groupStatus(g.md, g.card), readFrom: g.md?.readFrom || 0,
  }));
}

/** 卡片里几样列表上就要的东西（状态、一句话），读失败就不给。 */
async function cardBrief(dir, base) {
  try {
    const s = await stat(join(dir, base + '.json'));
    if (s.size > MAX_CARD) return null;
    const c = await readJson(join(dir, base + '.json'));
    return c && typeof c === 'object' ? { status: typeof c.status === 'string' ? c.status : '', title: typeof c.title === 'string' ? c.title.slice(0, 120) : '', summary: typeof c.summary === 'string' ? c.summary.slice(0, 200) : '' } : null;
  } catch { return null; }
}

/** 侧边栏列表：新的在前（按修改时间）。 */
export async function listFeed(dir = FEED_DIR, stateFile = STATE_FILE) {
  const [files, seen] = await Promise.all([scan(dir), loadState(stateFile)]);
  const items = groups(files, seen).sort((a, b) => b.mtime - a.mtime || (a.base < b.base ? 1 : -1));
  for (const it of items) if (it.hasCard) it.brief = await cardBrief(dir, it.base);
  return { ok: true, dir, items, unread: items.filter((i) => i.status !== 'read').length };
}

/** 一条推送：文字全文（有追加时另给 newText，按字节切到字符边界）+ 卡片 JSON + 已经回过的选项。name 可以是 base 或文件名。 */
export async function readEntry(name, dir = FEED_DIR, stateFile = STATE_FILE, replyDir = REPLY_DIR) {
  const base = baseOf(name);
  if (!validBase(base)) return null;
  const seen = await loadState(stateFile), out = { ok: true, base, ...parseName(base), text: '', newText: '', truncated: false, card: null, cardError: '', replies: {} };
  let found = false, fh;
  try {
    fh = await open(join(dir, base + '.md'), 'r');
    const s = await fh.stat(), len = Math.min(s.size, MAX_BYTES), buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, 0);
    const st = statusOf({ name: base + '.md', size: s.size, mtime: Math.floor(s.mtimeMs / 1000) }, seen);
    let cut = st.status === 'appended' ? Math.min(st.readFrom, len) : 0;
    while (cut > 0 && cut < len && (buf[cut] & 0xc0) === 0x80) cut++;
    Object.assign(out, { text: buf.toString('utf8'), newText: cut ? buf.subarray(cut).toString('utf8') : '', truncated: s.size > MAX_BYTES, mdStatus: st.status });
    found = true;
  } catch { } finally { await fh?.close().catch(() => { }); }
  try {
    const s = await stat(join(dir, base + '.json'));
    found = true;
    if (s.size > MAX_CARD) out.cardError = '卡片文件太大';
    else { const c = await readJson(join(dir, base + '.json')); if (c && typeof c === 'object' && !Array.isArray(c)) out.card = c; else out.cardError = '卡片不是合法的 JSON'; }
  } catch { }
  if (!found) return null;
  const r = await readJson(join(replyDir, base + '.json'));
  if (r && r.answers && typeof r.answers === 'object') out.replies = r.answers;
  return out;
}

/** 记为已读：names 为 'all' 时全部；给 base 或任一文件名都会把同一条推送的 .md 和 .json 一起记。 */
export async function markRead(names, dir = FEED_DIR, stateFile = STATE_FILE) {
  const files = await scan(dir), seen = await loadState(stateFile);
  const want = names === 'all' ? null : new Set((Array.isArray(names) ? names : [names]).map(baseOf).filter(validBase));
  const marked = [];
  for (const f of files) if (!want || want.has(baseOf(f.name))) { seen[f.name] = { size: f.size, mtime: f.mtime }; marked.push(f.name); }
  if (marked.length) await writeJson(stateFile, seen);
  return { ok: true, marked };
}

/** 卡片上点了一个选项 → replies/<base>.json。只收卡片 decisions 里真有的 id 和选项。 */
export async function saveReply(name, id, answer, dir = FEED_DIR, replyDir = REPLY_DIR, now = new Date()) {
  const base = baseOf(name);
  if (!validBase(base)) return { ok: false, error: 'bad name' };
  const card = await readJson(join(dir, base + '.json'));
  const d = card && Array.isArray(card.decisions) ? card.decisions.find((x) => x && String(x.id) === String(id)) : null;
  if (!d) return { ok: false, error: 'no such decision' };
  if (!Array.isArray(d.options) || !d.options.map(String).includes(String(answer))) return { ok: false, error: 'not an option' };
  const f = join(replyDir, base + '.json'), r = (await readJson(f)) || {};
  const answers = r.answers && typeof r.answers === 'object' ? r.answers : {};
  answers[String(id)] = { question: String(d.question || ''), answer: String(answer), at: now.toISOString() };
  await writeJson(f, { topic: parseName(base).topic, followup: base, updated: now.toISOString(), answers });
  return { ok: true, answers };
}

/** 卡片里的文件：家目录下真有的文件。文档类直接打开，其他只在访达里选中（免得点到程序或脚本就运行了）。 */
export const DOC_EXT = new Set(['.md', '.txt', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.rtf', '.pages', '.numbers', '.key', '.csv', '.png', '.jpg', '.jpeg']);
export async function resolveOpen(p, home = homedir()) {
  if (typeof p !== 'string' || !p) return null;
  const abs = resolve(p.startsWith('~/') ? join(home, p.slice(2)) : p);
  if (!abs.startsWith(home + '/')) return null;
  try { const s = await stat(abs); if (!s.isFile() && !s.isDirectory()) return null; const ext = extname(abs).toLowerCase();
    // 文件夹直接打开；但 .app 之类带扩展名的"文件夹"是程序包，只选中
    return { path: abs, reveal: s.isDirectory() ? ext !== '' : !DOC_EXT.has(ext) }; } catch { return null; }
}

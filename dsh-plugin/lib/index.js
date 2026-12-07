/**
 * dsh-muse-feed 宿主半：给右侧边栏「Muse 跟进」提供本地接口（只放本机同源，同 dsh-agent-bridge 的做法）。
 * GET  /muse-feed/list                    → 推送列表（同名 .md + .json 算一条）+ 未读数
 * GET  /muse-feed/entry?name=             → 一条推送：文字全文（有追加时另给 newText）+ 卡片 + 已回的选项
 * POST /muse-feed/read?name=              → 记为已读；name=* 全部
 * POST /muse-feed/reply?name=&id=&answer= → 卡片上点的选项写到 ~/MuseBridge/replies/，Muse 下次跟进时读
 * POST /muse-feed/open?path=              → 打开卡片里的文件（家目录下；非文档只在访达里选中）
 * 已读记录和 dsh skill（followups.py）共用 ~/.dsh/muse-followups-read.json。
 */
import { execFile } from 'node:child_process';
import { listFeed, readEntry, markRead, saveReply, resolveOpen, FEED_DIR, STATE_FILE, REPLY_DIR } from './feed.js';

export const name = 'dsh-muse-feed';

export function isLocalRequest(req) {
  const h = req?.headers ?? {}, host = String(h.host ?? '').toLowerCase();
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false;
  if (String(h['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') return false;
  if (typeof h.origin === 'string' && h.origin) { try { if (new URL(h.origin).host.toLowerCase() !== host) return false; } catch { return false; } }
  const ip = String(req?.socket?.remoteAddress ?? '');
  return !ip || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

const openFile = (t) => new Promise((ok) => execFile('/usr/bin/open', t.reveal ? ['-R', t.path] : [t.path], (e) => ok(!e)));

export async function handle(req, res, opts = {}) {
  const { dir = FEED_DIR, stateFile = STATE_FILE, replyDir = REPLY_DIR, opener = openFile } = opts;
  const send = (code, v) => { const b = JSON.stringify(v); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(b) }); res.end(b); };
  if (!isLocalRequest(req)) return send(403, { ok: false, error: 'forbidden' });
  const url = new URL(req.url ?? '/', 'http://127.0.0.1'), path = url.pathname, q = (k) => url.searchParams.get(k) || '';
  if (path === '/muse-feed/list') return send(200, await listFeed(dir, stateFile));
  if (path === '/muse-feed/entry') { const e = await readEntry(q('name'), dir, stateFile, replyDir); return send(e ? 200 : 404, e || { ok: false, error: 'not found' }); }
  if (req.method !== 'POST' && ['/muse-feed/read', '/muse-feed/reply', '/muse-feed/open'].includes(path)) return send(405, { ok: false, error: 'POST only' });
  if (path === '/muse-feed/read') return send(200, await markRead(q('name') === '*' ? 'all' : q('name'), dir, stateFile));
  if (path === '/muse-feed/reply') { const r = await saveReply(q('name'), q('id'), q('answer'), dir, replyDir); return send(r.ok ? 200 : 400, r); }
  if (path === '/muse-feed/open') { const t = await resolveOpen(q('path')); return t ? send(200, { ok: await opener(t), reveal: t.reveal }) : send(404, { ok: false, error: '找不到这个文件' }); }
  return send(404, { ok: false, error: 'unknown path' });
}

export function apply(ctx) {
  // webServer 可能比本插件晚起来，用 ctx.inject 等它（dsh-attention-health 踩过）
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['webServer'], (scope) => {
    try { scope.effect(() => scope.webServer.register({ kind: 'prefix', path: '/muse-feed', handler: (req, res) => { handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch { } }); } })); }
    catch (e) { console.error('[muse-feed] 接口注册失败：', e?.message ?? e); }
  });
}

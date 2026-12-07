import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, appendFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFeed, readEntry, markRead, saveReply, resolveOpen, parseName, validName } from '../lib/feed.js';
import { handle } from '../lib/index.js';

const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), 'mf-')), dir = join(root, 'fu'), st = join(root, 'state.json');
  await (await import('node:fs/promises')).mkdir(dir);
  return { dir, st };
};

test('文件名解析与校验', () => {
  assert.deepEqual(parseName('2026-11-20-论文进展.md'), { date: '2026-11-20', topic: '论文进展' });
  assert.deepEqual(parseName('杂项.md'), { date: '', topic: '杂项' });
  for (const bad of ['../x.md', 'a/b.md', '.hidden.md', 'x.txt', 'x.json.bak', '', null]) assert.equal(validName(bad), false);
});

test('新建 → 已读 → 追加（新追加部分按字节切，中文不乱码）→ 全部已读', async () => {
  const { dir, st } = await setup(), f = join(dir, '2026-11-20-论文进展.md');
  await writeFile(f, '# 2026-11-20 论文进展\n\n- 第一条\n');
  await writeFile(join(dir, '2026-11-19-服务部分.md'), '# 旧的\n');
  let l = await listFeed(dir, st);
  assert.equal(l.unread, 2); assert.equal(l.items[0].status, 'new');
  assert.deepEqual((await markRead('2026-11-20-论文进展.md', dir, st)).marked, ['2026-11-20-论文进展.md']);
  l = await listFeed(dir, st);
  assert.equal(l.unread, 1); assert.equal(l.items.find((i) => i.topic === '论文进展').status, 'read');
  await new Promise((r) => setTimeout(r, 1100));   // mtime 按秒记
  await appendFile(f, '\n## 15:00 更新\n- 中途新卡点\n');
  const e = await readEntry('2026-11-20-论文进展.md', dir, st);
  assert.equal(e.mdStatus, 'appended');
  assert.equal(e.newText, '\n## 15:00 更新\n- 中途新卡点\n');
  assert.ok(e.text.startsWith('# 2026-11-20'));
  assert.equal(await readEntry('../state.json', dir, st), null);
  await markRead('all', dir, st);
  assert.equal((await listFeed(dir, st)).unread, 0);
});

test('和 followups.py 共用同一份已读记录', async () => {
  const { dir, st } = await setup();
  await writeFile(join(dir, '2026-11-20-a.md'), '# a\n内容\n');
  await markRead('all', dir, st);
  const py = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'followups.py');
  const code = `import importlib.util,sys\nspec=importlib.util.spec_from_file_location('f',${JSON.stringify(py)});f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)\nf.DIR=${JSON.stringify(dir)};f.STATE=${JSON.stringify(st)};f.cmd_new()`;
  const out = JSON.parse(execFileSync('/usr/bin/python3', ['-c', code], { encoding: 'utf8' }));
  assert.deepEqual(out.unread, []);   // 插件记的已读，Python 认
  await writeFile(st, '{}');
  execFileSync('/usr/bin/python3', ['-c', code.replace('f.cmd_new()', 'f.cmd_mark(["--all"])')]);
  assert.equal((await listFeed(dir, st)).unread, 0);   // Python 记的已读，插件认
  assert.ok(JSON.parse(await readFile(st, 'utf8'))['2026-11-20-a.md']);
});

function fakeRes() { const r = { code: 0, body: '' }; r.writeHead = (c) => { r.code = c; }; r.end = (b) => { r.body = b || ''; }; return r; }
const req = (url, method = 'GET', headers = { host: '127.0.0.1:5000' }) => ({ url, method, headers, socket: { remoteAddress: '127.0.0.1' } });

test('本地接口：列表、全文、记已读只收 POST、拦跨站', async () => {
  const { dir, st } = await setup();
  await writeFile(join(dir, '2026-11-20-a.md'), '# a\n');
  let r = fakeRes(); await handle(req('/muse-feed/list'), r, { dir, stateFile: st });
  assert.equal(r.code, 200); assert.equal(JSON.parse(r.body).unread, 1);
  r = fakeRes(); await handle(req('/muse-feed/entry?name=2026-11-20-a.md'), r, { dir, stateFile: st });
  assert.equal(JSON.parse(r.body).text, '# a\n');
  r = fakeRes(); await handle(req('/muse-feed/read?name=*'), r, { dir, stateFile: st }); assert.equal(r.code, 405);
  r = fakeRes(); await handle(req('/muse-feed/read?name=*', 'POST'), r, { dir, stateFile: st }); assert.deepEqual(JSON.parse(r.body).marked, ['2026-11-20-a.md']);
  r = fakeRes(); await handle(req('/muse-feed/list', 'GET', { host: 'evil.com' }), r, { dir, stateFile: st }); assert.equal(r.code, 403);
  r = fakeRes(); await handle(req('/muse-feed/list', 'GET', { host: '127.0.0.1:5000', origin: 'http://evil.com' }), r, { dir, stateFile: st }); assert.equal(r.code, 403);
});

const CARD = { v: 1, title: '论文第三稿', status: 'at_risk', summary: '一句话', decisions: [{ id: 'g1', question: 'G1 做完了吗？', options: ['已做完', '还没做'] }] };

test('卡片：.md 和 .json 合成一条；卡片变了算"有更新"；记已读两份一起记', async () => {
  const { dir, st } = await setup(), b = '2026-11-20-论文进展';
  await writeFile(join(dir, b + '.md'), '# 文字\n');
  await writeFile(join(dir, b + '.json'), JSON.stringify(CARD));
  let l = await listFeed(dir, st);
  assert.equal(l.items.length, 1); assert.equal(l.unread, 1);
  assert.deepEqual([l.items[0].hasCard, l.items[0].hasText, l.items[0].status], [true, true, 'new']);
  assert.equal(l.items[0].brief.status, 'at_risk'); assert.equal(l.items[0].brief.summary, '一句话');
  assert.deepEqual((await markRead(b + '.md', dir, st)).marked.sort(), [b + '.json', b + '.md']);
  assert.equal((await listFeed(dir, st)).unread, 0);
  await new Promise((r) => setTimeout(r, 1100));
  await writeFile(join(dir, b + '.json'), JSON.stringify({ ...CARD, status: 'blocked', updates: [{ at: '2026-11-20T15:00:00+08:00', text: '新卡点' }] }));
  l = await listFeed(dir, st);
  assert.equal(l.items[0].status, 'updated'); assert.equal(l.items[0].brief.status, 'blocked');
  const e = await readEntry(b, dir, st, join(dir, '..', 'replies'));
  assert.equal(e.card.status, 'blocked'); assert.equal(e.text, '# 文字\n'); assert.equal(e.newText, '');
  await writeFile(join(dir, '2026-11-21-坏卡片.json'), '{不是 json');
  const bad = await readEntry('2026-11-21-坏卡片', dir, st);
  assert.equal(bad.card, null); assert.match(bad.cardError, /JSON/);
});

test('只有卡片没有文字也行', async () => {
  const { dir, st } = await setup();
  await writeFile(join(dir, '2026-11-20-x.json'), JSON.stringify(CARD));
  const e = await readEntry('2026-11-20-x.json', dir, st);
  assert.equal(e.card.title, '论文第三稿'); assert.equal(e.text, '');
});

test('回复：只收卡片里真有的选项，写进 replies/<base>.json，读回来带着', async () => {
  const { dir, st } = await setup(), rd = join(dir, '..', 'replies'), b = '2026-11-20-论文进展';
  await writeFile(join(dir, b + '.json'), JSON.stringify(CARD));
  assert.equal((await saveReply(b, 'g1', '随便写', dir, rd)).ok, false);
  assert.equal((await saveReply(b, 'nope', '已做完', dir, rd)).ok, false);
  assert.equal((await saveReply('../x', 'g1', '已做完', dir, rd)).ok, false);
  const r = await saveReply(b, 'g1', '已做完', dir, rd, new Date('2026-11-20T07:00:00Z'));
  assert.equal(r.ok, true);
  const f = JSON.parse(await readFile(join(rd, b + '.json'), 'utf8'));
  assert.deepEqual(f.answers.g1, { question: 'G1 做完了吗？', answer: '已做完', at: '2026-11-20T07:00:00.000Z' });
  assert.equal(f.topic, '论文进展');
  assert.equal((await readEntry(b, dir, st, rd)).replies.g1.answer, '已做完');
});

test('打开文件：只认家目录下真有的；程序包和脚本只在访达里选中', async () => {
  const { dir } = await setup(), home = join(dir, '..');
  await writeFile(join(dir, 'a.docx'), 'x'); await writeFile(join(dir, 'run.sh'), 'x');
  await (await import('node:fs/promises')).mkdir(join(dir, 'X.app'));
  assert.deepEqual(await resolveOpen(join(dir, 'a.docx'), home), { path: join(dir, 'a.docx'), reveal: false });
  assert.equal((await resolveOpen(join(dir, 'run.sh'), home)).reveal, true);
  assert.equal((await resolveOpen(join(dir, 'X.app'), home)).reveal, true);
  assert.equal((await resolveOpen(dir, home)).reveal, false);
  assert.equal(await resolveOpen('/etc/hosts', home), null);
  assert.equal(await resolveOpen(join(dir, 'nope.md'), home), null);
  assert.equal(await resolveOpen(join(home, '..', 'x'), home), null);
});

test('接口：reply/open 只收 POST，open 走注入的 opener', async () => {
  const { dir, st } = await setup(), b = '2026-11-20-a';
  await writeFile(join(dir, b + '.json'), JSON.stringify(CARD));
  const rd = join(dir, '..', 'replies'), opened = [];
  let r = fakeRes(); await handle(req(`/muse-feed/reply?name=${b}&id=g1&answer=${encodeURIComponent('还没做')}`), r, { dir, stateFile: st, replyDir: rd }); assert.equal(r.code, 405);
  r = fakeRes(); await handle(req(`/muse-feed/reply?name=${b}&id=g1&answer=${encodeURIComponent('还没做')}`, 'POST'), r, { dir, stateFile: st, replyDir: rd });
  assert.equal(r.code, 200); assert.equal(JSON.parse(r.body).answers.g1.answer, '还没做');
  r = fakeRes(); await handle(req('/muse-feed/open?path=' + encodeURIComponent('/etc/hosts'), 'POST'), r, { dir, stateFile: st, opener: async (t) => { opened.push(t); return true; } });
  assert.equal(r.code, 404); assert.equal(opened.length, 0);
});

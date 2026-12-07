import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js'), 'utf8');

/** 假 React：useState 按顺序返回预先排好的值（v, err, open, entry, full, tick）。 */
function loadClient(states = []) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() });
  const React = { createElement: h, useState: (v) => [states.length ? states.shift() : v, () => { }], useEffect: () => { } };
  let factory;
  const ctx = { window: { __ModuleLoader__: { load: (m) => { factory = m.factory; } }, location: { search: '' } }, console, setInterval: () => 0, clearInterval: () => { }, setTimeout: () => 0, clearTimeout: () => { }, fetch: () => new Promise(() => { }) };
  vm.runInNewContext(SRC, ctx);
  const mod = factory(() => React);
  const render = (n) => (n == null || n === false ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : typeof n.type === 'function' ? render(n.type({ ...n.props, children: n.children })) : n.type === 'style' ? '' : n.children.map(render).join(''));
  return { mod, render, h };
}

test('Markdown：标题、列表、行内粗体', () => {
  const { mod, render } = loadClient();
  const out = render(mod.md('# 标题\n\n- **重要**：交稿\n- 第二条\n\n普通段落 `code`'));
  assert.match(out, /标题/); assert.match(out, /重要：交稿/); assert.match(out, /普通段落 code/);
});

test('freshKeys：同一份推送只提醒一次，追加后再提醒', () => {
  const { mod } = loadClient();
  const seen = new Set(), it = { name: 'a.md', size: 10, mtime: 1, status: 'new' };
  assert.equal(mod.freshKeys({ items: [it] }, seen).length, 1);
  assert.equal(mod.freshKeys({ items: [it] }, seen).length, 0);
  assert.equal(mod.freshKeys({ items: [{ ...it, size: 20, mtime: 2, status: 'appended' }] }, seen).length, 1);
  assert.equal(mod.freshKeys({ items: [{ ...it, status: 'read' }] }, new Set()).length, 0);
});

test('标签页：列表、未读数、展开后先显示新追加的部分', () => {
  const v = { ok: true, unread: 1, items: [
    { base: '2026-11-20-论文进展', name: '2026-11-20-论文进展.md', date: '2026-11-20', topic: '论文进展', size: 50, mtime: 1763619180, status: 'appended' },
    { base: '2026-11-19-服务部分', name: '2026-11-19-服务部分.md', date: '2026-11-19', topic: '服务部分', size: 20, mtime: 1763519180, status: 'read' }] };
  let { mod, render, h } = loadClient([v, false, null, null, false, 0]);
  let out = render(h(mod.FeedTab, {}));
  assert.match(out, /1 条未读/); assert.match(out, /论文进展有追加/); assert.match(out, /全部标为已读/);
  const e = { ok: true, base: v.items[0].base, date: '2026-11-20', topic: '论文进展', text: '# 全文开头\n', newText: '## 15:00 更新\n- 新卡点\n' };
  ({ mod, render, h } = loadClient([v, false, v.items[0].base, e, false, 0]));
  out = render(h(mod.FeedTab, {}));
  assert.match(out, /新追加的/); assert.match(out, /新卡点/); assert.doesNotMatch(out, /全文开头/); assert.match(out, /看全文/); assert.match(out, /让 dsh 讲讲/);
  ({ mod, render, h } = loadClient([{ ok: true, unread: 0, items: [] }, false, null, null, false, 0]));
  assert.match(render(h(mod.FeedTab, {})), /Muse 还没写过跟进/);
  ({ mod, render, h } = loadClient([null, true]));
  assert.match(render(h(mod.FeedTab, {})), /连不上 muse-feed/);
});

test('卡片：状态、截止、进度、清单、等你拍板（已回复的高亮）、文件、链接、更新记录', () => {
  const card = {
    title: '论文第三稿修改跟进', status: 'at_risk', summary: '60 条执行单已送达',
    deadline: { label: '交稿', at: '2026-11-25T09:00:00+08:00', note: 'Moodle' },
    progress: { label: '批注处理', done: 60, total: 165 },
    sections: [{ title: '今日完成', items: [{ text: '执行单送达', state: 'done', file: '/Users/YOU/Desktop/执行单.md' }, '纯文字条目'] },
      { title: '卡点', items: [{ text: 'p09 #5 读不准', state: 'blocked' }] }],
    decisions: [{ id: 'g1', question: 'G1/G2 做完了吗？', options: ['已做完', '还没做'] }],
    files: [{ name: '服务部分核对', path: '~/Desktop/核对.md' }, '执行单.md'],
    links: [{ label: 'Moodle', url: 'https://moodle.example' }, { label: '坏链接', url: 'javascript:alert(1)' }],
    updates: [{ at: '2026-11-20T14:11:00+08:00', text: 'Mac 恢复在线' }, { at: '2026-11-20T15:00:00+08:00', text: '新卡点' }],
  };
  const { mod, render, h } = loadClient();
  const tree = h(mod.Card, { c: card, replies: { g1: { answer: '还没做' } }, onReply: () => { }, now: Date.parse('2026-11-20T14:00:00+08:00') });
  const out = render(tree);
  for (const s of ['有风险', '论文第三稿修改跟进', '交稿', '11月25日 周三 9:00', '还有 4 天 19 小时', '60 / 165', '等你拍板', 'G1/G2 做完了吗？', '已回复 Muse：还没做', '执行单送达', '纯文字条目', 'p09 #5 读不准', '服务部分核对', 'Moodle', 'Mac 恢复在线'])
    assert.ok(out.includes(s), '缺：' + s);
  assert.ok(!out.includes('坏链接'));
  assert.ok(out.indexOf('新卡点') < out.indexOf('Mac 恢复在线'), '更新记录新的在前');
  // 坏数据不崩
  assert.doesNotThrow(() => render(h(mod.Card, { c: { title: 1, sections: 'x', decisions: [null, { id: 'a' }], progress: { total: 'x' }, deadline: { at: 'bad' } }, replies: {}, onReply: () => { }, now: 0 })));
});

test('标签页：有卡片的条目显示卡片，原文收起', () => {
  const v = { ok: true, unread: 0, items: [{ base: 'b', date: '2026-11-20', topic: '论文进展', size: 1, mtime: 1763619180, status: 'read', hasCard: true, brief: { status: 'done', summary: '都完了' } }] };
  const e = { ok: true, base: 'b', topic: '论文进展', text: '# 原文标题\n', newText: '', card: { title: '卡片标题', status: 'done' }, replies: {} };
  const { mod, render, h } = loadClient([v, false, 'b', e, false, 0]);
  const out = render(h(mod.FeedTab, {}));
  assert.match(out, /卡片标题/); assert.match(out, /已完成/); assert.match(out, /看 Muse 原文/); assert.doesNotMatch(out, /原文标题/);
});

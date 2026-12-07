/**
 * dsh-muse-feed 浏览器半（手写，不经构建；加载契约同 dsh-agent-bridge/lib/client.js）。
 *
 * 右侧边栏标签页「Muse 跟进」（用户 2026-11-20 要求：不用再打开 Muse，dsh 里有个窗口专门同步 Muse 的推送）。
 * - 列出 ~/MuseBridge/followups 的跟进（同名 .md + .json 算一条），新的在前，未读/有追加的标出来；点开即记为已读。
 * - 有 .json 卡片就画成卡片（状态、截止倒计时、进度条、分组清单、等你拍板的选项、文件、链接、更新记录；用户 2026-11-20 选方案 A：Muse 的推送有 UI，要在 dsh 里看到）；
 *   点选项写回 ~/MuseBridge/replies/ 给 Muse；点文件在本机打开。没有卡片就显示文字（有追加时先显示新追加的部分）。
 * - 后台每 20 秒查一次，有新推送（新文件或追加）就自动打开这个标签页；每份推送只自动打开一次。
 * - 「让 dsh 讲讲」把一句话填进输入框，dsh 用 muse-followups skill 摘要。
 * 注册方式同 dsh 自带定时任务页：类型进 sidebarRightTabs，内容挂 sidebar.right.pane.tab；导航页入口靠 guide.commandId + shortcuts。
 */
window.__ModuleLoader__.load({
  id: 'dsh-muse-feed',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect } = React;

    const A = '[data-mf]';
    const CSS = `
${A}{--mf-text:var(--dsw-alias-label-primary,#1d2230);--mf-sub:var(--dsw-alias-label-secondary,#5f6673);--mf-cap:var(--dsw-alias-label-caption,#6b7280);
--mf-line:var(--dsw-alias-border-l2,rgba(0,0,0,.1));--mf-bg:var(--dsw-alias-bg-layer-1,#fff);--mf-hover:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));
--mf-accent:#0866ff;--mf-new:rgba(8,102,255,.08);color:var(--mf-text);font-size:13.5px;line-height:1.6;padding:12px 14px 24px;display:flex;flex-direction:column;gap:10px;height:100%;overflow-y:auto;overflow-x:hidden;box-sizing:border-box}
${A} .mf-list,${A} .mf-top{flex:none}
${A} .mf-top{display:flex;align-items:center;gap:8px}
${A} .mf-title{font-weight:600}
${A} .mf-cap{font-size:12px;color:var(--mf-cap)}
${A} .mf-sp{flex:1}
${A} .mf-link{background:none;border:0;padding:0;color:var(--mf-accent);font-size:12.5px;cursor:pointer}
${A} .mf-link:hover{text-decoration:underline}
${A} .mf-empty{color:var(--mf-cap);font-size:13px;padding:8px 0}
${A} .mf-list{display:flex;flex-direction:column;border:1px solid var(--mf-line);border-radius:10px;overflow:hidden;background:var(--mf-bg)}
${A} .mf-item+.mf-item{border-top:1px solid var(--mf-line)}
${A} .mf-row{display:flex;align-items:flex-start;gap:8px;width:100%;padding:9px 12px;background:none;border:0;text-align:left;color:inherit;font:inherit;cursor:pointer}
${A} .mf-row:hover{background:var(--mf-hover)}
${A} .mf-dot{width:7px;height:7px;border-radius:50%;flex:none;background:transparent;margin-top:8px}
${A} .mf-dot[data-on]{background:var(--mf-accent)}
${A} .mf-topic{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${A} .mf-item[data-read] .mf-topic{font-weight:400;color:var(--mf-sub)}
${A} .mf-pill{font-size:11px;font-weight:600;padding:1px 7px;border-radius:99px;background:var(--mf-new);color:var(--mf-accent);white-space:nowrap}
${A} .mf-body{padding:4px 14px 12px;display:flex;flex-direction:column;gap:6px}
${A} .mf-newbox{background:var(--mf-new);border-left:3px solid var(--mf-accent);border-radius:6px;padding:6px 10px}
${A} .mf-acts{display:flex;gap:14px;padding-top:4px}
${A} .mf-md h1,${A} .mf-md h2,${A} .mf-md h3{font-size:13.5px;font-weight:600;margin:8px 0 2px}
${A} .mf-md h1{font-size:14.5px}
${A} .mf-md p{margin:3px 0}
${A} .mf-md ul{margin:2px 0;padding-left:18px}
${A} .mf-md li{margin:2px 0}
${A} .mf-md code{font-size:12px;background:var(--mf-hover);padding:0 4px;border-radius:4px}
${A} .mf-md pre{font-size:12px;background:var(--mf-hover);padding:6px 8px;border-radius:6px;white-space:pre-wrap;margin:4px 0}
${A} .mf-rmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
${A} .mf-rtop{display:flex;align-items:center;gap:6px;min-width:0}
${A} .mf-rsum{font-size:12px;color:var(--mf-sub);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${A} .mf-when{flex:none;align-self:flex-start}
${A} .mf-st{font-size:11px;font-weight:600;padding:1px 7px;border-radius:99px;white-space:nowrap;color:#fff;background:#0866ff}
${A} .mf-st[data-c=amber]{background:#c77700}
${A} .mf-st[data-c=red]{background:#d93025}
${A} .mf-st[data-c=green]{background:#1f8a4f}
${A} .mf-card{display:flex;flex-direction:column;gap:10px;border:1px solid var(--mf-line);border-radius:12px;padding:12px;background:var(--mf-bg)}
${A} .mf-chead{display:flex;align-items:center;gap:8px}
${A} .mf-ctitle{font-weight:600;font-size:14px}
${A} .mf-sum{color:var(--mf-sub)}
${A} .mf-dl{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--mf-hover);border-radius:8px;padding:6px 10px}
${A} .mf-dll{font-weight:600}
${A} .mf-cd{font-weight:600;color:var(--mf-accent)}
${A} .mf-pg{display:flex;flex-direction:column;gap:4px}
${A} .mf-pgl{display:flex;align-items:center;gap:6px;font-size:12.5px}
${A} .mf-bar{height:6px;border-radius:99px;background:var(--mf-hover);overflow:hidden}
${A} .mf-fill{height:100%;border-radius:99px;background:var(--mf-accent)}
${A} .mf-sec{display:flex;flex-direction:column;gap:4px}
${A} .mf-sec[data-ask]{background:var(--mf-new);border-radius:8px;padding:8px 10px}
${A} .mf-sect{font-size:12px;font-weight:600;color:var(--mf-cap)}
${A} .mf-it{display:flex;gap:8px;align-items:flex-start}
${A} .mf-mk{width:16px;height:16px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;margin-top:3px;border:1.5px solid var(--mf-line);color:var(--mf-cap)}
${A} .mf-it[data-s=done] .mf-mk{background:#1f8a4f;border-color:#1f8a4f;color:#fff}
${A} .mf-it[data-s=blocked] .mf-mk{background:#d93025;border-color:#d93025;color:#fff}
${A} .mf-it[data-s=done] .mf-itb>span:first-child{color:var(--mf-sub)}
${A} .mf-itb{display:flex;flex-direction:column;gap:3px;align-items:flex-start;min-width:0}
${A} .mf-chips{display:flex;flex-wrap:wrap;gap:6px}
${A} .mf-chip{font:inherit;font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid var(--mf-line);background:var(--mf-bg);color:var(--mf-text);cursor:pointer;text-decoration:none;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${A} .mf-chip[data-plain]{cursor:default}
${A} button.mf-chip:hover,${A} a.mf-chip:hover{border-color:var(--mf-accent)}
${A} .mf-dec{display:flex;flex-direction:column;gap:5px}
${A} .mf-dec+.mf-dec{border-top:1px solid rgba(8,102,255,.18);padding-top:8px;margin-top:4px}
${A} .mf-opts{display:flex;flex-wrap:wrap;gap:6px}
${A} .mf-opt{font:inherit;font-size:12.5px;padding:3px 12px;border-radius:99px;border:1px solid var(--mf-accent);background:var(--mf-bg);color:var(--mf-accent);cursor:pointer}
${A} .mf-opt[data-on]{background:var(--mf-accent);color:#fff}
${A} .mf-up{display:flex;gap:8px;font-size:12.5px}
${A} .mf-raw{border-top:1px dashed var(--mf-line);padding-top:6px}
`;

    function readToken() {
      try { const m = /[?&]token=([^&]+)/.exec(String(window.location.search || '')); return m ? decodeURIComponent(m[1]) : ''; } catch { return ''; }
    }
    const withTk = (path) => { const tk = readToken(); return path + (tk ? (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(tk) : ''); };
    const api = async (path, method) => (await fetch(withTk(path), { cache: 'no-store', method: method || 'GET' })).json();

    const when = (sec, now) => {
      const d = new Date(sec * 1000), n = new Date(now || Date.now());
      const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
      return d.toDateString() === n.toDateString() ? `今天 ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
    };
    const PILL = { new: '新', appended: '有追加', changed: '改过', updated: '有更新' };

    // ---------- 极简 Markdown：标题、列表、代码块、段落，行内 **粗体** 和 `代码`。不用 innerHTML。 ----------
    function inline(s) {
      const out = [], re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
      let last = 0, m, k = 0;
      while ((m = re.exec(s))) {
        if (m.index > last) out.push(s.slice(last, m.index));
        const t = m[0];
        out.push(t[0] === '`' ? h('code', { key: k++ }, t.slice(1, -1)) : h('strong', { key: k++ }, t.slice(2, -2)));
        last = m.index + t.length;
      }
      if (last < s.length) out.push(s.slice(last));
      return out;
    }
    function md(text) {
      const lines = String(text || '').replace(/\r\n/g, '\n').split('\n'), out = [];
      let list = null, code = null, k = 0;
      const flush = () => { if (list) { out.push(h('ul', { key: k++ }, ...list)); list = null; } };
      for (const l of lines) {
        if (code) { if (/^```/.test(l)) { out.push(h('pre', { key: k++ }, code.join('\n'))); code = null; } else code.push(l); continue; }
        if (/^```/.test(l)) { flush(); code = []; continue; }
        const hd = /^(#{1,6})\s+(.*)$/.exec(l);
        if (hd) { flush(); out.push(h(hd[1].length === 1 ? 'h1' : hd[1].length === 2 ? 'h2' : 'h3', { key: k++ }, ...inline(hd[2]))); continue; }
        const li = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(l);
        if (li) { (list = list || []).push(h('li', { key: list.length }, ...inline(li[1]))); continue; }
        if (!l.trim()) { flush(); continue; }
        flush(); out.push(h('p', { key: k++ }, ...inline(l)));
      }
      if (code) out.push(h('pre', { key: k++ }, code.join('\n')));
      flush();
      return h('div', { className: 'mf-md' }, ...out);
    }

    // ---------- 卡片（Muse 写的同名 .json，格式见 ~/MuseBridge/README.md）----------
    const STATUS = { on_track: ['进行中', 'blue'], at_risk: ['有风险', 'amber'], blocked: ['卡住了', 'red'], done: ['已完成', 'green'] };
    const MARK = { done: '✓', todo: '○', blocked: '!', info: '·' };
    const str = (x, n) => (typeof x === 'string' ? x.slice(0, n || 2000) : typeof x === 'number' ? String(x) : '');
    const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n || 50) : []);
    const isPath = (p) => typeof p === 'string' && (p.startsWith('/') || p.startsWith('~/'));
    const fileLabel = (p) => String(p).split('/').filter(Boolean).pop() || String(p);
    function openPath(p) { api('/muse-feed/open?path=' + encodeURIComponent(p), 'POST').catch(() => { }); }
    function StatusPill({ s }) { const x = STATUS[s]; return x ? h('span', { className: 'mf-st', 'data-c': x[1] }, x[0]) : null; }
    function FileChip({ f }) {
      const path = typeof f === 'string' ? f : f && str(f.path, 500), label = (f && typeof f === 'object' && str(f.name, 120)) || (path ? fileLabel(path) : '');
      if (!label) return null;
      return isPath(path) ? h('button', { type: 'button', className: 'mf-chip', title: path, onClick: () => openPath(path) }, '📄 ' + label) : h('span', { className: 'mf-chip', 'data-plain': '' }, '📄 ' + label);
    }
    function countdown(at, now) {
      const t = Date.parse(at); if (!isFinite(t)) return '';
      const d = t - now; if (d <= 0) return '已过';
      const days = Math.floor(d / 864e5), hrs = Math.floor((d % 864e5) / 36e5);
      return days ? `还有 ${days} 天 ${hrs} 小时` : `还有 ${hrs} 小时 ${Math.floor((d % 36e5) / 6e4)} 分`;
    }
    const fmtAt = (at) => { const t = Date.parse(at); if (!isFinite(t)) return str(at, 40); const d = new Date(t); return `${d.getMonth() + 1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const hhmmAt = (at) => { const t = Date.parse(at); if (!isFinite(t)) return str(at, 20); const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

    function Card({ c, replies, onReply, now }) {
      const dl = c.deadline && typeof c.deadline === 'object' ? c.deadline : null;
      const pg = c.progress && typeof c.progress === 'object' ? c.progress : null;
      const total = pg ? +pg.total || 0 : 0, done = pg ? Math.max(0, Math.min(+pg.done || 0, total || Infinity)) : 0;
      const decisions = arr(c.decisions, 10).filter((d) => d && d.id !== undefined && Array.isArray(d.options));
      return h('div', { className: 'mf-card' },
        h('div', { className: 'mf-chead' }, h(StatusPill, { s: c.status }), h('span', { className: 'mf-ctitle' }, str(c.title, 120))),
        str(c.summary) ? h('div', { className: 'mf-sum' }, str(c.summary, 500)) : null,
        dl && str(dl.at) ? h('div', { className: 'mf-dl' }, h('span', { className: 'mf-dll' }, str(dl.label, 20) || '截止'), h('span', null, fmtAt(dl.at)), str(dl.note) ? h('span', { className: 'mf-cap' }, str(dl.note, 60)) : null, h('span', { className: 'mf-sp' }), h('span', { className: 'mf-cd' }, countdown(dl.at, now))) : null,
        total > 0 ? h('div', { className: 'mf-pg' },
          h('div', { className: 'mf-pgl' }, h('span', null, str(pg.label, 40) || '进度'), h('span', { className: 'mf-sp' }), h('span', { className: 'mf-cap' }, `${done} / ${total}`)),
          h('div', { className: 'mf-bar' }, h('div', { className: 'mf-fill', style: { width: Math.round((done / total) * 100) + '%' } }))) : null,
        decisions.length ? h('div', { className: 'mf-sec', 'data-ask': '' }, h('div', { className: 'mf-sect' }, '等你拍板'),
          ...decisions.map((d) => {
            const got = replies && replies[String(d.id)];
            return h('div', { className: 'mf-dec', key: String(d.id) }, h('div', null, str(d.question, 300)),
              h('div', { className: 'mf-opts' }, ...arr(d.options, 6).map((o) => h('button', { type: 'button', key: str(o, 60), className: 'mf-opt', 'data-on': got && got.answer === String(o) ? '' : undefined, onClick: () => onReply(d.id, String(o)) }, str(o, 60)))),
              got ? h('div', { className: 'mf-cap' }, `已回复 Muse：${got.answer}（下次跟进时它会看到）`) : null);
          })) : null,
        ...arr(c.sections, 12).filter((s) => s && Array.isArray(s.items)).map((s, i) => h('div', { className: 'mf-sec', key: 's' + i },
          str(s.title) ? h('div', { className: 'mf-sect' }, str(s.title, 40)) : null,
          ...arr(s.items, 40).map((it, j) => {
            const o = typeof it === 'string' ? { text: it } : it || {}, st = MARK[o.state] ? o.state : 'info';
            return h('div', { className: 'mf-it', 'data-s': st, key: j }, h('span', { className: 'mf-mk' }, MARK[st]), h('div', { className: 'mf-itb' }, h('span', null, str(o.text, 600)), o.file ? h(FileChip, { f: o.file }) : null));
          }))),
        arr(c.files, 20).length ? h('div', { className: 'mf-sec' }, h('div', { className: 'mf-sect' }, '相关文件'), h('div', { className: 'mf-chips' }, ...arr(c.files, 20).map((f, i) => h(FileChip, { f, key: i })))) : null,
        arr(c.links, 10).length ? h('div', { className: 'mf-sec' }, h('div', { className: 'mf-chips' }, ...arr(c.links, 10).filter((l) => l && /^https:\/\//.test(str(l.url))).map((l, i) => h('a', { key: i, className: 'mf-chip', href: str(l.url, 500), target: '_blank', rel: 'noopener noreferrer' }, '🔗 ' + (str(l.label, 60) || str(l.url, 60)))))) : null,
        arr(c.updates, 30).length ? h('div', { className: 'mf-sec' }, h('div', { className: 'mf-sect' }, '更新记录'),
          ...arr(c.updates, 30).slice().reverse().map((u, i) => h('div', { className: 'mf-up', key: i }, h('span', { className: 'mf-cap' }, hhmmAt(u && u.at)), h('span', null, str(u && u.text, 400))))) : null);
    }

    function Entry({ e, full, setFull, fill, onReply }) {
      if (!e) return h('div', { className: 'mf-body' }, h('div', { className: 'mf-empty' }, '读取中…'));
      if (!e.ok) return h('div', { className: 'mf-body' }, h('div', { className: 'mf-empty' }, '读不到这份文件（可能被挪走了）。'));
      const card = e.card && typeof e.card === 'object' ? e.card : null;
      const acts = [];
      if (card && e.text) acts.push(h('button', { type: 'button', className: 'mf-link', key: 'raw', onClick: () => setFull(!full) }, full ? '收起原文' : '看 Muse 原文'));
      if (!card && e.newText) acts.push(h('button', { type: 'button', className: 'mf-link', key: 'all', onClick: () => setFull(!full) }, full ? '只看新追加的' : '看全文'));
      acts.push(h('button', { type: 'button', className: 'mf-link', key: 'dsh', onClick: () => fill(`用 muse-followups 看看 Muse 的跟进「${e.topic}」（${e.date || e.base}），摘要给我，等我拍板的事放前面`) }, '让 dsh 讲讲'));
      const newBox = e.newText ? h('div', { className: 'mf-newbox' }, h('div', { className: 'mf-cap' }, '上次看过之后新追加的'), md(e.newText)) : null;
      return h('div', { className: 'mf-body' },
        e.cardError ? h('div', { className: 'mf-cap' }, `卡片读不出来（${e.cardError}），先显示文字。`) : null,
        card ? h(Card, { c: card, replies: e.replies || {}, onReply, now: Date.now() }) : newBox,
        card ? (full ? h('div', { className: 'mf-raw' }, newBox, md(e.text)) : null) : (e.newText && !full ? null : md(e.text)),
        e.truncated ? h('div', { className: 'mf-cap' }, '文件太长，只显示前 512KB。') : null,
        h('div', { className: 'mf-acts' }, ...acts));
    }

    function Item({ it, open, toggle, entry, full, setFull, fill, onReply, now }) {
      const unread = it.status !== 'read', b = it.brief || null;
      return h('div', { className: 'mf-item', 'data-read': unread ? undefined : '' },
        h('button', { type: 'button', className: 'mf-row', onClick: toggle, 'aria-expanded': open },
          h('span', { className: 'mf-dot', 'data-on': unread ? '' : undefined }),
          h('span', { className: 'mf-rmain' },
            h('span', { className: 'mf-rtop' }, h('span', { className: 'mf-topic' }, it.topic), b && !open ? h(StatusPill, { s: b.status }) : null, PILL[it.status] ? h('span', { className: 'mf-pill' }, PILL[it.status]) : null),
            b && b.summary && !open ? h('span', { className: 'mf-rsum' }, b.summary) : null),
          h('span', { className: 'mf-cap mf-when' }, when(it.mtime, now))),
        open ? h(Entry, { e: entry, full, setFull, fill, onReply }) : null);
    }

    // 默认最窄（用户 2026-11-20 要求，同 agent-bridge 助手动态的做法）：右侧栏宽度是 dsh 全局共用的（最窄 300px），
    // 每次启动 dsh 第一次显示时缩一次，有新推送自动打开时再缩一次；用户手动拉宽后切标签不再缩。
    // 用 ctx.layout.panels.setRightbar（拖边框调的那个，非公开接口），拿不到就什么都不做。
    let narrowRightbar = null, narrowed = false, tabShown = false;
    const doNarrow = () => setTimeout(() => { try { if (narrowRightbar) narrowRightbar(); } catch (e) { console.error('[muse-feed-ui] 右侧栏缩窄失败：', e && e.message ? e.message : e); } }, 0);
    const narrowOnce = () => { tabShown = true; if (narrowed || !narrowRightbar) return; narrowed = true; doNarrow(); };

    let unreadN = 0;
    function FeedTab(props) {
      const [v, setV] = useState(null);
      const [err, setErr] = useState(false);
      const [open, setOpen] = useState(null);
      const [entry, setEntry] = useState(null);
      const [full, setFull] = useState(false);
      const [tick, setTick] = useState(0);
      useEffect(() => {
        let alive = true;
        const get = () => api('/muse-feed/list').then((x) => { if (alive) { setV(x); setErr(false); unreadN = x && x.unread || 0; } }).catch(() => alive && setErr(true));
        get(); const id = setInterval(get, 5000);
        return () => { alive = false; clearInterval(id); };
      }, [tick]);
      useEffect(() => { narrowOnce(); }, []);
      useEffect(() => {
        if (!open) return undefined;
        let alive = true;
        setEntry(null); setFull(false);
        api('/muse-feed/entry?name=' + encodeURIComponent(open))
          .then((e) => { if (!alive) return; setEntry(e); if (e && e.ok) return api('/muse-feed/read?name=' + encodeURIComponent(open), 'POST').then(() => alive && setTick((t) => t + 1)); })
          .catch(() => alive && setEntry({ ok: false }));
        return () => { alive = false; };
      }, [open]);
      const fill = (draft) => {
        if (props.inputActions && typeof props.inputActions.setDraft === 'function') { props.inputActions.setDraft(draft); return; }
        try { navigator.clipboard.writeText(draft); } catch { }
      };
      const onReply = (id, answer) => {
        if (!open) return;
        api(`/muse-feed/reply?name=${encodeURIComponent(open)}&id=${encodeURIComponent(String(id))}&answer=${encodeURIComponent(answer)}`, 'POST')
          .then((r) => { if (r && r.ok) setEntry((e) => (e ? { ...e, replies: r.answers } : e)); }).catch(() => { });
      };
      const wrap = (...kids) => h('div', { 'data-mf': 'tab' }, h('style', null, CSS), ...kids);
      if (!v) return wrap(h('div', { className: 'mf-empty' }, err ? '连不上 muse-feed 插件。请完全退出 dsh（⌘Q）再打开。' : '读取中…'));
      if (!v.ok || !Array.isArray(v.items)) return wrap(h('div', { className: 'mf-empty' }, '读不到跟进列表。'));
      return wrap(
        h('div', { className: 'mf-top' },
          h('span', { className: 'mf-title' }, 'Muse 跟进'),
          h('span', { className: 'mf-cap' }, v.unread ? `${v.unread} 条未读` : '都看过了'),
          h('span', { className: 'mf-sp' }),
          v.unread ? h('button', { type: 'button', className: 'mf-link', onClick: () => api('/muse-feed/read?name=*', 'POST').then(() => setTick(tick + 1)).catch(() => { }) }, '全部标为已读') : null),
        v.items.length
          ? h('div', { className: 'mf-list' }, ...v.items.map((it) => h(Item, { key: it.base, it, now: Date.now(), open: open === it.base, toggle: () => setOpen(open === it.base ? null : it.base), entry: open === it.base ? entry : null, full, setFull, fill, onReply })))
          : h('div', { className: 'mf-empty' }, 'Muse 还没写过跟进。它每次自动跟进完会写到 ~/MuseBridge/followups/。'),
        h('div', { className: 'mf-cap' }, '内容是 Muse 写入那一刻的状态，时间见右侧。'));
    }

    function GuideIcon(p) {
      return h('svg', { viewBox: '0 0 48 48', width: '100%', height: '100%', className: p && p.className, fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M10 14h28v18H22l-8 6v-6h-4z' }), h('path', { d: 'M17 21h14M17 26h9' }));
    }

    const TAB_KIND = 'museFeed';
    const TAB_ID = 'dsh-muse-feed/feed';
    const tabDefinition = {
      id: TAB_ID, kind: TAB_KIND, title: () => (unreadN ? `Muse 跟进 · ${unreadN}` : 'Muse 跟进'),
      guide: [{ id: 'muse-feed', commandId: 'museFeed.open', order: 55, title: () => 'Muse 跟进', description: () => 'Muse 自动跟进写来的结果（论文进展等），有新推送自动打开', icon: GuideIcon }],
    };

    /** 新推送（新文件或文件变大/改过）→ 返回还没提醒过的 key；seen 会被更新。 */
    function freshKeys(list, seen) {
      const out = [];
      for (const it of (list && Array.isArray(list.items) ? list.items : [])) {
        if (it.status === 'read') continue;
        const key = `${it.name}:${it.size}:${it.mtime}`;
        if (!seen.has(key)) { seen.add(key); out.push(key); }
      }
      return out;
    }

    const POLL_MS = 20000;
    function applySidebar(ctx) {
      if (typeof ctx.inject !== 'function') return;
      ctx.inject(['sidebarRight', 'sidebarRightTabs'], (c) => {
        const e2 = (fn, label) => { try { c.effect(fn, label); } catch (e) { console.error(`[muse-feed-ui] ${label} 失败：`, e && e.message ? e.message : e); } };
        e2(() => c.sidebarRightTabs.register(tabDefinition), 'muse-feed-ui: 标签类型');
        e2(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, FeedTab)), 'muse-feed-ui: 标签内容');
        // 有新推送自动打开（启动时有未读也打开一次）
        e2(() => {
          const seen = new Set();
          const check = () => api('/muse-feed/list').then((x) => {
            unreadN = x && x.unread || 0;
            if (freshKeys(x, seen).length) { try { c.sidebarRight.openTab(TAB_KIND); doNarrow(); } catch (e) { console.error('[muse-feed-ui] 自动打开失败：', e && e.message ? e.message : e); } }
          }).catch(() => { });
          const first = setTimeout(check, 3000), id = setInterval(check, POLL_MS);
          return () => { clearTimeout(first); clearInterval(id); };
        }, 'muse-feed-ui: 新推送提醒');
        // 不声明就读 ctx.layout 会被 dsh 拦下，所以单独 inject；缺 layout 只是不缩窄
        if (typeof c.inject === 'function') c.inject(['layout'], (lc) => {
          e2(() => {
            narrowRightbar = () => { const p = lc.layout && lc.layout.panels; if (p && typeof p.setRightbar === 'function') p.setRightbar(300); };
            if (tabShown) narrowOnce();   // 标签比 layout 先显示出来（启动时恢复的标签）
            return () => { narrowRightbar = null; };
          }, 'muse-feed-ui: 默认最窄');
        });
        if (typeof c.inject === 'function') c.inject(['shortcuts'], (s) => {
          try {
            s.effect(() => s.shortcuts.register({
              id: 'museFeed.open', label: () => 'Muse 跟进', aliases: ['muse', 'muse feed', 'followups'], defaults: {},
              regions: ['page', 'editable', 'terminal'], modals: [],
              resolve: ({ target }) => {
                const t = c.sidebarRight.commandTarget(target);
                return t === undefined ? { status: 'blocked', reason: '请先打开一个会话' } : { status: 'handled', run: () => c.sidebarRight.openTabFromTarget(TAB_KIND, t) };
              },
            }), 'muse-feed-ui: 导航页入口');
          } catch (e) { console.error('[muse-feed-ui] 导航页入口注册失败：', e && e.message ? e.message : e); }
        });
      });
    }

    const inject = ['slots'];
    function apply(ctx) {
      if (!ctx.slots || typeof ctx.slots.inject !== 'function') { console.error('[muse-feed-ui] ctx.slots 不可用，侧边栏不出现'); return; }
      try { applySidebar(ctx); } catch (e) { console.error('[muse-feed-ui] 侧边栏注册失败：', e && e.message ? e.message : e); }
    }
    exports.apply = apply;
    exports.inject = inject;
    exports.FeedTab = FeedTab;
    exports.tabDefinition = tabDefinition;
    exports.freshKeys = freshKeys;
    exports.md = md;
    exports.Card = Card;
    return module.exports;
  },
});

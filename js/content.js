// 全站内容的读写规则：news.md 和 data/*.json。展示页和管理页共用，不碰页面元素

/** 每类内容存在哪个文件 */
export const FILES = {
    news: 'news.md',
    members: 'data/members.json',
    games: 'data/games.json',
    links: 'data/links.json',
    story: 'data/story.json',
    home: 'index.html',
};

const INTRO = /(<p class="hero-text">)([\s\S]*?)(<\/p>)/;
const DESCRIPTION = /(<meta name="description" content=")([^"]*)(">)/;
const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** 文件文本 -> { items: [...], 其他单独的字段 }。动态的每一项是原文片段，没改过的原样写回 */
export function decode(name, text) {
    if (name === 'news') {
        const parts = text.split(/^(?=##\s)/m);
        return { head: /^##\s/.test(parts[0]) ? '' : parts.shift() || '', items: parts };
    }
    if (name === 'home') return { items: [], intro: unescape(text.match(INTRO)[2].trim()) };
    const data = JSON.parse(text);
    if (name === 'story') { const { sections, ...rest } = data; return { ...rest, items: sections }; }
    return { items: data };
}

/** decode 的反向；text 是原文件，首页只替换介绍语那一处 */
export function encode(name, data, text) {
    if (name === 'news') return data.head + data.items.map((raw, i) => i < data.items.length - 1 && !raw.endsWith('\n') ? raw + '\n' : raw).join('');
    if (name === 'home') return [INTRO, DESCRIPTION].reduce((s, re) => s.replace(re, (_, a, __, b) => a + escape(data.intro) + b), text);
    const out = name === 'story' ? { lead: data.lead, sections: data.items, footer: data.footer } : data.items;
    return JSON.stringify(out, null, 2) + '\n';
}

/* ---------- 动态 ---------- */

const pad = n => String(n).padStart(2, '0');

/** 动态片段 -> { title, year, month, day, date（年月日齐全时是 2026-12-22）, body } */
export function readNews(raw) {
    const end = raw.indexOf('\n');
    const title = (end < 0 ? raw : raw.slice(0, end)).replace(/^##\s+/, '').trim().replace(/[:：]$/, '');
    const [, year = '', month = '', day = ''] = title.match(/^(\d{4})\s*[.年\/-]\s*(\d{1,2})(?:\s*[.月\/-]\s*(\d{1,2}))?/) || [];
    return { title, year, month: month && pad(month), day: day && pad(day), date: day ? `${year}-${pad(month)}-${pad(day)}` : '', body: end < 0 ? '' : raw.slice(end + 1).replace(/\r\n?/g, '\n') };
}

const MARKED = /^\s*([*+-]\s|\d+\.\s|>|#{3,6}\s|!\[|<\/?[a-z])/i;
/** 每一行普通文字算一条；已经带了 Markdown 记号的行不动。图片前后空一行，才会单独成段 */
export function bullets(text) {
    return text.replace(/\r\n?/g, '\n').trim().split('\n').map(line => !line.trim() || MARKED.test(line) ? line : '* ' + line.trim()).join('\n')
        .replace(/([^\n])\n(?=!\[)/g, '$1\n\n').replace(/^(!\[.*\))\n(?=[^\n!])/gm, '$1\n\n');
}
/** 反过来：正文只有“一行一条”和图片时，编辑框里不显示行首的 *；写法更复杂的返回 null，原样编辑 */
export function unbullet(text) {
    const lines = text.trim().split('\n').filter(l => l.trim());
    return lines.every(l => /^\* \S/.test(l) || /^!\[[^\]]*\]\([^)\s]+\)\s*$/.test(l)) && !lines.some(l => MARKED.test(l.replace(/^\* /, '')) && l.startsWith('* ')) ? lines.map(l => l.replace(/^\* /, '')).join('\n') : null;
}

export function writeNews({ title, date, body }) {
    if (date) { const [y, m, d] = date.split('-'); title = `${y}年${+m}月${+d}日`; }
    return `## ${title}\n${body.replace(/\r\n?/g, '\n').trim().replace(/^##(?=\s)/gm, '###')}\n\n`;
}

const order = raw => { const n = readNews(raw); return n.year ? `${n.year}-${n.month}-${n.day || '00'}` : ''; };

/** 新动态插到第一条不比它新的动态前面 */
function placeNews(items, raw) {
    const key = order(raw), at = key ? items.findIndex(x => order(x) && order(x) <= key) : 0;
    items.splice(at < 0 ? items.length : at, 0, raw);
}

/* ---------- 改动 ----------
   { file, type: 'add', item } | { file, type: 'edit', before, after } | { file, type: 'remove', before } | { file, type: 'set', key, before, after }
   改动按内容找原来那一项，不按位置，所以别人同时改了别的地方也不会错位 */

const plain = (k, v) => k === 'src' ? undefined : v;   // src 是编号，不算内容，见 number
export const same = (a, b) => JSON.stringify(a, plain) === JSON.stringify(b, plain);

/** 一项内容叫什么；动态用日期那一行 */
export const nameOf = (file, item) => file === 'news' ? readNews(item).title : item.name ?? item.title;

/** 成员改名时，游戏账号里的名字跟着改。这不算单独的改动，撤销改名就一起还原 */
const renames = op => op.file === 'members' && op.type === 'edit' && op.before.name !== op.after.name;
const renameIn = (game, from, to) => game && game.accounts.some(a => a.member === from) ? { ...game, accounts: game.accounts.map(a => a.member === from ? { ...a, member: to } : a) } : game;

/** 这些改动会动到哪几类内容 */
export const touched = ops => Object.keys(FILES).filter(name => ops.some(op => op.file === name || (name === 'games' && renames(op))));

/** 把 before -> after 的变化合到别人改过的 now 上；同一处都改了就返回 null */
function merge(before, after, now) {
    const out = { ...now };
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (same(before[k], after[k]) || same(now[k], after[k])) continue;
        if (k === 'accounts') { if (!(out[k] = mergeAccounts(before[k], after[k], now[k]))) return null; }
        else if (!same(now[k], before[k])) return null;
        else if (after[k] === undefined) delete out[k];
        else out[k] = after[k];
    }
    return out;
}
function mergeAccounts(before, after, now) {
    const has = (list, a) => list.some(b => same(a, b)), out = [...now];
    let fresh = after.filter(a => !has(before, a));
    for (const [i, a] of before.entries()) {
        if (has(after, a)) continue;
        const to = before.length === after.length && fresh.includes(after[i]) ? after[i] : null, at = out.findIndex(b => same(a, b));
        if (at < 0) { if (to ? !has(out, to) : out.some(b => b.member === a.member && b.region === a.region && !has(before, b))) return null; } else out.splice(at, 1, ...(to ? [to] : []));
        fresh = fresh.filter(f => f !== to);
    }
    return [...out, ...fresh.filter(a => !has(out, a))];
}

/** 要删的那一项不在了，但有一项除了名字（日期）都一样：是被别人改了名，不是已经删掉 */
const renamed = (name, x, was) => name === 'news' ? !!readNews(was).body.trim() && readNews(x).body === readNews(was).body
    : same({ ...x, name: 0, title: 0 }, { ...was, name: 0, title: 0 }) && Object.entries(was).some(([k, v]) => k !== 'name' && k !== 'title' && v?.length);

/** 做一项改动，做不了返回 false。已经是改完的样子也算做到了：上次提交其实成功、只是没收到回复时，重试不会出错或加两遍 */
function step(name, out, op) {
    if (op.type === 'set') { if (out[op.key] === op.before) out[op.key] = op.after; return out[op.key] === op.after; }
    const { items } = out, has = x => items.some(y => same(x, y)), called = n => items.flatMap((x, i) => nameOf(name, x) === n ? [i] : []);
    const unique = name === 'members' || name === 'games';
    if (op.type === 'add') {
        if (has(op.item)) return true;
        const [i] = unique ? called(op.item.name) : [];
        if (name === 'news') placeNews(items, op.item);
        else if (i === undefined) items.push(op.item);
        else if (name === 'members') return false;
        else items[i] = { ...items[i], accounts: mergeAccounts([], op.item.accounts, items[i].accounts) };   // 两个人都加了同一个游戏：账号并到一起
        return true;
    }
    let i = items.findIndex(x => same(x, op.before)), after = op.after;
    const alike = called(nameOf(name, op.before));
    if (op.type === 'remove') { if (i < 0) return !alike.length && !items.some(x => renamed(name, x, op.before)); items.splice(i, 1); return true; }
    if (i < 0) {
        if (has(after)) return true;
        if (name === 'news' || alike.length !== 1 || !(after = merge(op.before, after, items[alike[0]]))) return false;
        i = alike[0];
    }
    if (unique && called(after.name).some(k => k !== i)) return false;
    if (name === 'news' && order(op.before) !== order(after)) { items.splice(i, 1); placeNews(items, after); } else items[i] = after;
    return true;
}

/** 对不上时重新改：以最新的 now 为底，只换上 before -> after 里动过的部分 */
export function onto(before, after, now) {
    const out = { ...now };
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (!same(before[k], after[k])) out[k] = k === 'accounts' ? accountsOnto(before[k] || [], after[k], now[k]) : after[k];
    return out;
}
function accountsOnto(before, after, now) {
    const has = (list, a) => list.some(b => same(a, b)), out = [...now], gone = before.filter(a => !has(after, a));
    for (const a of after.filter(a => !has(before, a) && !has(now, a))) {
        // 我改的那个账号也被别人改过：换掉别人改的那一行，不要变成两行
        const mine = gone.find(b => b.member === a.member && b.region === a.region), theirs = out.filter(b => !has(before, b) && !has(after, b) && b.member === a.member && b.region === a.region);
        const at = out.findIndex(b => same(b, mine) || (!has(now, mine) && theirs.length === 1 && b === theirs[0]));
        if (mine) gone.splice(gone.indexOf(mine), 1);
        if (mine && at >= 0) out[at] = a; else out.push(a);
    }
    return out.filter(a => !has(gone, a));
}

/** 把改动依次用到内容上；对不上的放进 missed，不会硬改 */
export function apply(name, data, ops) {
    const out = { ...data, items: [...data.items] }, missed = [];
    for (const op of ops) {
        if (name === 'games' && renames(op)) out.items = out.items.map(g => renameIn(g, op.before.name, op.after.name));
        if (op.file === name && !step(name, out, op)) missed.push(op);
    }
    return { data: out, missed };
}

/** 草稿里的游戏改动也换成新名字；old 为假时只换改完的样子 */
const follow = (ops, from, to, old = true) => ops.map(op => op.file !== 'games' ? op : { ...op, ...(op.item && { item: renameIn(op.item, from, to) }), ...(op.after && { after: renameIn(op.after, from, to) }), ...(old && op.before && { before: renameIn(op.before, from, to) }) })
    .filter(op => op.type !== 'edit' || !same(op.before, op.after));

/** 加一项改动；对同一项反复修改会合并，改回原样就等于没改 */
export function stage(ops, op) {
    const i = op.type === 'add' ? -1 : ops.findLastIndex(o => o.file === op.file && (op.type === 'set' ? o.key === op.key : o.type === 'add' ? same(o.item, op.before) : o.type === 'edit' && same(o.after, op.before)));
    const prev = ops[i];
    if (!prev || (op.type === 'set' && prev.after !== op.before)) {   // 首页那句话在草稿之后又被别人改过：旧草稿作废，按现在的内容重新算
        const list = prev ? ops.filter(o => o !== prev) : ops;
        return op.type === 'edit' && same(op.before, op.after) || (op.type === 'set' && op.before === op.after) ? list : [...list, op];
    }
    const next = prev.type !== 'add' ? { ...op, before: prev.before } : op.type === 'remove' ? null : { file: op.file, type: 'add', item: op.after };
    if (next && prev.src !== undefined) next.src = prev.src;
    let rest = ops.slice(i + 1), head = ops.slice(0, i);
    // 改成的新名字要等后面某一项删掉或改名之后才空出来：这一项得排到最后
    const late = op.type === 'edit' && op.before.name !== op.after.name && rest.some(o => o.file === op.file && o.before?.name === op.after.name && o.after?.name !== op.after.name);
    if (renames(op)) { rest = follow(rest, op.before.name, late && prev.type === 'edit' ? prev.before.name : op.after.name); if (prev.type === 'add') head = follow(head, op.before.name, op.after.name, false); }
    if (op.type === 'remove' && renames(prev)) rest = follow(rest, prev.after.name, prev.before.name);   // 改名跟着作废
    const kept = !next || (next.type !== 'add' && next.type !== 'remove' && same(next.before, next.after)) ? [] : [next];
    return late ? [...head, ...rest, ...kept] : [...head, ...kept, ...rest];
}

/** 撤销一项改动 */
export function undo(ops, op) {
    const i = ops.indexOf(op), rest = ops.slice(i + 1);
    return [...ops.slice(0, i), ...(renames(op) ? follow(rest, op.after.name, op.before.name) : rest)];
}

/** 从申请里取出来的改动按顺序编号，之后再怎么改都认得出原来是哪一项；自己新写的没有编号 */
export const number = ops => ops.map((op, src) => ({ ...op, src }));
export const bare = ops => ops.map(({ src, ...op }) => op);

/** 申请里的改动（done，编过号）已经上线了：没动过的去掉，在它们基础上又改过的，换成对上线内容的修改 */
export function beyond(done, ops) {
    return bare(ops.filter(o => !(o.src in done) || (done[o.src].type !== 'remove' && !same(done[o.src], o))).map(o => {
        const d = done[o.src];
        if (!d) return o;
        return d.type === 'add' ? { file: o.file, type: 'edit', before: d.item, after: o.item } : { ...o, before: d.after };
    }));
}

const KIND = { news: '动态', members: '成员', games: '游戏', links: '友情链接', story: '起源故事' };
const SINGLE = { intro: '首页介绍语', lead: '起源故事开头', footer: '起源故事结尾' };

/** 改动的一句话说明，用在待发布清单和提交记录里 */
export function describe(op) {
    if (op.type === 'set') return `修改${SINGLE[op.key]}`;
    const item = op.item ?? op.after ?? op.before, verb = { add: '新增', edit: '修改', remove: '删除' }[op.type];
    if (renames(op)) return `成员 ${op.before.name} 改名为 ${op.after.name}`;
    if (op.file === 'games' && op.type === 'edit') {
        const old = op.before.accounts, more = item.accounts.filter(a => !old.some(b => same(a, b)));
        if (more.length && item.accounts.length === old.length + more.length && same({ ...op.before, accounts: 0 }, { ...item, accounts: 0 })) return `${item.name} 新增账号 ${more.map(a => a.id).join('、')}`;
    }
    return `${verb}${KIND[op.file]} ${nameOf(op.file, item)}`;
}

/** 逐项对照：原来是什么、改成什么。给审批的人看 */
export function compare(op) {
    const full = item => detail({ file: op.file, type: 'add', item }) || '（空）';
    if (op.type === 'add') return detail(op);
    if (op.type === 'remove') return `删掉的内容：\n${full(op.before)}`;
    if (op.type === 'set') return `原来：${op.before}\n改成：${op.after}`;
    if (op.file === 'news') return `原来：\n${full(op.before)}\n\n改成：\n${full(op.after)}`;
    const line = (item, k) => k === 'accounts' ? item[k].map(a => [a.member, a.region, a.id].filter(Boolean).join(' · ')).join('；') || '（空）' : item[k] || '（空）';
    if (op.file === 'games' && describe(op).includes(' 新增账号 ')) return detail({ ...op, type: 'add', item: { accounts: op.after.accounts.filter(a => !op.before.accounts.some(b => same(a, b))) } });
    return Object.keys({ ...op.before, ...op.after }).filter(k => !same(op.before[k], op.after[k])).map(k => `${LABELS[k]}：${line(op.before, k)}\n　改成：${line(op.after, k)}`).join('\n');
}

const LABELS = { name: '名字', title: '小标题', bio: '介绍', link: '主页', avatar: '头像', en: '英文名', kind: '类型', url: '网址', text: '内容', accounts: '账号' };

/** 改完的具体内容，给审批的人看，也用来找回对不上的草稿 */
export function detail(op) {
    if (op.type === 'remove') return '';
    if (op.type === 'set') return op.after;
    const item = op.item ?? op.after;
    if (op.file === 'news') return readNews(item).body.trim();
    return Object.entries(item).filter(([k, v]) => v?.length && !(op.type === 'edit' && same(op.before[k], v))).map(([k, v]) => `${LABELS[k]}：${k === 'accounts' ? v.map(a => [a.member, a.region, a.id].filter(Boolean).join(' · ')).join('\n　　　') : v}`).join('\n');
}

/* ---------- 随改动一起上传的图片 ---------- */

const PHOTO = /img\/(?:news-media|members)\/[^\s"'()<>\\]+/g;
/** 一段文字里提到的动态配图和头像 */
export const photos = text => [...new Set(text.match(PHOTO) || [])].filter(path => !path.includes('..'));
/** 改动要一起上传的图片。只认图片后缀：别人的申请里不能夹带网页或脚本 */
export const photosIn = ops => photos(JSON.stringify(ops.map(op => op.item ?? op.after ?? ''))).filter(path => /^img\/[\w-]+\/[\w-]+\.(jpe?g|png|gif|webp)$/i.test(path));

/* ---------- 把改动存进审批申请里 ----------
   申请等审批期间官网可能已经变了，下次提交或管理员处理时，从这里取出改动，在最新内容上重做 */

const text = v => typeof v === 'string', maybe = v => v === undefined || text(v);
const fits = {
    news: x => text(x) && /^##\s/.test(x) && decode('news', x).items.length === 1,
    members: x => text(x?.name) && [x.bio, x.link, x.avatar].every(maybe),
    games: x => [x?.name, x?.en, x?.kind].every(text) && Array.isArray(x.accounts) && x.accounts.every(a => [a?.member, a?.region, a?.id].every(text)),
    links: x => text(x?.name) && text(x.url),
    story: x => text(x?.title) && text(x.text),
};
const valid = op => op?.type === 'set' ? ({ home: ['intro'], story: ['lead', 'footer'] })[op.file]?.includes(op.key) && text(op.before) && text(op.after)
    : Object.hasOwn(fits, op?.file) && ({ add: ['item'], edit: ['before', 'after'], remove: ['before'] })[op.type]?.every(k => fits[op.file](op[k]));

export const pack = ops => `<!-- lsg-ops:${JSON.stringify(ops, plain).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')} -->`;
/** 读不出来或格式不对返回 null。申请谁都能提，里面的内容不能直接信 */
export function unpack(body) {
    try { const ops = JSON.parse(body.match(/<!-- lsg-ops:(.*?) -->/)[1]); return Array.isArray(ops) && ops.every(valid) ? ops : null; } catch { return null; }
}

/** 只认 http(s) 链接，别的（比如 javascript:）一律不当链接 */
export function safeUrl(url) {
    try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? url : ''; } catch { return ''; }
}

/** 头像里的字：去掉 LSG 前缀和连接符号后的第一个字 */
export const initial = name => [...name.replace(/^LSG[\s\p{P}\p{S}丶]*/iu, '')][0] || [...name][0] || '';

/* ---------- Markdown ----------
   只实现 news.md 用得到的写法：列表、引用、小标题、段落，以及直接写的 HTML */

const inline = text => text
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');

const BULLET = /^\s*[*+-]\s+/, NUMBER = /^\s*\d+\.\s+/, QUOTE = /^\s*>\s?/, HEADING = /^#{3,6}\s+/;
const TAG = /^\s*<\/?(p|div|img|figure|video|iframe|table|ul|ol)\b/i;

export function markdown(source) {
    const lines = source.replace(/(<\/?br\s*\/?>[ \t]*)+$/gm, '').split('\n'), html = [];
    let i = 0;
    const take = pattern => { const block = []; while (i < lines.length && pattern.test(lines[i])) block.push(lines[i++].replace(pattern, '')); return block; };
    const list = (tag, pattern) => html.push(`<${tag}>${take(pattern).map(item => `<li>${inline(item)}</li>`).join('')}</${tag}>`);
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) i++;
        else if (BULLET.test(line)) list('ul', BULLET);
        else if (NUMBER.test(line)) list('ol', NUMBER);
        else if (QUOTE.test(line)) html.push(`<blockquote>${markdown(take(QUOTE).join('\n'))}</blockquote>`);
        else if (HEADING.test(line)) html.push(`<h4>${inline(lines[i++].replace(HEADING, ''))}</h4>`);
        else if (TAG.test(line)) {
            const raw = [];
            while (i < lines.length && lines[i].trim()) raw.push(lines[i++]);
            html.push(raw.join('\n'));
        } else {
            const text = [];
            while (i < lines.length && lines[i].trim() && ![BULLET, QUOTE, HEADING, TAG].some(p => p.test(lines[i]))) text.push(inline(lines[i++]));
            html.push(`<p>${text.join('<br>')}</p>`);
        }
    }
    return html.join('\n');
}

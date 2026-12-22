// 管理页：在浏览器里改内容，攒成一份改动清单，再用 publish.js 提交到 GitHub
import { FILES, decode, encode, apply, stage, undo, bare, beyond, onto, same, nameOf, touched, describe, detail, compare, unpack, photos, photosIn, readNews, writeNews, bullets, unbullet, safeUrl, initial } from './content.js?v=20261222e';
import { newsNodes } from './news-view.js?v=20261222e';
import { SITE, github, signIn, publish, loadRequest } from './publish.js?v=20261222e';

const root = new URL('../', import.meta.url), $ = s => document.querySelector(s);
const tabs = $('.tabs'), panel = $('.panel'), pending = $('.pending'), sheet = $('.sheet'), notice = $('.notice');
const TOKEN_URL = 'https://github.com/settings/tokens/new?description=LSG%20%E5%AE%98%E7%BD%91%E7%AE%A1%E7%90%86&scopes=public_repo';

let live = {};       // 官网上现在的文件
let texts = {};      // live 加上已经提交、还没生效的改动，编辑以它为准
let ops = [], files = {}, from = null;   // 待发布清单；用到的图片；清单是从哪个申请里取出来的
let sent = null;     // 上次提交的 { kind, state, ops, files, at, url, number, sha, login, earlier }，生效之后清空。state 是申请的状态：open、conflict（和别人撞上了）、closed（没有采纳）；earlier 是再上一次已经合并、官网还没更新的改动
let note = null, me = null, api = null, tab = 'news', session = 0, saved = true, locked = false, dirty = false, stopped = false;

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k in el && k !== 'list') el[k] = v;
        else el.setAttribute(k, v);
    }
    el.append(...children.flat(3).filter(x => x !== undefined && x !== null && x !== '' && x !== false));
    return el;
}
const button = (text, onclick, cls = 'plain', more = {}) => h('button', { type: 'button', className: cls, onclick, ...more }, text);
const outside = (text, href, cls) => h('a', { href, className: cls, target: '_blank', rel: 'noreferrer' }, text);
const view = name => apply(name, decode(name, texts[name]), ops);
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const clip = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;
const pick = (all, paths) => Object.fromEntries(paths.filter(p => all[p]).map(p => [p, all[p]]));

/* ---------- 草稿：存在这台设备的浏览器里，图片也一起存 ---------- */

const db = () => new Promise((ok, no) => { const r = indexedDB.open('lsg-manage', 1); r.onupgradeneeded = () => r.result.createObjectStore('draft'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (mode, fn) => { const d = await db(); try { return await new Promise((ok, no) => { const r = fn(d.transaction('draft', mode).objectStore('draft')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
async function save(force) {
    if (stopped && !force) return;
    const state = { ops, files: pick(files, photosIn(ops)), from, sent };
    try { await store('readwrite', s => s.put(state, 'state')); saved = true; } catch { saved = false; }   // 无痕模式可能存不了，离开前再提醒
}
addEventListener('beforeunload', e => { if (locked || (dirty && sheet.open) || (!saved && ops.length)) e.preventDefault(); });

function change(next, made = []) { for (const f of made) files[f.path] = f; ops = next; if (!next.length) note = null; render(); save(); }

const LATE = 20 * 60e3;   // 官网过了这么久还没更新，就不再等
/** 算出编辑用的底稿：官网内容加上已提交的改动。没被采纳的不算 */
function rebase() {
    const add = list => { for (const n of touched(list)) texts[n] = encode(n, apply(n, decode(n, texts[n]), list).data, texts[n]); }, old = sent?.earlier;
    texts = { ...live };
    if (old) { add(old.ops); if (Date.now() - old.at > LATE || touched(old.ops).every(n => texts[n] === live[n])) { delete sent.earlier; texts = { ...live }; } }
    if (sent && sent.state !== 'closed') add(sent.ops);
}
const settled = () => touched(sent.ops).every(n => texts[n] === live[n]);

async function fetchLive(names, cache) {
    const all = await Promise.all(names.map(async n => { const r = await fetch(new URL(FILES[n], root), { cache }); if (!r.ok) throw new Error(FILES[n] + ' HTTP ' + r.status); return [n, await r.text()]; }));
    Object.assign(live, Object.fromEntries(all)); rebase();
}

/** 发布之后盯着官网，更新好了返回 true */
async function watch() {
    const mine = sent;
    for (let i = 0; i < 40 && sent === mine && !stopped; i++) {
        await new Promise(r => setTimeout(r, i ? 5000 : 12000));
        if (sent !== mine) return false;
        try { await fetchLive(touched(mine.ops), 'no-store'); } catch { continue; }
        if (settled()) { sent = null; save(); render(); return true; }
    }
    return false;
}

/* ---------- 图片：缩小、转成 JPEG；拍摄地点等信息会一起去掉 ---------- */

const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
async function shrink(file, folder, max) {
    const id = today().replace(/-/g, '') + '-' + [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (await file.slice(0, 4).text() === 'GIF8') {   // 看内容不看后缀：改名成 .gif 的照片也要去掉拍摄地点
        if (file.size > 8e6) throw new Error('动图不能超过 8 MB。');
        return { path: `${folder}/${id}.gif`, base64: await base64(file), type: 'image/gif' };
    }
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`“${file.name}”打不开，换成 JPG 或 PNG 再试。`); }
    const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height)), canvas = h('canvas', { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) }), g = canvas.getContext('2d');
    g.fillStyle = '#0b0a09'; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
    return { path: `${folder}/${id}.jpg`, base64: await base64(await new Promise(r => canvas.toBlob(r, 'image/jpeg', .86))), type: 'image/jpeg' };
}
/** 还没上线的图片用本地数据显示，已上线的用官网地址；地址不对返回空 */
function imageSrc(path, made = []) {
    const p = path.replace(/^\.\//, ''), f = made.find(f => f.path === p) || files[p] || sent?.files[p];
    if (f) return `data:${f.type};base64,${f.base64}`;
    try { return new URL(path, root).href; } catch { return ''; }
}

/* ---------- 弹窗 ---------- */

/** 重画页面后，把键盘焦点还给原来那个按钮 */
const label = b => b.getAttribute('aria-label') || b.firstChild?.data;
const spot = el => { const box = el?.closest?.('.tabs, .panel, .pending, .notice'); return box && { box, label: label(el), i: [...box.querySelectorAll('button')].indexOf(el) }; };
const refocus = s => { if (!s) return; const all = s.box.hidden ? [] : [...s.box.querySelectorAll('button')]; (all.find(b => label(b) === s.label) || all[Math.min(s.i, all.length - 1)] || panel.querySelector('button'))?.focus({ preventScroll: true }); };

let opener = null, leaving = false;
function closeSheet() {
    if (locked || (dirty && !confirm('内容还没保存，确定关掉吗？'))) return;
    dirty = false; leaving = true; sheet.close();
}
sheet.addEventListener('cancel', e => { if (e.target !== sheet) return; e.preventDefault(); closeSheet(); });   // 选图片时点取消也会冒上来，不能当成关窗口
sheet.addEventListener('close', () => { if (!leaving && (locked || dirty)) return sheet.showModal(); leaving = false; refocus(opener); });   // 有的浏览器连按两次 Esc 会强行关掉

function openSheet(title, ...content) {
    session++; dirty = false;
    if (!sheet.open) opener = spot(document.activeElement);
    sheet.replaceChildren(h('header', {}, h('h2', { id: 'sheet-title', tabIndex: -1, autofocus: true }, title), button('关闭', closeSheet, 'plain close')), ...content);
    if (!sheet.open) sheet.showModal();
    sheet.querySelector('h2').focus(); sheet.scrollTop = 0;
}
const ok = text => button(text, closeSheet, 'button');

/** 包住要等一会儿的操作：期间不能保存，出错显示在当前弹窗里 */
const busy = fn => async (...args) => {
    const at = session, submit = sheet.querySelector('[type=submit]'), out = sheet.querySelector('.error');
    out.textContent = ''; submit.disabled = true;
    try { await fn(...args); } catch (e) { if (at === session) fail(out, e.message); } finally { submit.disabled = false; }
};
const fail = (out, message) => { out.textContent = message; out.scrollIntoView({ block: 'nearest' }); };

/* ---------- 表单 ---------- */

let uid = 0;
/** 每种输入框返回 { el, value(), files? }；value 抛出的错误会显示在表单里 */
const FIELD = {
    text(f, v) { const input = h('input', { type: 'text', value: v || '', placeholder: f.hint, required: f.required, maxLength: f.max || 200, autocomplete: 'off', id: f.id, inputMode: f.type === 'url' ? 'url' : undefined }); return { el: input, value: () => input.value.trim() }; },
    date(f, v) { const input = h('input', { type: 'date', value: v || '', required: f.required, min: '2000-01-01', max: '2100-12-31', id: f.id }); return { el: input, value: () => input.value }; },
    area(f, v) { const input = h('textarea', { value: v || '', placeholder: f.hint, required: f.required, rows: f.rows || 5, id: f.id }); return { el: input, value: () => input.value.trim() }; },

    url(f, v) {
        const t = FIELD.text({ ...f, max: 2000 }, v);
        return { el: t.el, value() { let u = t.value(); if (u && !/^[a-z][a-z\d+.-]*:/i.test(u)) u = 'https://' + u; if (u && !safeUrl(u)) throw new Error(`“${f.label}”要填 http 或 https 开头的网址。`); return u; } };
    },

    image(f, v) {
        let path = v || ''; const made = [], pic = h('div', { className: 'pic' }), choose = h('input', { type: 'file', accept: 'image/*', className: 'sr-only', id: f.id });
        const draw = () => pic.replaceChildren(...[path && h('img', { src: imageSrc(path, made), alt: '' }), h('label', { className: 'plain', htmlFor: f.id }, path ? '换一张' : '选择图片'), path && button('去掉', () => { path = ''; dirty = true; draw(); })].filter(Boolean));
        choose.addEventListener('change', busy(async () => { const file = choose.files[0]; if (!file) return; try { const one = await shrink(file, 'img/members', 512); made.push(one); path = one.path; dirty = true; draw(); } finally { choose.value = ''; } }));
        draw();
        return { el: h('div', {}, choose, pic), value: () => path, files: made };
    },

    /** 动态正文：可以插图片，下面实时显示发布后的样子 */
    news(f, v = '') {
        const lines = unbullet(v), start = lines ?? v.trim(), made = [];   // 一行一条的正文不显示行首的 *，保存时再加上
        const input = h('textarea', { value: start, placeholder: f.hint, required: true, rows: 7, id: f.id }), shown = h('div', { className: 'entry-body' }), choose = h('input', { type: 'file', accept: 'image/*', multiple: true, className: 'sr-only', id: f.id + '-pic' });
        const text = () => input.value === start ? v : lines === null ? input.value.trim() : bullets(input.value);
        const draw = () => shown.replaceChildren(input.value.trim() ? newsNodes(text(), { src: path => imageSrc(path, made) }) : h('p', { className: 'faint' }, '写了内容之后，这里会显示发布后的样子。'));
        input.addEventListener('input', draw);
        choose.addEventListener('change', busy(async () => {
            const list = [...choose.files]; choose.value = '';
            for (const file of list) { const one = await shrink(file, 'img/news-media', 1600); made.push(one); input.value = `${input.value.trimEnd()}${input.value.trim() ? '\n\n' : ''}![](${one.path})\n`; dirty = true; draw(); }
        }));
        draw();
        return { el: h('div', { className: 'news-edit' }, input, lines === null && h('p', { className: 'faint' }, '每行开头的 * 表示一条，新加的行也照着写。'), choose, h('label', { className: 'plain', htmlFor: f.id + '-pic' }, '加图片'), h('p', { className: 'faint' }, '预览'), shown), value: text, files: made };
    },

    /** 一个游戏下的多个账号；blank 是默认先给一行空的，填了几行算几个 */
    accounts(f, v = []) {
        const names = [...new Set([...view('members').data.items.map(m => m.name), ...view('games').data.items.flatMap(g => g.accounts.map(a => a.member))])], only = names.length === 1 ? names[0] : '';
        const list = h('datalist', { id: f.id + '-names' }, names.map(n => h('option', { value: n }))), rows = h('div', { className: 'account-edit' });
        const add = (a = {}, focus) => {
            const cell = (key, text, more) => { const input = h('input', { type: 'text', value: a[key] || '', maxLength: 80, autocomplete: 'off', ...more }); input.dataset.key = key; return h('label', {}, h('span', {}, text), input); };
            const row = h('div', { className: 'account-line' }, cell('member', '战队成员', { list: f.id + '-names' }), cell('region', '大区'), cell('id', '账号 ID'), button('删掉这个账号', () => { row.remove(); dirty = true; }));
            rows.append(row); if (focus) row.querySelector('input').focus();
        };
        v.forEach(a => add(a)); if (f.blank) add({ member: only });
        return { el: h('div', {}, list, rows, button('再加一个账号', () => add({ member: only }, true))), value() {
            const all = [...rows.children].map(row => Object.fromEntries([...row.querySelectorAll('input')].map(i => [i.dataset.key, i.value.trim()]))).filter(a => a.region || a.id || (a.member && a.member !== only));
            if (all.some(a => !a.member || !a.id)) throw new Error('每个账号都要填战队成员和账号 ID。');
            if (f.required && !all.length) throw new Error('还没填账号 ID。');
            return all;
        } };
    },
};

/** 打开一张表单；done(值, 新图片) 在填好后调用，抛出的错误显示在表单里。now 是现在的内容，重新改时显示在最上面 */
function edit(title, fields, values, done, now) {
    const parts = fields.map(f => { f.id = 'f' + ++uid; return [f, FIELD[f.type || 'text'](f, values[f.key])]; });
    const error = h('p', { className: 'error', role: 'alert' });
    const form = h('form', { oninput: () => { dirty = true; }, onsubmit(e) {
        e.preventDefault(); error.textContent = '';
        try { done(Object.fromEntries(parts.map(([f, p]) => [f.key, p.value()])), parts.flatMap(([, p]) => p.files || [])); dirty = false; closeSheet(); } catch (err) { fail(error, err.message); }
    } }, now && h('div', { className: 'field' }, h('p', { className: 'label' }, '现在的内容'), h('p', { className: 'draft' }, now)), parts.map(([f, p]) => { const text = [f.label, f.required || f.type === 'news' ? '' : h('small', {}, '选填')]; return h('div', { className: 'field' }, f.type === 'accounts' ? h('p', { className: 'label' }, text) : h('label', { htmlFor: f.id }, text), p.el, f.note && h('p', { className: 'faint' }, f.note)); }),
        error, h('footer', {}, h('button', { type: 'submit', className: 'button' }, '保存改动'), h('p', { className: 'faint' }, '保存后还要点“发布”才会上线。')));
    openSheet(title, form);
}

/* ---------- 各类内容 ----------
   edit(原来那一项, { fill, drop, now })：fill 是预先填好的内容，drop 是保存后要去掉的旧草稿，now 是现在的内容 */

const plain = md => { const box = h('div', {}, newsNodes(md.replace(/!\[[^\]]*\]\([^)]*\)/g, ''))); for (const el of box.querySelectorAll('li, p, h4, br')) el.after(' '); return box.textContent.replace(/\s+/g, ' ').trim(); };
const firstImage = md => (md.match(/!\[[^\]]*\]\(([^)\s]+)\)/) || md.match(/<img[^>]*?src\s*=\s*["']([^"']+)/) || [])[1];
const without = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined));   // 选填项空着就不写进文件

function put(file, before, after, { made, drop } = {}) {
    const start = drop ? undo(ops, drop) : ops, others = apply(file, decode(file, texts[file]), start).data.items.filter(x => !before || !same(x, before));
    if (others.some(x => same(x, after))) throw new Error('已经有一模一样的内容了。');
    change(stage(start, before ? { file, type: 'edit', before, after } : { file, type: 'add', item: after }), made);
}
const taken = (file, name, own) => view(file).data.items.some(x => x.name === name && x.name !== own?.name);
const NAME = { key: 'name', label: '名字', required: true, max: 40 };

const SECTIONS = {
    news: {
        title: '动态', add: '写一条动态',
        edit(raw, { fill, drop, now } = {}) {
            const n = fill || raw ? readNews(fill || raw) : { date: today(), body: '' }, old = raw && readNews(raw);
            edit(raw ? '修改动态' : '写一条动态', [
                { key: 'date', label: '日期', type: 'date', required: !raw || !!n.date, note: raw && !n.date ? `原来写的是“${n.title}”，留空就保持不变。` : '' },
                { key: 'body', label: '内容', type: 'news', hint: '每行一条，比如：\n涛宝王者荣耀上王者了\n周五晚上八点一起开黑' },
            ], n, (v, made) => {
                if (!v.body.trim()) throw new Error('还没写内容。');
                if (raw && v.date === old.date && v.body === old.body) return drop && change(undo(ops, drop));
                put('news', raw, writeNews({ title: n.title, date: raw && v.date === old.date ? '' : v.date, body: v.body }), { made, drop });
            }, now);
        },
        row(raw) { const n = readNews(raw), img = imageSrc(firstImage(n.body) || ' '); return [firstImage(n.body) && img && h('img', { src: img, alt: '', loading: 'lazy' }), h('div', {}, h('h3', {}, n.title), h('p', {}, clip(plain(n.body), 90)))]; },
    },
    members: {
        title: '成员', add: '添加成员',
        edit(m, { fill, drop, now } = {}) {
            edit(m ? '修改成员' : '添加成员', [{ ...NAME, hint: 'LSG 阿雨' }, { key: 'bio', label: '介绍', type: 'area', rows: 3, hint: '主玩什么、擅长什么位置，随便写' }, { key: 'link', label: '主页链接', type: 'url', hint: 'https://space.bilibili.com/…' }, { key: 'avatar', label: '头像', type: 'image', note: '不传头像就显示名字的第一个字。' }], fill || m || {}, (v, made) => {
                if (taken('members', v.name, m)) throw new Error(`已经有一位成员叫“${v.name}”了。`);
                put('members', m, { name: v.name, ...without({ bio: v.bio, link: v.link, avatar: v.avatar }) }, { made, drop });
            }, now);
        },
        row: m => [h('div', { className: 'mini-avatar', 'aria-hidden': 'true' }, m.avatar ? h('img', { src: imageSrc(m.avatar), alt: '' }) : initial(m.name)), h('div', {}, h('h3', {}, m.name), m.bio && h('p', {}, clip(m.bio, 90)))],
    },
    games: {
        title: '游戏账号', add: '添加游戏',
        edit(g, { fill, drop, now } = {}) {
            edit(g ? '修改游戏' : '添加游戏', [{ ...NAME, label: '游戏名' }, { key: 'en', label: '英文名', max: 60 }, { key: 'kind', label: '类型', hint: 'MOBA、FPS、RPG…', max: 40 }, { key: 'accounts', label: '账号', type: 'accounts', blank: !g && !fill }], fill || g || {}, v => {
                if (taken('games', v.name, g)) throw new Error(`已经有“${v.name}”这个游戏了，直接在它下面加账号就行。`);
                put('games', g, v, { drop });
            }, now);
        },
        addAccount(g) { edit(`${g.name}：加账号`, [{ key: 'accounts', label: '新账号', type: 'accounts', blank: true, required: true }], {}, v => put('games', g, { ...g, accounts: [...g.accounts, ...v.accounts] })); },
        row: g => [h('div', {}, h('h3', {}, g.name), g.accounts.length ? h('ul', {}, g.accounts.map(a => h('li', {}, [a.member, a.region, a.id].filter(Boolean).join(' · ')))) : h('p', {}, '还没有账号'))],
        more: g => button('加账号', () => SECTIONS.games.addAccount(g), 'plain strong', { ariaLabel: `给${g.name}加账号` }),
    },
    links: {
        title: '友情链接', add: '添加链接',
        edit(l, { fill, drop, now } = {}) { edit(l ? '修改链接' : '添加链接', [{ ...NAME, hint: '涛子哥的直播间' }, { key: 'url', label: '网址', type: 'url', required: true, hint: 'https://live.bilibili.com/…' }], fill || l || {}, v => put('links', l, v, { drop }), now); },
        row: l => [h('div', {}, h('h3', {}, l.name), h('p', {}, l.url))],
    },
    story: {
        title: '起源故事', add: '添加一段', singles: { lead: '开头一句', footer: '结尾一句' },
        edit(s, { fill, drop, now } = {}) { edit(s ? '修改这一段' : '添加一段', [{ key: 'title', label: '小标题', required: true, max: 40 }, { key: 'text', label: '内容', type: 'area', rows: 8, required: true }], fill || s || {}, v => put('story', s, v, { drop }), now); },
        row: s => [h('div', {}, h('h3', {}, s.title), h('p', {}, clip(s.text, 90)))],
    },
    home: { title: '首页介绍', singles: { intro: '首页标题下面的一句话' } },
};

function editSingle(file, key, { fill, drop } = {}) {
    const text = SECTIONS[file].singles[key], now = view(file).data[key];
    edit(`修改${text}`, [{ key: 'text', label: text, type: 'area', rows: 3, required: true }], { text: fill ?? now }, v => change(stage(drop ? undo(ops, drop) : ops, { file, type: 'set', key, before: now, after: v.text.replace(/\s*\n\s*/g, ' ') })), drop && now);
}

function remove(file, item, name) {
    const before = ops;
    change(stage(ops, { file, type: 'remove', before: item }));
    const online = ops.find(op => op.type === 'remove' && op.file === file && !before.includes(op)), waits = online && sent?.kind === 'review' && sent.state !== 'closed' && sent.ops.some(op => op.type === 'add' && op.file === file && same(op.item, online.before));
    const left = file === 'members' ? view('games').data.items.reduce((n, g) => n + g.accounts.filter(a => a.member === name).length, 0) : 0;
    openSheet(`已删除“${name}”`, h('p', {}, waits ? '这一项还在等审批，点“发布”之后会从申请里去掉。' : online ? '点“发布”之后，官网上才会消失。' : '这一项还没发布过，已经直接删掉。'),
        online && !waits && photos(JSON.stringify(item)).length ? h('p', {}, '里面的照片也会从官网删掉，不过 GitHub 的历史记录里还留着旧版本。') : '', left ? h('p', {}, `${name} 名下还有 ${left} 个游戏账号没有删，需要的话去“游戏账号”里删。`) : '',
        h('footer', {}, ok('知道了'), button('撤销删除', () => { change(before); closeSheet(); })));
}

/* ---------- 页面 ---------- */

function noticeContent() {
    if (note) return [...note, button('知道了', () => { note = null; render(); })];
    if (from) return from.own ? ['上次的申请放回了待发布清单，改好之后重新发布，会替换原来的申请。', outside('查看申请', from.url)]
        : [`这是 ${from.login} 提交的申请。点“发布”能看到每一项改了什么，检查没问题再确认。`, outside('在 GitHub 上看', from.url), button('先不处理', setAside)];
    if (!sent) return null;
    const n = sent.ops.length;
    if (sent.kind === 'live') return [`刚发布的 ${n} 项改动正在更新到官网，一般一分钟左右。`];
    if (sent.state === 'closed') return [`上次提交的 ${n} 项改动，管理员没有采纳。`, outside('查看原因', sent.url), button('放回待发布清单', restore), button('不要了', forget)];
    const act = [outside('查看进度', sent.url), button('拿回来改', takeBack)];
    if (sent.state === 'conflict') return ['上次的申请和别人的改动撞上了，管理员没法直接合并。重新提交一次就好。', button('重新提交', () => openPublish()), ...act];
    return [`你提交的 ${n} 项改动正在等管理员审批，下面显示的是通过之后的样子。再有新改动，会加进同一个申请。`, ...act];
}

/** 没被采纳的改动：放回清单，或者不要了。之后又写的改动都留着 */
function restore() { const next = ops.reduce(stage, sent.ops); files = { ...sent.files, ...files }; sent = null; rebase(); change(next); }
function forget() { const old = sent.ops, next = ops.reduce(stage, old).filter(op => !old.some(o => same(o, op))); files = { ...sent.files, ...files }; sent = null; rebase(); change(next); }

/** 把等审批的申请放回待发布清单。以 GitHub 上的为准：里面可能有在别的设备上加的 */
async function takeBack() {
    const mine = sent; say('正在读取你的申请…');
    try {
        const found = await loadRequest(github(''), mine.login);
        if (sent !== mine) return;
        if (!found) return await checkRequest();
        const next = ops.reduce(stage, found.ops);
        files = { ...mine.files, ...found.files, ...files }; from = { ...found.from, own: true }; sent = null; rebase(); change(next);
    } catch (e) { render(); say(e.message, button('知道了', render)); }
}

/** 管理员先不处理别人的申请：只拿掉申请里的，自己另外写的留下 */
function setAside() {
    const theirs = from.ops, own = ops.filter(op => op.src === undefined);
    if (ops.some(op => op.src !== undefined && !same(op, theirs[op.src])) && !confirm('你在这个申请上改过的内容也会去掉，确定吗？')) return;
    from = null; change(own);
}

function render() {
    if (stopped || !texts.news) return;
    const focus = sheet.open ? null : spot(document.activeElement), told = noticeContent();
    notice.hidden = !told; notice.replaceChildren(...(told ? [h('p', {}, told[0]), h('div', {}, told.slice(1).filter(Boolean))] : []));
    tabs.replaceChildren(...Object.entries(SECTIONS).map(([name, s]) => { const n = ops.filter(op => op.file === name).length; return h('button', { type: 'button', ariaCurrent: name === tab ? 'page' : undefined, onclick: () => { tab = name; history.replaceState(null, '', '#' + name); render(); } }, s.title, n ? h('span', { className: 'count' }, `${n}`, h('span', { className: 'sr-only' }, ' 项未发布')) : ''); }));

    const s = SECTIONS[tab], { data } = view(tab), waiting = sent?.kind === 'review' && sent.state !== 'closed' ? sent.ops : [];
    const badge = test => ops.some(op => op.file === tab && test(op)) ? h('span', { className: 'badge' }, '未发布') : waiting.some(op => op.file === tab && test(op)) ? h('span', { className: 'badge' }, '等审批') : '';
    const singles = Object.entries(s.singles || {}).map(([key, text]) => h('li', { className: 'row' }, h('div', { className: 'what' }, h('div', {}, h('h3', {}, text, ' ', badge(op => op.key === key)), h('p', {}, data[key]))),
        h('div', { className: 'acts' }, button('修改', () => editSingle(tab, key), 'plain', { ariaLabel: '修改' + text }))));
    const rows = data.items.map(item => {
        const name = nameOf(tab, item); let what;
        try { what = s.row(item); } catch (e) { console.error(e); what = [h('div', {}, h('h3', {}, name))]; }   // 一项显示不出来，不能让整页打不开
        what[what.length - 1].querySelector('h3').append(' ', badge(op => same(op.item ?? op.after, item)));
        return h('li', { className: 'row' }, h('div', { className: 'what' }, what), h('div', { className: 'acts' }, s.more?.(item), button('修改', () => s.edit(item), 'plain', { ariaLabel: '修改' + name }), button('删除', () => remove(tab, item, name), 'plain', { ariaLabel: '删除' + name })));
    });
    panel.replaceChildren(...[s.add && button(s.add, () => s.edit(), 'button'), h('ul', { className: 'rows' }, singles, rows)].filter(Boolean));

    const back = from?.own && !ops.length;   // 拿回来的申请全部撤销了，等于撤回
    pending.hidden = !ops.length && !back;
    document.body.classList.toggle('has-pending', !pending.hidden);
    pending.querySelector('p').textContent = back ? '申请里的改动都撤销了' : `${ops.length} 项改动还没发布`;
    pending.querySelector('button').textContent = back ? '撤回申请' : '发布';
    refocus(focus);
}

/* ---------- 发布 ---------- */

function openPublish({ missed = [], token = '', message = '' } = {}) {
    const again = !ops.length && sent?.kind === 'review', shown = again ? sent.ops : ops;
    const lost = op => !again && (missed.some(m => same(m, op)) || view(op.file).missed.includes(op));
    const redo = op => {   // 对不上的草稿：打开最新的那一项，只换上这个人改过的部分
        tab = op.file; render();
        if (op.type === 'set') return editSingle(op.file, op.key, { fill: op.after, drop: op });
        const name = nameOf(op.file, op.before ?? op.item), hits = decode(op.file, texts[op.file]).items.filter(x => nameOf(op.file, x) === name), mine = op.after ?? op.item;
        const open = now => SECTIONS[op.file].edit(now, { drop: op, fill: !now || op.file === 'news' ? mine : onto(op.before ?? (op.file === 'games' ? { accounts: [] } : {}), mine, now), now: now && detail({ file: op.file, type: 'add', item: now }) });
        if (hits.length === 1 && op.file !== 'news') return open(hits[0]);   // 动态只有日期能对，同一天的不一定是原来那条，要让人选
        openSheet(hits.length ? '要改的是哪一条？' : `“${name}”找不到了`, h('p', {}, hits.length ? `“${name}”现在有这些。原来那条要是已经被删掉了，就当作新的一条加上去。` : '它已经被改名或删掉了。你写的内容可以当作新的一条加上去。'),
            h('div', { className: 'choices' }, hits.map(x => button(clip(op.file === 'news' ? plain(readNews(x).body) : detail({ file: op.file, type: 'add', item: x }), 60) || '（空）', () => open(x))), button('当作新的一条', () => open(), 'plain strong'), button('返回', () => openPublish({ missed }))));
    };
    const typed = () => sheet.querySelector('#token')?.value ?? '', checking = from && !from.own;   // 处理别人的申请：每一项都列出改了什么
    const list = h('ul', { className: 'changes' }, shown.map(op => h('li', { className: lost(op) ? 'lost' : checking ? 'check' : '' },
        h('div', {}, describe(op), lost(op) && h('small', {}, op.type === 'add' ? '已经有同名的了' : '原内容已被别人改过'), lost(op) ? detail(op) && h('p', { className: 'draft' }, detail(op)) : checking && h('div', { className: 'draft full' }, compare(op), photosIn([op]).map(p => imageSrc(p)).filter(Boolean).map(src => h('img', { src, alt: '这一项里的图片' })))),
        !again && h('div', { className: 'acts' }, lost(op) && op.type !== 'remove' && button('在最新内容上改', () => redo(op), 'plain strong', { ariaLabel: '在最新内容上改：' + describe(op) }),
            button(lost(op) ? '放弃' : '撤销', e => { if (e.detail > 1) return; const t = typed(); change(undo(ops, op)); ops.length ? openPublish({ missed, token: t }) : closeSheet(); }, 'plain', { ariaLabel: (lost(op) ? '放弃：' : '撤销：') + describe(op) })))));
    const error = h('p', { className: 'error', role: 'alert' }, message), progress = h('p', { className: 'faint', role: 'status' }), verb = !shown.length ? '撤回申请' : again ? '重新提交' : '发布', submit = h('button', { type: 'submit', className: 'button' }, verb);
    const input = h('input', { type: 'password', id: 'token', name: 'password', autocomplete: 'current-password', required: true, placeholder: 'ghp_…', spellcheck: false, value: token });
    const login = me ? h('p', {}, `用 ${me.login} 的身份${shown.length ? '发布' : '撤回'}。`, !shown.length ? '' : me.canPush ? '发布后大约一分钟生效。' : '这个账号不能直接改官网，发布后会交给管理员审批。', button('换个账号', () => { me = api = null; openPublish({ missed }); }))
        : h('div', { className: 'field' }, h('input', { type: 'text', name: 'username', autocomplete: 'username', value: 'LSG 官网管理', className: 'sr-only', tabIndex: -1, ariaHidden: 'true', readOnly: true }),
            h('label', { htmlFor: 'token' }, 'GitHub 令牌'), input,
            h('ol', { className: 'steps' }, h('li', {}, outside('打开 GitHub 生成令牌', TOKEN_URL), '，权限已经勾好，拉到最下面点 Generate token。'), h('li', {}, '复制那串 ghp_ 开头的字符，粘贴到上面。'), h('li', {}, '浏览器问要不要保存密码时选保存，下次会自动填好。')),
            h('p', { className: 'faint' }, '令牌相当于你的 GitHub 密码，只会发给 GitHub，不会存进官网，也不要发给别人。'));
    const lock = on => { locked = on; submit.disabled = on; sheet.querySelectorAll('button:not([type=submit])').forEach(b => { b.disabled = on; }); };
    const form = h('form', { async onsubmit(e) {
        e.preventDefault(); if (locked) return;
        error.textContent = ''; const typedToken = input.value.trim(); lock(true);
        try {
            if (!me) { progress.textContent = '正在登录 GitHub…'; const a = github(typedToken); me = await signIn(a); api = a; }
            const result = await publishing(() => publish(api, { ops, files, from, sent: sent?.kind === 'review' ? sent : null }, me, { step: s => { progress.textContent = s + '…'; } }).then(finish));
            lock(false); result();
        } catch (err) {
            lock(false); progress.textContent = '';
            if (!err.gone && (!err.message || err instanceof TypeError)) console.error(err);
            if (err.auth) me = api = null;
            if (err.missed) {   // 换成最新内容，标出对不上的几项
                Object.assign(live, err.latest);
                if (err.request) { files = { ...sent?.files, ...err.request.files, ...files }; ops = err.request.ops; from = { ...err.request.from, own: err.request.from.login === me.login }; sent = null; }
                rebase(); render(); save();
                return openPublish({ missed: err.missed, message: err.message });   // 令牌已经登录过，不用再填
            }
            if (err.sha && from) { from.sha = err.sha; save(); }
            if (err.gone) { lock(true); progress.textContent = '申请有变化，正在读取最新的内容…'; try { return await moved(err.gone); } finally { lock(false); } }
            if (err.auth && !form.contains(input)) return openPublish({ message: err.message });
            fail(error, err.message);
        }
    } }, list, login, error, progress, h('footer', {}, submit));
    openSheet(!shown.length ? '撤回申请' : `${verb} ${shown.length} 项改动`, form);
}

/** 记下提交结果，存好之后返回一个打开结果窗口的函数 */
async function finish(result) {
    const all = { ...sent?.files, ...files }, before = sent?.kind === 'live' ? sent.ops : [], merged = [...before, ...(sent?.earlier?.ops ?? []), ...(result.merged ?? [])], count = ops.length;
    ops = []; from = null; files = {}; note = null;
    const next = result.kind === 'live' ? [...before, ...result.ops] : result.ops;
    sent = result.kind === 'withdrawn' ? null : { kind: result.kind, state: 'open', ops: next, files: pick(all, photosIn(next)), at: Date.now(), url: result.url, number: result.number, sha: result.sha, login: me.login, earlier: result.kind === 'review' && merged.length ? { ops: merged, at: Date.now() } : undefined };
    rebase(); await save(true); render();
    if (result.kind === 'review') fetchLive(Object.keys(FILES), 'no-cache').then(render, () => {});   // 上一个申请可能刚合并，把已经上线的读进来
    return () => {
        if (result.kind === 'withdrawn') return openSheet('申请已经撤回', h('p', {}, '官网没有变化。'), h('footer', {}, ok('知道了')));
        if (result.kind === 'review') return openSheet('已经提交审批', h('p', {}, `${count || next.length} 项改动已经交给管理员，合并之后官网自动更新。`), h('footer', {}, outside('查看审批进度', result.url, 'button')));
        const state = h('p', { role: 'status' }, '官网正在更新，一般一分钟左右。可以关掉这个窗口，不影响发布。');
        openSheet('发布成功', state, h('footer', {}, h('a', { className: 'button', href: '../index.html' }, '去官网看看')));
        watch().then(done => { state.textContent = done ? '官网已经更新，现在打开就能看到。' : '已经提交成功，官网更新比平时慢，过几分钟再看。'; });
    };
}

/** 发布前发现申请已经变了：合并了、关闭了，或者又更新过 */
async function moved(gone) {
    const tell = (title, text, ...more) => openSheet(title, h('p', {}, text), h('footer', {}, ...more));
    if (!from) {   // 上次提交的那个申请没有被采纳，里面的内容去留要先定
        sent.state = 'closed'; rebase(); render(); save();
        return tell('上次的申请没有被采纳', `里面的 ${sent.ops.length} 项改动还留着。要放回清单，和这次的一起重新提交吗？`, button('放回清单', () => { restore(); openPublish(); }, 'button'), button('不要了', () => { forget(); ops.length ? openPublish() : closeSheet(); }));
    }
    const was = from, rest = beyond(was.ops, ops);
    if (gone === 'changed') {
        const found = await loadRequest(api, was.login).catch(() => null);
        if (!found) return tell('申请更新过了', '这个申请刚刚更新过，但是没读出来。过一会儿再点一次发布。', ok('知道了'));
        files = { ...files, ...found.files }; from = { ...found.from, own: was.own }; change(rest.reduce(stage, found.ops));
        return tell('申请更新过了', was.own ? '你在别的设备上又改过这个申请，已经一起读进来了。检查一下再发布。' : `${was.login} 刚刚更新了这个申请，已经换成最新的内容。重新检查一遍再发布。`, button('继续', () => openPublish(), 'button'));
    }
    from = null;
    if (gone === 'merged') {
        const done = [...(sent?.kind === 'live' ? sent.ops : []), ...was.ops];
        sent = { kind: 'live', ops: done, files: pick({ ...sent?.files, ...files }, photosIn(done)), at: Date.now() };
        await fetchLive(Object.keys(FILES), 'no-store').catch(rebase); settle(); change(rest);
        return tell('申请已经合并了', rest.length ? '原来的内容已经上线。清单里剩下的是你后来写的，检查一下再发布。' : '里面的改动已经上线，不用再发布。', rest.length ? button('继续', () => openPublish(), 'button') : ok('知道了'));
    }
    if (was.own) { change(bare(ops)); return tell('原来的申请已经关闭', ops.length ? '管理员关掉了那个申请。清单里的改动可以作为新的申请重新提交。' : '管理员已经关掉了那个申请，官网没有变化。', ops.length ? button('继续', () => openPublish(), 'button') : ok('知道了')); }
    change(bare(ops.filter(op => !was.ops.some(o => same(o, op)))));
    return tell('申请已经关闭', `${was.login} 的申请已经撤回或关闭，里面的改动没有发布。`, ok('知道了'));
}

/* ---------- 启动 ---------- */

const say = (text, ...more) => { notice.hidden = false; notice.replaceChildren(h('p', {}, text), h('div', {}, more)); };

/** 同时只让一个标签页编辑，免得两边的草稿互相盖掉 */
function alone() {
    if (!navigator.locks) return Promise.resolve();
    return new Promise(go => {
        const queue = new AbortController(), hold = () => { go(); return new Promise(() => {}); };
        const stop = () => {
            stopped = true; pending.hidden = true; tabs.replaceChildren(); panel.replaceChildren(); say('管理页已经转到另一个标签页。', button('在这里继续', () => location.reload()));
            if (locked) return;   // 正在发布：让它做完
            if (dirty) { dirty = false; sheet.querySelector('[type=submit]').disabled = true; fail(sheet.querySelector('.error'), '管理页已经转到另一个标签页，这里不能保存了。没保存的内容可以先复制出来。'); } else if (sheet.open) { leaving = true; sheet.close(); }
        };
        const busyTab = setTimeout(() => { panel.replaceChildren(); say('管理页已经在另一个标签页打开。关掉那一个，这里会自动继续。', button('改用这个标签页', () => { queue.abort(); navigator.locks.request('lsg-manage', { steal: true }, hold).catch(stop); })); }, 800);
        navigator.locks.request('lsg-manage', { signal: queue.signal }, () => { clearTimeout(busyTab); return hold(); }).catch(() => { if (!queue.signal.aborted) stop(); });
    });
}

/** 发布时另占一把锁：别的标签页接手之前，等这边发完并存好结果 */
const publishing = work => navigator.locks ? navigator.locks.request('lsg-publishing', work) : work();

/** 上次的申请现在怎么样了。读的是公开信息，不用令牌；连不上就当还在等 */
async function checkRequest(tries = 0) {
    const mine = sent, r = await github('')('GET', `/repos/${SITE.repo}/pulls/${mine.number}`).catch(() => null);
    if (locked || sent !== mine) return;
    if (!r?.ok) return render();
    const pr = r.data, latest = unpack(pr.body);
    if (pr.merged) {
        sent = { ...mine, kind: 'live', ops: latest ?? mine.ops, at: Math.max(mine.at, Date.parse(pr.merged_at) || 0) };
        await fetchLive(Object.keys(FILES), 'no-cache').catch(rebase); settle();
    } else {
        mine.state = pr.state === 'closed' ? 'closed' : pr.mergeable === false ? 'conflict' : 'open';
        if (pr.state === 'open') {
            if (latest) mine.ops = latest;   // 可能在别的设备上又加过
            mine.sha = pr.head.sha;
            if (photosIn(mine.ops).some(p => !mine.files[p])) loadRequest(github(''), mine.login).then(found => { if (found && sent === mine) { mine.files = { ...found.files, ...mine.files }; render(); save(); } }, () => {});
            if (pr.mergeable === null && tries < 3) setTimeout(() => { if (sent === mine && !stopped) checkRequest(tries + 1); }, 3000);   // GitHub 还在算能不能合并
        }
        rebase();
    }
    render(); save();
}
/** 已经生效的记录清掉，刚发布的继续盯着 */
function settle() {
    if (sent?.kind !== 'live') return;
    if (settled() || Date.now() - sent.at > LATE) { sent = null; rebase(); } else watch();
}

/** 管理员从申请里的链接打开：#review=提交人 */
async function review(login) {
    history.replaceState(null, '', location.pathname);
    const untouched = from && !from.own && same(ops, from.ops);   // 清单里只有上次打开、还没动过的申请，直接换掉
    if (ops.length && !untouched) { note = [`你还有 ${ops.length} 项改动没发布，先发布或撤销，再打开 ${login} 的申请。`, from && !from.own && button('先不处理上一个申请', () => { note = null; setAside(); })]; return; }
    say(`正在读取 ${login} 的申请…`);
    try {
        const found = await loadRequest(github(''), login);
        if (untouched) { ops = []; files = {}; from = null; }
        if (!found) note = [`没有找到 ${login} 正在等审批的申请，可能已经处理完了。`];
        else { ({ ops, files, from } = found); tab = ops[0]?.file || tab; }
        await save();
    } catch (e) { note = [e.message, e.url && outside('去 GitHub 查看', e.url)]; }
}

pending.querySelector('button').addEventListener('click', () => openPublish());
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   // Safari 后退回来时，页面还在但锁已经丢了
let checked = Date.now();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !stopped && !locked && !sheet.open && sent?.kind === 'review' && Date.now() - checked > 60e3) { checked = Date.now(); checkRequest(); } });
addEventListener('hashchange', () => { const name = location.hash.slice(1); if (name.startsWith('review=')) location.reload(); else if (Object.hasOwn(SECTIONS, name)) { tab = name; render(); } });

async function start() {
    if (window.top !== window.self) return panel.replaceChildren(h('p', { className: 'news-status' }, '为了安全，管理页不能嵌在别的网页里，请直接打开。'));
    await alone();
    await publishing(() => {});   // 另一个标签页正在发布的话，等它做完
    notice.hidden = true;
    const hash = location.hash.slice(1), login = hash.match(/^review=([\w-]+)$/)?.[1];
    if (Object.hasOwn(SECTIONS, hash)) tab = hash;
    try {
        await fetchLive(Object.keys(FILES), 'no-cache');
        try { const state = await store('readonly', s => s.get('state')); if (state) ({ ops, files, from, sent } = state); } catch { saved = false; }
        rebase(); settle();
        if (login) await review(login);
        render();
        if (sent?.kind === 'review') checkRequest();
    } catch (e) {
        console.error(e); panel.replaceChildren(h('p', { className: 'news-status' }, '内容没有加载出来，刷新一下试试。'));
    }
}
start();

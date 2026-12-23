// 成员、游戏账号、起源故事、友情链接：读 data/ 里的数据，填进带 data-fill 的位置
import { safeUrl, initial } from './content.js?v=20261222e';

const root = new URL('../', import.meta.url);

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== '') k in el ? el[k] = v : el.setAttribute(k, v);
    el.append(...children.flat().filter(x => x !== undefined && x !== null && x !== ''));
    return el;
}
const en = text => text && h('span', { className: 'en', lang: 'en' }, text);
const outside = (url, ...children) => h('a', { href: url, target: '_blank', rel: 'noreferrer' }, ...children);

const RENDER = {
    members: list => !list.length ? h('p', { className: 'news-status' }, '还没有成员。') : list.map(m => h('article', { className: 'member-card' },
        h('div', { className: 'member-avatar', 'aria-hidden': 'true' }, m.avatar ? h('img', { src: new URL(m.avatar, root).href, alt: '' }) : initial(m.name)),
        h('div', { className: 'member-info' },
            h('h2', {}, safeUrl(m.link) ? outside(m.link, m.name) : m.name), en('LSG Member'), m.bio && h('p', {}, m.bio)))),

    games(list) {
        const title = (g, tag) => h('div', { className: 'game-title' }, h(tag, {}, g.name), en(g.en), g.kind && h('span', { className: 'kind', lang: 'en' }, g.kind));
        const cell = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v || '—'));
        const used = list.filter(g => g.accounts.length), empty = list.filter(g => !g.accounts.length);
        const all = used.flatMap(g => g.accounts), who = [...new Set(all.map(a => a.member))];
        const stat = (label, value, cls) => h('div', {}, en(label), h('strong', { className: cls }, value));
        return [
            h('section', { className: 'games-summary', 'aria-label': '游戏账号概览' }, stat('Games', String(list.length)), stat('Accounts', String(all.length)),
                who.length === 1 ? stat('Member', who[0], 'member-name') : stat('Members', String(who.length))),
            ...used.map(g => h('article', { className: 'game-row' }, title(g, 'h2'), h('div', { className: 'account-table' },
                g.accounts.map(a => h('dl', { className: 'account-row' }, cell('战队成员', a.member), cell('大区', a.region), cell('ID', a.id)))))),
            empty.length ? h('ul', { className: 'games-empty', 'aria-label': '暂无账号的游戏' }, empty.map(g => h('li', {}, title(g, 'h3'), h('span', { className: 'none' }, '暂无')))) : '',
        ];
    },

    links(list) {
        const ok = list.filter(l => safeUrl(l.url));
        return ok.length ? ok.map(l => h('li', {}, outside(l.url, l.name))) : h('li', { className: 'news-status' }, '还没有链接。');
    },

    story: s => [
        ...s.sections.map((x, i) => h('section', { className: 'story-card' }, h('span', { className: 'story-index', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
            h('div', { className: 'story-content' }, h('h2', {}, x.title), x.text.split(/\n+/).filter(t => t.trim()).map(t => h('p', {}, t))))),
        s.footer && h('p', { className: 'story-footer' }, s.footer),
    ],
    lead: s => s.lead,
};

const load = {};
for (const el of document.querySelectorAll('[data-fill]')) {
    const name = el.dataset.fill, file = name === 'lead' ? 'story' : name;
    load[file] ??= fetch(new URL(`data/${file}.json`, root), { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    load[file].then(data => el.replaceChildren(...[RENDER[name](data)].flat().filter(Boolean)))
        .catch(error => { console.error(file + ' 加载失败', error); if (name !== 'lead') el.replaceChildren(h(el.tagName === 'UL' ? 'li' : 'p', { className: 'news-status' }, '内容没有加载出来，刷新一下试试。')); });
}

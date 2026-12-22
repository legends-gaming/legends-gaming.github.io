// 读取 news.md，排成按年份分组的时间线。以后更新动态只需要改 news.md，或者用管理页
import { decode, readNews } from './content.js?v=20261222e';
import { newsNodes } from './news-view.js?v=20261222e';

const VISIBLE = 6;
const root = document.getElementById('news-list');

function renderEntry(entry) {
    const item = document.createElement('li'), time = document.createElement('time'), body = document.createElement('div');
    item.className = 'entry';
    if (entry.year) {
        time.className = entry.day ? 'en' : '';
        time.textContent = entry.day ? `${entry.month}.${entry.day}` : `${+entry.month} 月`;
        time.dateTime = [entry.year, entry.month, entry.day].filter(Boolean).join('-');
    } else time.textContent = entry.title;

    body.className = 'entry-body';
    body.append(newsNodes(entry.body, { title: entry.title }));
    item.append(time, body);
    return item;
}

function render(entries) {
    const years = [];
    const items = entries.map(entry => {
        let group = years[years.length - 1];
        if (!group || group.year !== entry.year) {
            group = { year: entry.year, section: document.createElement('section'), list: document.createElement('ol') };
            group.section.className = 'year';
            const mark = document.createElement('h3');
            mark.className = 'year-mark en';
            mark.textContent = entry.year;
            group.section.append(mark, group.list);
            years.push(group);
        }
        const item = renderEntry(entry);
        group.list.append(item);
        return item;
    });
    root.replaceChildren(...years.map(group => group.section));
    if (items.length <= VISIBLE) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button quiet';
    button.setAttribute('aria-controls', root.id);
    const toggle = all => {
        items.forEach((item, i) => { item.hidden = !all && i >= VISIBLE; });
        years.forEach(group => { group.section.hidden = !group.list.querySelector('.entry:not([hidden])'); });
        button.setAttribute('aria-expanded', String(all));
        button.textContent = all ? '收起' : `展开全部 ${items.length} 条动态`;
    };
    button.addEventListener('click', () => {
        const all = button.getAttribute('aria-expanded') !== 'true';
        toggle(all);
        if (!all) document.getElementById('news').scrollIntoView();
    });
    toggle(false);
    root.after(button);
}

fetch('news.md', { cache: 'no-cache' }).then(response => {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.text();
}).then(text => {
    render(decode('news', text).items.map(readNews));
    // 带 #news 打开时，内容加载前页面不够长，滚不到位，这里补一次
    if (location.hash === '#news') document.getElementById('news').scrollIntoView();
}).catch(error => {
    console.error('news.md 加载失败', error);
    root.innerHTML = '<p class="news-status">动态没有加载出来，刷新一下试试，或者<a href="news.md">直接看原文</a>。</p>';
});

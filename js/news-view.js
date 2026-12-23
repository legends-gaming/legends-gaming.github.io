// 把一条动态的 Markdown 变成页面内容。首页和管理页的预览共用，两边看到的一样
import { markdown } from './content.js?v=20261222e';

/* 动态里可以直接写 HTML，但只留下排版用得到的标签和属性。脚本、内嵌网页、跳转一律去掉：
   管理页和首页在同一个网址下，这里放进一段脚本就能偷到管理员的令牌 */
const KEEP = new Map(Object.entries({
    A: ['href'], IMG: ['src', 'alt'], P: [], DIV: [], SPAN: [], BR: [], HR: [], UL: [], OL: [], LI: [], H4: [], H5: [], H6: [], STRONG: [], B: [], EM: [], I: [], DEL: [], S: [], U: [], SMALL: [], CODE: [],
    BLOCKQUOTE: [], FIGURE: [], FIGCAPTION: [], TABLE: [], THEAD: [], TBODY: [], TR: [], TD: [], TH: [], VIDEO: ['src', 'poster', 'controls'],
}));
const DROP = /^(script|style|iframe|object|embed|noscript|template|svg|math|title|textarea|select|xmp|plaintext)$/i;
const web = url => { try { return /^https?:$/.test(new URL(url, document.baseURI).protocol); } catch { return false; } };

/** src 可以换掉图片地址，管理页用它显示还没上传的图片 */
export function newsNodes(source, { title = '', src = path => path } = {}) {
    const { content } = Object.assign(document.createElement('template'), { innerHTML: markdown(source) });   // template 里的内容不会运行，清理完才放进页面
    for (const el of [...content.querySelectorAll('*')]) {
        const keep = KEEP.get(el.tagName);
        if (!keep) { DROP.test(el.tagName) ? el.remove() : el.replaceWith(...el.childNodes); continue; }   // 不认识的排版标签只去掉标签，留下文字；里面的内容同样会过一遍
        for (const { name, value } of [...el.attributes]) if (!keep.includes(name) || (name !== 'alt' && !web(value))) el.removeAttribute(name);
    }
    for (const img of content.querySelectorAll('img')) {
        const url = img.hasAttribute('src') && src(img.getAttribute('src'));
        if (!url) { img.remove(); continue; }
        img.loading = 'lazy';
        img.decoding = 'async';
        img.setAttribute('src', url);
        if (!img.alt || /\.(png|jpe?g|gif|webp)$/i.test(img.alt)) img.alt = title + ' 动态配图';
    }
    for (const a of content.querySelectorAll('a[href^="http"]')) { a.target = '_blank'; a.rel = 'noreferrer'; }
    for (const p of content.querySelectorAll('p')) if (!p.textContent.trim() && !p.querySelector('img')) p.remove();
    return content;
}

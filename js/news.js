/* 读取 news.md，排成按年份分组的时间线。以后更新动态只需要改 news.md。 */
(function () {
    "use strict";

    var VISIBLE = 6;
    var root = document.getElementById("news-list");
    if (!root) return;

    function inline(text) {
        return text
            .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">')
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
            .replace(/`([^`]+)`/g, "<code>$1</code>")
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/~~(.+?)~~/g, "<del>$1</del>");
    }

    // 只实现 news.md 用得到的写法：列表、引用、小标题、段落，以及直接写的 HTML
    function markdown(source) {
        var lines = source.replace(/(<\/?br\s*\/?>[ \t]*)+$/gm, "").split("\n");
        var html = [];
        var i = 0;

        function take(pattern) {
            var block = [];
            while (i < lines.length && pattern.test(lines[i])) block.push(lines[i++].replace(pattern, ""));
            return block;
        }

        function list(tag, pattern) {
            var items = take(pattern).map(function (item) { return "<li>" + inline(item) + "</li>"; });
            html.push("<" + tag + ">" + items.join("") + "</" + tag + ">");
        }

        var BULLET = /^\s*[*+-]\s+/;
        var NUMBER = /^\s*\d+\.\s+/;
        var QUOTE = /^\s*>\s?/;
        var HEADING = /^#{3,6}\s+/;
        var TAG = /^\s*<\/?(p|div|img|figure|video|iframe|table|ul|ol)\b/i;

        while (i < lines.length) {
            var line = lines[i];
            if (!line.trim()) i++;
            else if (BULLET.test(line)) list("ul", BULLET);
            else if (NUMBER.test(line)) list("ol", NUMBER);
            else if (QUOTE.test(line)) html.push("<blockquote>" + markdown(take(QUOTE).join("\n")) + "</blockquote>");
            else if (HEADING.test(line)) html.push("<h4>" + inline(lines[i++].replace(HEADING, "")) + "</h4>");
            else if (TAG.test(line)) {
                var raw = [];
                while (i < lines.length && lines[i].trim()) raw.push(lines[i++]);
                html.push(raw.join("\n"));
            } else {
                var text = [];
                while (i < lines.length && lines[i].trim() && ![BULLET, QUOTE, HEADING, TAG].some(function (p) { return p.test(lines[i]); })) {
                    text.push(inline(lines[i++]));
                }
                html.push("<p>" + text.join("<br>") + "</p>");
            }
        }
        return html.join("\n");
    }

    function parse(source) {
        return source.replace(/\r\n?/g, "\n").split(/^##\s+/m).slice(1).map(function (chunk) {
            var end = chunk.indexOf("\n");
            var title = (end < 0 ? chunk : chunk.slice(0, end)).trim().replace(/[:：]$/, "");
            var date = title.match(/^(\d{4})\s*[.年\/-]\s*(\d{1,2})(?:\s*[.月\/-]\s*(\d{1,2}))?/);
            return { title: title, date: date, body: end < 0 ? "" : chunk.slice(end + 1) };
        });
    }

    function pad(n) { return ("0" + n).slice(-2); }

    function renderEntry(entry) {
        var item = document.createElement("li");
        item.className = "entry";

        var time = document.createElement("time");
        if (entry.date) {
            var month = pad(entry.date[2]);
            var day = entry.date[3] && pad(entry.date[3]);
            time.className = day ? "en" : "";
            time.textContent = day ? month + "." + day : Number(month) + " 月";
            time.dateTime = entry.date[1] + "-" + month + (day ? "-" + day : "");
        } else {
            time.textContent = entry.title;
        }

        var body = document.createElement("div");
        body.className = "entry-body";
        body.innerHTML = markdown(entry.body);

        body.querySelectorAll("img").forEach(function (img) {
            img.removeAttribute("width");
            img.loading = "lazy";
            img.decoding = "async";
            if (!img.alt || /\.(png|jpe?g|gif|webp)$/i.test(img.alt)) img.alt = entry.title + " 动态配图";
        });
        body.querySelectorAll("a[href^='http']").forEach(function (a) {
            a.target = "_blank";
            a.rel = "noreferrer";
        });
        body.querySelectorAll("p").forEach(function (p) {
            if (!p.textContent.trim() && !p.querySelector("img")) p.remove();
        });
        body.querySelectorAll("[style]").forEach(function (el) { el.removeAttribute("style"); });

        item.append(time, body);
        return item;
    }

    function render(entries) {
        var years = [];
        var items = entries.map(function (entry) {
            var year = entry.date ? entry.date[1] : "";
            var group = years[years.length - 1];
            if (!group || group.year !== year) {
                group = { year: year, section: document.createElement("section"), list: document.createElement("ol") };
                group.section.className = "year";
                var mark = document.createElement("h3");
                mark.className = "year-mark en";
                mark.textContent = year;
                group.section.append(mark, group.list);
                years.push(group);
            }
            var item = renderEntry(entry);
            group.list.append(item);
            return item;
        });

        function show(all) {
            items.forEach(function (item, i) { item.hidden = !all && i >= VISIBLE; });
            years.forEach(function (group) { group.section.hidden = !group.list.querySelector(".entry:not([hidden])"); });
        }

        root.replaceChildren.apply(root, years.map(function (group) { return group.section; }));

        if (items.length > VISIBLE) {
            var button = document.createElement("button");
            button.type = "button";
            button.className = "button quiet";
            button.setAttribute("aria-controls", root.id);
            var toggle = function (all) {
                show(all);
                button.setAttribute("aria-expanded", String(all));
                button.textContent = all ? "收起" : "展开全部 " + items.length + " 条动态";
            };
            button.addEventListener("click", function () {
                var all = button.getAttribute("aria-expanded") !== "true";
                toggle(all);
                if (!all) document.getElementById("news").scrollIntoView();
            });
            toggle(false);
            root.after(button);
        }
    }

    fetch("news.md", { cache: "no-cache" })
        .then(function (response) {
            if (!response.ok) throw new Error("HTTP " + response.status);
            return response.text();
        })
        .then(function (source) {
            render(parse(source));
            // 带 #news 打开时，内容加载前页面不够长，滚不到位，这里补一次
            if (location.hash === "#news") document.getElementById("news").scrollIntoView();
        })
        .catch(function (error) {
            console.error("news.md 加载失败", error);
            root.innerHTML = '<p class="news-status">动态没有加载出来，刷新一下试试，或者<a href="news.md">直接看原文</a>。</p>';
        });
})();

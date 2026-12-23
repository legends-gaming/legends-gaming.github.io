// 把管理页的改动提交到 GitHub。有写权限：直接提交到官网分支；没有：推到自己的副本，再提合并申请等管理员审批
import { FILES, decode, encode, apply, describe, compare, stage, number, bare, same, touched, photos, photosIn, pack, unpack } from './content.js?v=20261222e';

export const SITE = { repo: 'legends-gaming/legends-gaming.github.io', branch: 'master', url: 'https://legends-gaming.github.io/' };
const DRAFT = 'site-update';   // 审批用的分支名。每人同时只有一个申请，新改动加进同一个

export class PublishError extends Error { constructor(message, more = {}) { super(message); Object.assign(this, more); } }

const wait = ms => new Promise(r => setTimeout(r, ms));

/** GitHub 接口：api(方法, 路径, 内容) -> { ok, status, data, scopes }。不带令牌只能读公开内容 */
export const github = token => async (method, path, body) => {
    const again = method !== 'POST' || !path.endsWith('/pulls');   // 除了新建申请，重做一遍都没有副作用，掉线时自动再试
    let res;
    for (let tries = 0; !res; tries++) try {
        res = await fetch('https://api.github.com' + path, { method, cache: 'no-store', signal: AbortSignal.timeout(method === 'GET' ? 15000 : 120000), headers: { accept: 'application/vnd.github+json', ...(token && { authorization: 'Bearer ' + token }), 'x-github-api-version': '2022-11-28' }, body: body && JSON.stringify(body) });
    } catch {
        if (!again || tries > 2) throw new PublishError('连不上 GitHub，检查一下网络再试。', { offline: true });
        await wait(1000 * (tries + 1));
    }
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => null), scopes: res.headers.get('x-oauth-scopes') };
};

function explain({ status, data }, doing) {
    const why = data?.message || '';
    if (status === 401) return new PublishError('GitHub 不认这个令牌，可能是复制漏了，或者已经过期。重新生成一个再试。', { auth: true });
    if (status === 403 && /rate limit/i.test(why)) return new PublishError('操作太频繁，GitHub 暂时不响应了，过几分钟再试。');
    if (status === 403 && /personal access token/i.test(why)) return new PublishError('战队的 GitHub 组织不允许用这种令牌，要请管理员在组织设置里放开。', { auth: true });
    if (status === 403 || status === 404) return new PublishError(`令牌的权限不够，${doing}没有成功。生成时要勾上 public_repo。`, { auth: true });
    return new PublishError(`${doing}没有成功（GitHub 返回 ${status}${why ? '：' + why : ''}）。`);
}
async function must(promise, doing) { const r = await promise; if (!r.ok) throw explain(r, doing); return r.data; }

/** 认人：返回 { login, id, canPush } */
export async function signIn(api, site = SITE) {
    const me = await api('GET', '/user');
    if (!me.ok) throw explain(me, '登录');
    if (me.scopes && !me.scopes.split(/\s*,\s*/).some(s => s === 'public_repo' || s === 'repo')) throw new PublishError('这个令牌没有勾上 public_repo 权限，重新生成一个再试。', { auth: true });
    const repo = await must(api('GET', `/repos/${site.repo}`), '读取官网仓库');
    return { login: me.data.login, id: me.data.id, canPush: !!repo.permissions?.push };
}

const bytes = base64 => Uint8Array.from(atob(base64.replace(/\s/g, '')), c => c.charCodeAt(0));
const plainPath = p => { try { return decodeURIComponent(p); } catch { return p; } };
const at = (repo, path, ref) => `/repos/${repo}/contents/${path.split('/').map(p => encodeURIComponent(plainPath(p))).join('/')}?ref=${ref}`;

async function read(api, repo, ref, path) {
    const file = await api('GET', at(repo, path, ref));
    if (file.status === 404) throw new PublishError(`官网仓库里找不到 ${path}，可能被移走了。`);
    if (!file.ok) throw explain(file, `读取 ${path}`);
    return new TextDecoder().decode(bytes(file.data.content));
}

/** 在官网的 base 版本上做这些改动，在 repo 里生成新提交，返回 { sha, texts }；官网已经是这个样子时没有 sha */
async function commit(api, { site, repo, base, ops, files, theirs, me, message, parents = [base] }) {
    const names = touched(ops), extra = names.some(n => n === 'news' || n === 'members') ? ['news', 'members'] : [];
    const old = Object.fromEntries(await Promise.all([...new Set([...names, ...extra])].map(async n => [n, await read(api, site.repo, base, FILES[n])])));
    const texts = {}, missed = [];
    for (const name of names) { const r = apply(name, decode(name, old[name]), ops); missed.push(...r.missed); texts[name] = encode(name, r.data, old[name]); }
    if (missed.length) throw new PublishError('标红的内容在你编辑期间被别人改过。看一下最新的内容，再决定重新改还是放弃。', { missed, latest: old });

    const tree = names.filter(n => texts[n] !== old[n]).map(n => ({ path: FILES[n], mode: '100644', type: 'blob', content: texts[n] }));
    if (!tree.length) return { texts };
    const now = JSON.stringify(extra.map(n => texts[n] ?? old[n])), was = JSON.stringify(extra.map(n => old[n]));
    const add = async path => {
        const there = await api('GET', at(site.repo, path, base));   // 新图片的名字是随机的，已经有的一定不用再传，更不能让别人的申请换掉它
        if (there.ok) return;
        if (there.status !== 404) throw explain(there, '检查图片');
        const own = files[path];
        if (own) return tree.push({ path, mode: '100644', type: 'blob', sha: (await must(api('POST', `/repos/${repo}/git/blobs`, { content: own.base64, encoding: 'base64' }), '上传图片')).sha });
        const sent = theirs && await api('GET', at(theirs.repo, path, theirs.sha));   // 上次申请里已经传过的图片，直接用
        if (sent?.ok) tree.push({ path, mode: '100644', type: 'blob', sha: sent.data.sha });
        else if (!was.includes(path)) throw new PublishError('有一张图片找不到了。打开提到它的那一项，重新加一次图片再发布。');
    };
    for (const path of photosIn(ops)) if (now.includes(path)) await add(path);
    // 哪里都不再用到的照片一起删掉，免得删了动态、照片还能打开
    for (const path of photos(extra.map(n => old[n]).join('\n'))) if (!now.includes(path) && (await api('GET', at(site.repo, path, base))).ok) tree.push({ path: plainPath(path), mode: '100644', type: 'blob', sha: null });

    const top = await must(api('GET', `/repos/${site.repo}/git/commits/${base}`), '读取官网版本');
    const made = await must(api('POST', `/repos/${repo}/git/trees`, { base_tree: top.tree.sha, tree }), '保存内容');
    const who = { name: me.login, email: `${me.id}+${me.login}@users.noreply.github.com` };   // 匿名邮箱，不把个人邮箱写进公开记录
    const save = parents => api('POST', `/repos/${repo}/git/commits`, { message, tree: made.sha, parents, author: who, committer: who });
    let done = await save(parents);
    if (!done.ok && parents.length > 1) done = await save([base]);
    return { sha: (await must(done, '保存内容')).sha, texts };
}

const calm = s => s.replace(/@/g, '@\u200b');   // 内容里的 @ 不要变成 GitHub 上的提醒
const summary = ops => calm(ops.length === 1 ? describe(ops[0]) : `${describe(ops[0])} 等 ${ops.length} 项`);
const report = (ops, login) => `在官网的管理页提交，合并后自动上线。

\`\`\`\`text
${ops.map(op => `■ ${describe(op)}${compare(op) ? '\n' + compare(op) : ''}`).join('\n\n').replace(/`{3,}/g, "'''")}
\`\`\`\`

GitHub 提示有冲突、不能合并时，管理员可以[在管理页里打开这个申请](${SITE.url}page/manage.html#review=${login})，检查后直接发布。`;

const openRequest = async (api, login, site) => (await must(api('GET', `/repos/${site.repo}/pulls?state=open&base=${site.branch}&head=${login}:${DRAFT}`), '查看审批'))[0];

/** 取出某人正在等审批的申请：{ from, ops, files }，没有返回 null */
export async function loadRequest(api, login, site = SITE) {
    const pr = await openRequest(api, login, site);
    if (!pr) return null;
    const stored = unpack(pr.body), files = {};
    if (!stored) throw new PublishError('这个申请不是在管理页提交的，或者内容被改过，要到 GitHub 上处理。', { url: pr.html_url });
    if (!pr.head.repo) throw new PublishError('提交人的副本已经删掉了，这个申请要到 GitHub 上处理。', { url: pr.html_url });
    const ops = number(stored);
    for (const path of photosIn(ops)) {
        const file = await api('GET', at(pr.head.repo.full_name, path, pr.head.sha));
        if (file.status === 404) continue;
        if (!file.ok) throw explain(file, '读取图片');
        const base64 = (file.data.content || (await must(api('GET', `/repos/${pr.head.repo.full_name}/git/blobs/${file.data.sha}`), '读取图片')).content).replace(/\s/g, '');
        files[path] = { path, base64, type: path.endsWith('.gif') ? 'image/gif' : 'image/jpeg' };
    }
    return { ops, files, from: { number: pr.number, url: pr.html_url, login: pr.user.login, sha: pr.head.sha, ops } };
}

/** 发布。
    from：草稿是从哪个申请里取出来的；sent：这台设备上次提交、还在等审批的申请
    返回 { kind: 'live' | 'review' | 'withdrawn', ops: 这次提交的全部改动, merged: 上次的申请里已经合并的改动, url, number, sha }
    申请在这期间变了就抛出 gone：merged 已经合并、closed 已经关闭、changed 内容更新过 */
export async function publish(api, { ops, files = {}, from = null, sent = null }, me, { site = SITE, step = () => {}, pause = wait } = {}) {
    const head = async () => (await must(api('GET', `/repos/${site.repo}/git/ref/heads/${site.branch}`), '读取官网版本')).object.sha;
    const add = (list, more) => more.filter(op => !list.some(x => same(x, op))).reduce(stage, list);
    const look = async n => { const pr = await must(api('GET', `/repos/${site.repo}/pulls/${n}`), '查看审批'); return { pr, state: pr.merged ? 'merged' : pr.state }; };

    let merged = [], joined = false;
    if (from && !me.canPush && from.login !== me.login) throw new PublishError('这是别人提交的申请，只有能直接改官网的管理员才能发布。');
    if (from) {
        const { pr, state } = await look(from.number);
        if (state !== 'open') throw new PublishError('', { gone: state });
        if (pr.head.sha !== from.sha) throw new PublishError('', { gone: 'changed' });
    } else if (sent) {
        const { state } = await look(sent.number);
        if (state === 'closed') throw new PublishError('', { gone: 'closed' });
        if (state === 'merged') { if (!ops.length) return { kind: 'live', ops: sent.ops }; merged = sent.ops; }
        else if (me.canPush) {   // 刚拿到写权限，之前的申请还开着：一起发布
            const last = await loadRequest(api, sent.login ?? me.login, site);
            if (last) { ops = add(last.ops, ops); files = { ...last.files, ...files }; from = last.from; joined = true; }
        }
    }

    if (from?.login === me.login && !ops.length) {   // 拿回来之后全部撤销了
        await must(api('PATCH', `/repos/${site.repo}/pulls/${from.number}`, { state: 'closed' }), '撤回申请');
        return { kind: 'withdrawn', ops };
    }
    if (me.canPush) {
        for (let tries = 0; ops.length; tries++) {
            step('正在保存内容');
            const base = await head(), message = `更新官网：${summary(ops)}\n\n${ops.map(op => '- ' + calm(describe(op))).join('\n')}${from ? `\n\n来自申请 #${from.number}` : ''}`;
            // 把申请的提交也算作来源，GitHub 会自动把申请标成已合并
            const { sha } = await commit(api, { site, repo: site.repo, base, ops, files, me, message, parents: from ? [base, from.sha] : [base] })
                .catch(e => { if (e.missed && joined) e.request = { ops, files, from }; throw e; });
            if (!sha) break;
            step('正在发布');
            const moved = await api('PATCH', `/repos/${site.repo}/git/refs/heads/${site.branch}`, { sha, force: false });
            if (moved.ok) break;
            if (![409, 422].includes(moved.status) || tries > 2) throw explain(moved, '发布');   // 刚好有人同时发布：在最新版本上重做一遍
            await pause(800);
        }
        return { kind: 'live', ops: bare(ops) };
    }

    if (!from && !sent && !ops.length) throw new PublishError('没有要发布的改动。');
    step('正在准备你的副本');
    const fork = (await must(api('POST', `/repos/${site.repo}/forks`, { default_branch_only: true }), '创建副本')).full_name;
    for (let i = 0; !(await api('GET', `/repos/${fork}/git/ref/heads/${site.branch}`)).ok; i++) { if (i > 20) throw new PublishError('GitHub 还在创建你的副本，过一分钟再点一次发布。'); await pause(1500); }
    await api('POST', `/repos/${fork}/merge-upstream`, { branch: site.branch });   // 副本可能落后很久，先跟官网同步；失败也不影响下面

    const pr = await openRequest(api, me.login, site), stored = !pr || from ? [] : unpack(pr.body) ?? (sent?.number === pr.number ? sent.ops : null);
    if (!stored) throw new PublishError('你上次的申请还没审批，里面的内容也读不出来。等管理员处理完那一个，再提交这次的。', { url: pr.html_url });
    const before = number(stored), all = add(before, ops);
    if (!all.length) throw new PublishError('没有要发布的改动。');

    // 不管有没有旧申请，都在官网最新版本上把全部改动重做一遍，这样别人的申请先合并了也不会冲突
    step('正在保存内容');
    let made;
    try {
        made = await commit(api, { site, repo: fork, base: await head(), ops: all, files: { ...sent?.files, ...files }, theirs: pr && { repo: fork, sha: pr.head.sha }, me, message: `更新官网：${summary(all)}\n\n${all.map(op => '- ' + calm(describe(op))).join('\n')}` });
    } catch (e) {
        if (e.missed && before.length) e.request = { ops: all, from: { number: pr.number, url: pr.html_url, login: me.login, sha: pr.head.sha, ops: before } };   // 旧申请里的改动也要拿出来一起处理
        throw e;
    }
    if (!made.sha) return { kind: 'live', ops: bare(all) };
    step('正在提交审批');
    const moved = await api('PATCH', `/repos/${fork}/git/refs/heads/${DRAFT}`, { sha: made.sha, force: true });
    if (!moved.ok) await must(api('POST', `/repos/${fork}/git/refs`, { ref: 'refs/heads/' + DRAFT, sha: made.sha }), '提交审批');
    const title = `更新官网：${summary(all)}`, hidden = '\n\n' + pack(all), room = 60000 - hidden.length;
    const body = report(all, me.login).slice(0, Math.max(room, 1000)) + (room > 0 ? hidden : '');   // 申请的说明最长 65536 字
    const create = async () => {
        try { return await must(api('POST', `/repos/${site.repo}/pulls`, { title, head: `${me.login}:${DRAFT}`, base: site.branch, body }), '提交审批'); }
        catch (e) { const made = e.offline && await openRequest(api, me.login, site).catch(() => null); if (made) return made; throw e; }   // 其实已经建好、只是没收到回复
    };
    const saved = await (pr ? must(api('PATCH', `/repos/${site.repo}/pulls/${pr.number}`, { title, body }), '提交审批') : create())
        .catch(e => { e.sha = made.sha; throw e; });   // 内容已经换上去了，只差说明：告诉页面，再点一次发布时才不会当成别人改的
    return { kind: 'review', ops: bare(all), merged, url: saved.html_url, number: saved.number, sha: made.sha };
}

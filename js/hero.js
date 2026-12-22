// 首屏镜头「从缝里出来」：镜头沿 L 和 G 之间的缝倒飞，退到远处才看清是队标，一道光沿缝劈下把它点亮；往下滚时队标沉到卡片后面
import { createMark, world } from './mark3d.js?v=20261222d';

const hero = document.querySelector('.hero'), canvas = hero.querySelector('.hero-stage canvas');
const flat = hero.querySelector('.hero-mark'), button = hero.querySelector('.hero-pause');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const LEN = 2.7, SHORT = 1.3, HIT = 1.42, PASS = 2.4, REST = 7000;   // 开场秒数、短版起点、光劈下的时刻、待机流光的秒数和间隔
const FOV = .6, TURN = [.05, -.24, 0], KEY = -2.2;                   // 落定时的视角、转角、光停的位置
const [EX, EY] = world(72.35, 204.3), DX = .864, DY = -.504;         // 缝的拐点、斜段方向

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => Array.isArray(a) ? a.map((x, i) => mix(x, b[i], k)) : a + (b - a) * k;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

// 开场机位，时间上等距：机位 xyz、看向 xyz、视角、侧倾
const path = d => [
    [EX + DX * .60, EY + DY * .60, .02,  EX + DX * 1.4, EY + DY * 1.4, .02,  1.45, -.42],
    [EX + DX * .10, EY + DY * .10 + .03, .03,  EX + DX * .55, EY + DY * .55, 0,  1.40, -.34],
    [EX, EY + .34, .05,  EX + .06, EY - .14, 0,  1.32, -.22],
    [EX, EY + .74, .20,  EX + .02, EY - .06, 0,  1.20, -.13],
    [EX + .03, EY + .74, .74,  EX + .08, EY + .04, 0,  1.02, -.08],
    [EX + .20, EY + .50, 1.75,  EX + .27, EY + .16, 0,  .80, -.035],
    [0, 0, d,  0, 0, 0,  FOV, 0],
];
const LOG = { 2: .12, 6: 0 };   // 距离和视角按对数插值，近处慢、远处快，拉远才像真镜头
function along(keys, u) {
    const n = keys.length - 1, i = Math.min(n - 1, Math.floor(u)), f = u - i, K = j => keys[clamp(j, 0, n)];
    return keys[0].map((_, c) => {
        const g = j => c in LOG ? Math.log(K(j)[c] + LOG[c]) : K(j)[c], a = g(i), b = g(i + 1);
        const ta = i ? (b - g(i - 1)) / 2 : b - a, tb = i + 1 < n ? (g(i + 2) - a) / 2 : 0;   // 末端切线取 0：停住，不回弹
        const v = a + ta * f + (3 * (b - a) - 2 * ta - tb) * f * f + (2 * (a - b) + ta + tb) * f * f * f;
        return c in LOG ? Math.exp(v) - LOG[c] : v;
    });
}

let mark, stage;
let clock = 0, pass = -1, frozen = false, paused = false;    // 开场时钟、待机流光进度
let scroll = 0, turn = [0, 0], aim = [0, 0];                 // 滚动进度、鼠标转角，都带惯性
let raf = 0, last = 0, timer = 0, seen = true, quality = 1, slow = 0;

// 大小和位置只在 CSS 里定：由平面队标反推机位，立体版正好落在它上面
function layout() {
    const box = hero.getBoundingClientRect(), m = flat.getScreenCTM(), w = canvas.clientWidth, h = canvas.clientHeight, unit = 164 * m.a;
    const title = hero.querySelector('.wordmark').getBoundingClientRect(), left = m.e - box.left, wide = left > title.right - box.left - 40;
    stage = { d: .17 + h / 2 / Math.tan(FOV / 2) / unit, wide,
        shift: [(left + 145.5 * m.a - .018 * unit) / w * 2 - 1, 1 - (m.f - box.top + 168.4 * m.a) / h * 2],
        veil: wide ? [1, 0, (title.right - box.left) / w - .045, left / w] : [0, 0, -2, -1] };   // 标题背后压暗
}

/** 开场第 t 秒的画面 */
function shot(t) {
    const x = clamp(t / LEN), u = 6 * (1 - Math.pow(1 - x, 2.3));
    let [ex, ey, ez, ax, ay, az, fov, roll] = along(path(stage.d), u);
    if (!stage.wide) fov *= 1 + .22 * smooth(0, 1, 6 - u);
    const inside = 1 - smooth(2.4, 4.2, u), land = smooth(3.2, 6, u), down = 1 - smooth(2.6, 4.4, u);   // 缝里以缝口为下，出来后才转正
    const slide = stage.wide ? .16 * smooth(2.4, 3.7, u) * (1 - smooth(4.6, 6, u)) : 0;                  // 退远途中往右让一点，不压标题
    const after = t - HIT, fire = after < 0 ? 0 : 1.5 * Math.exp(-Math.max(0, after - .3) / .16) * (1 - smooth(.7, 1.1, after));
    return {
        eye: [ex, ey, ez], at: [ax, ay, az], roll, up: [0, 1 - down, -down], fov, shift: [stage.shift[0] + slide, stage.shift[1]], rot: TURN.map(v => v * land),
        key: mix(5, KEY, smooth(.25, .95, x)), keyI: mix(.95, .68, land) * smooth(1.9, 3.2, u), amb: mix(.04, 1, smooth(3, 5.2, u)), lights: [mix(1, .42, land), 1.1, 1.2, mix(.2, 1.4, land)],
        lamp: [mix(EX + DX * 1.7, EX, smooth(1, 2.4, u)), mix(EY + DY * 1.7, EY - 1.2, smooth(1, 2.4, u)), .06, .9 * inside],
        bars: .55 * inside * (1 - .45 * Math.exp(-(((u - 1.6) / .35) ** 2))), rim: .55 * (1 - smooth(4.8, 6, u)),
        blade: after < 0 ? [-1, 0, 0, 0] : [mix(-.7, 3.3, 1 - (1 - clamp(after / .6)) ** 2), fire, mix(0, 3.9, 1 - (1 - clamp(after / .95)) ** 1.6), .14 * smooth(0, .15, after) * (1 - smooth(.35, .8, after))],
        veil: stage.veil,
    };
}

function draw() {
    if (!mark) return;
    const s = shot(clock), p = smooth(0, 1, scroll);
    if (pass >= 0) {                                         // 待机：一道弱光沿缝走一遍，正面跟着一条斜光
        const q = pass / PASS;
        s.blade = [mix(-.7, 3.3, q), .5 * Math.sin(Math.PI * q) ** 2, 9, 0];
        s.key += 14 * smooth(0, 1, q); if (s.key > 7) s.key -= 14;   // 从右边出去，再从左边回到原位
    }
    s.rot = [s.rot[0] + turn[1] * .1, s.rot[1] + turn[0] * .19, 0]; s.key += turn[0] * 1.6;
    if (p > 0) {                                             // 离场：镜头压低环绕，队标像一座碑沉下去
        const [sx, sy] = stage.shift, k = stage.d / 4.2;
        const out = { eye: [-.7 * k, -1.3 * k, 2.9 * k], at: [-.55, -.45, 0], roll: -.08, shift: [sx - (stage.wide ? .24 : .12), sy - (stage.wide ? .42 : .1)], rot: [-.5, .8, .1], key: 9, keyI: 1, amb: .62, lights: [1, 1.2, 1.4, 4], rim: .35 };
        for (const n in out) s[n] = mix(s[n], out[n], p);
        const fade = 1 - smooth(.76, .94, scroll); s.keyI *= fade; s.amb *= fade; s.rim *= fade;   // 快看不见时熄灭，不在卡片缝里留碎块
    }
    mark.render(s);
    hero.classList.add('is-live');
    button.hidden = calm.matches || clock < LEN - .3 || (scroll > .12 && !button.matches(':focus-visible'));   // 键盘停在按钮上时不收起
}

const goal = () => calm.matches ? 0 : clamp(scrollY / hero.offsetHeight);

// 只在画面有变化时出帧
function frame(now) {
    raf = 0; if (!mark) return;
    const gap = (now - last) / 1000, dt = clamp(gap, 0, .05), g = goal(); last = now;
    if (!frozen) clock = Math.min(LEN, clock + clamp(gap, 0, .25) * (g > .02 ? 4 : 1));   // 开场时就往下滚：快进，不拦人
    if (pass >= 0 && (pass += dt) > PASS) pass = -1;
    const near = (a, b, tau) => Math.abs(b - a) < 4e-4 ? b : a + (b - a) * (1 - Math.exp(-dt / tau));
    scroll = near(scroll, g, .08); turn = turn.map((v, i) => near(v, aim[i], .42));
    const fast = clock < LEN * .8 || scroll !== g;           // 快速运动时跟不上就降清晰度，静下来恢复
    if (fast && gap > .04 && gap < 1 && ++slow > 5 && quality > .5) { quality -= .2; slow = 0; }
    mark.resize(fast ? quality : 1);
    draw();
    if ((clock < LEN && !frozen) || pass >= 0 || scroll !== g || turn.some((v, i) => v !== aim[i])) raf = requestAnimationFrame(frame); else idle();
}

function wake() {
    if (raf || !mark || !seen || document.hidden) return;
    if (performance.now() - last > 100) last = performance.now();
    raf = requestAnimationFrame(frame);
}

function idle() {
    clearTimeout(timer);
    if (!paused && !frozen && !calm.matches && scroll < .05 && clock >= LEN) timer = setTimeout(() => { pass = 0; wake(); }, REST);
}

function sleep() { cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); }

function start() {
    mark = createMark(canvas, { maxDpr: innerWidth < 700 ? 1.5 : 1.75 });
    if (!mark) return;                                       // 没有 WebGL：平面队标会自己亮出来
    layout(); scroll = goal();
    if (calm.matches || scroll > .1) clock = LEN;
    draw(); wake();
}

canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); sleep(); mark = null; button.hidden = true; hero.classList.remove('is-live'); });
canvas.addEventListener('webglcontextrestored', () => { clock = LEN; start(); });
new ResizeObserver(() => { if (mark) { mark.resize(); layout(); draw(); wake(); } }).observe(canvas);
new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (seen) return wake();
    sleep(); if (!frozen) { clock = LEN; pass = -1; }        // 滚出画面就算看完，回来时是落定的样子
}).observe(canvas);
document.addEventListener('visibilitychange', () => document.hidden ? sleep() : wake());
addEventListener('scroll', () => { clearTimeout(timer); wake(); }, { passive: true });
addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || calm.matches || paused || !seen) return;
    aim = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; wake();
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { if (!paused) { aim = [0, 0]; wake(); } });
calm.addEventListener('change', () => { clock = LEN; pass = -1; aim = [0, 0]; wake(); });
button.addEventListener('click', () => {
    paused = !paused; button.classList.toggle('is-paused', paused); button.setAttribute('aria-label', paused ? '播放动画' : '暂停动画');
    if (paused) { pass = -1; aim = [...turn]; clearTimeout(timer); } else pass = 0;
    wake();
});

// 逐帧检查用：定在第 t 秒；重放
window.__seek = t => { frozen = true; clearTimeout(timer); clock = clamp(t, 0, LEN); pass = t > LEN + 1 && t < LEN + 1 + PASS ? t - LEN - 1 : -1; scroll = goal(); if (mark) { mark.resize(); draw(); } };
window.__hero = { play() { frozen = false; clock = 0; pass = -1; wake(); } };

// 从站内别的页面回来只放后半段；脚本来晚了、平面队标已经亮出来就直接落定
const nav = performance.getEntriesByType('navigation')[0]?.type;
if (getComputedStyle(flat).opacity > .02) clock = LEN;
else if (nav === 'back_forward' || (nav !== 'reload' && /\/page\//.test(document.referrer))) clock = SHORT;
document.hidden ? start() : requestAnimationFrame(() => setTimeout(start));   // 先让文字和按钮画出来，再编译着色器

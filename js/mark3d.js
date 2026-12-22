// LG 队标的立体金属件：按折角切成金属条的倒角件 + 有限距离影棚灯，原生 WebGL，无依赖
const PL = [[58.58,0],[.01,40.52],[.01,241.53],[152.83,328.64],[204.76,295.96],[58.58,214.3]];
const PG = [[290.99,131.72],[290.99,38.22],[235.75,0],[86.12,0],[86.12,194.22],[232.95,279.95],[290.99,242.71],[290.99,164.02],[193.18,106.8],[193.18,161.08],[244.14,190.89],[244.14,224.91],[144.69,167.33],[144.69,46.86],[244.14,46.86],[244.14,107.74]];
// 每根金属条：顶点扇面 + 拉丝方向（队标坐标，y 向下），在折角处斜接
const BL = [[[0,1,2,5],[0,1]], [[2,3,4,5],[152.8,87.1]]];
const BG = [[[0,1,14,15],[0,1]], [[14,1,2],[55.2,38.2]], [[2,3,13,14],[1,0]], [[3,4,12,13],[0,1]], [[4,5,11,12],[146.8,85.7]], [[11,5,6,7,10],[0,1]], [[7,8,9,10],[97.8,57.2]]];
const D = .17, BV = .022;
/** 队标 SVG 坐标（291 x 329）换成世界坐标 */
export const world = (x, y) => [(x - 145.5) / 164, (164.3 - y) / 164];
const nrm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };

function build(poly, bars) {
  const out = [], P = poly.map(p => world(...p)), n = P.length;
  let A = 0; P.forEach((a, i) => { const b = P[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; }); const sg = A > 0 ? 1 : -1;
  const en = P.map((a, i) => { const b = P[(i + 1) % n]; return nrm([sg * (b[1] - a[1]), -sg * (b[0] - a[0])]); });
  const I = P.map((p, i) => { const a = en[(i + n - 1) % n], b = en[i], k = BV / (1 + a[0] * b[0] + a[1] * b[1]); return [p[0] - (a[0] + b[0]) * k, p[1] - (a[1] + b[1]) * k]; });
  const v = (p, N, T) => out.push(...p, ...N, ...T), quad = (a, b, c, d, N, T) => [a, b, c, a, c, d].forEach(p => v(p, N, T));
  P.forEach((a, i) => { const j = (i + 1) % n, b = P[j], e = en[i], t = nrm([b[0] - a[0], b[1] - a[1], 0]);
    quad([...a, D - BV], [...b, D - BV], [...I[j], D], [...I[i], D], nrm([e[0], e[1], 1]), t);
    quad([...a, -D], [...b, -D], [...b, D - BV], [...a, D - BV], [e[0], e[1], 0], t); });
  bars.forEach(([f, t], k) => { const T = nrm([t[0], -t[1], 0]), B = [-T[1], T[0]], tilt = .035 * (k % 2 ? 1 : -1), N = nrm([B[0] * tilt, B[1] * tilt, 1]);
    for (let i = 1; i < f.length - 1; i++) [f[0], f[i], f[i + 1]].forEach(q => v([...I[q], D], N, T)); });
  return new Float32Array(out);
}

const VS = `attribute vec3 p,n,t;uniform mat4 vp,m;varying vec3 P,N,T,Q,TL,LN;void main(){Q=p;TL=t;LN=n;vec4 w=m*vec4(p,1.);P=w.xyz;N=mat3(m)*n;T=mat3(m)*t;gl_Position=vp*w;}`;
// 沟槽中线（队标坐标系）：从顶端直下，到拐角后沿 30 度出右下；d = 到中线的距离，s = 沿线走过的长度（顶端为 0，总长 2.27）
const CHAN = `vec2 chan(vec2 q){vec2 a=q-vec2(-.446,1.002),b=q-vec2(-.446,-.244),u=vec2(.868,-.496);
 float s=clamp(-a.y,-.8,1.246),k=clamp(dot(b,u),0.,1.75),d=length(a+vec2(0.,s)),e=length(b-u*k);return d<e?vec2(d,s):vec2(e,1.246+k);}`;
const FS = `precision highp float;varying vec3 P,N,T,Q,TL,LN;uniform vec3 eye;uniform float key,keyI,amb,bars,rim;uniform vec4 lights,lamp,veil,blade;
${CHAN}
float h(float x){return fract(sin(x*127.1)*43758.5453);}float ns(float x){float i=floor(x),f=fract(x);return mix(h(i),h(i+1.),f*f*(3.-2.*f));}
// 有限大小的柔光箱：反射光线和灯面求交，同一块平面上才有明暗过渡
float box(vec3 o,vec3 d,vec3 c,vec3 u,vec3 v,vec2 hs,float e){vec3 n=cross(u,v);float k=dot(d,n);float t=dot(c-o,n)/(abs(k)<1e-4?1e-4:k);if(t<0.)return 0.;vec3 q=o+d*t-c;vec2 a=abs(vec2(dot(q,u),dot(q,v)))-hs;return (1.-smoothstep(-e,e,a.x))*(1.-smoothstep(-e,e,a.y));}
float env(vec3 o,vec3 d,float w){const vec3 x=vec3(1,0,0),y=vec3(0,1,0),z=vec3(0,0,1),s=vec3(.839,-.545,0.);
 float L=amb*w*(.009+.045*smoothstep(-.2,1.,d.y));
 L+=w*keyI*1.5*box(o,d,vec3(key,0.,4.5),s,vec3(-s.y,s.x,0.),vec2(.55,5.),.45);      // 扫过的灯条，斜 33 度
 L+=w*amb*lights.x*.80*box(o,d,vec3(-3.0,1.3,5.),x,y,vec2(2.5,2.4),2.9);           // 正面柔光，偏左上，右下自然落暗
 L+=amb*lights.y*1.15*box(o,d,vec3(-1.5,4.2,1.5),x,z,vec2(3.2,2.2),1.2);         // 顶光
 L+=amb*lights.z*2.2*box(o,d,vec3(-5.,.5,.5),y,z,vec2(3.,.5),.4);               // 左侧轮廓光
 L+=amb*lights.w*.30*box(o,d,vec3(1.,-3.,3.),x,z,vec2(4.,2.),1.5);              // 地面反光
 L+=amb*lights.z*.55*smoothstep(.05,.75,d.x)*(1.-smoothstep(-.8,.2,d.z));             // 右后方轮廓光，照出厚度
 L+=lamp.w*pow(max(dot(d,normalize(lamp.xyz-o)),0.),9.);                        // 槽底的灯，开场用
 return L;}
// 亮度直接映射到品牌金：暗部等于页面底色，高光停在浅香槟，不会发白
vec3 gold(float v){vec3 c=mix(vec3(.043,.039,.035),vec3(.235,.176,.110),smoothstep(0.,.26,v));c=mix(c,vec3(.584,.475,.318),smoothstep(.16,.46,v));c=mix(c,vec3(.898,.780,.631),smoothstep(.42,.82,v));return mix(c,vec3(.965,.902,.796),smoothstep(.84,1.,v));}
void main(){vec3 V=normalize(eye-P),n=normalize(N),t=normalize(T),b=cross(n,t);
 float wall=1.-smoothstep(.1,.5,abs(LN.z)),g=dot(Q,normalize(vec3(-TL.y,TL.x,0.)))+Q.z*wall,far=smoothstep(1.4,3.2,length(eye-P)),st=mix(ns(g*420.)+.5*ns(g*900.+3.),ns(g*85.)+.5*ns(g*210.+3.),far)-.75;   // 近景换细拉丝，不然像木纹
 vec3 al=TL.y<0.?-TL:TL;float run=dot(Q,al),mill=ns(run*46.)+.5*ns(run*121.)-.75;                 // 侧壁的铣削纹横着走，镜头掠过才有速度
 n=normalize(n+b*st*mix(.0012,.006,far)+t*mill*mix(.03,.004,far)*wall);float c=0.,w=0.;vec2 ch=chan(Q.xy);float dw=ch.x+.34*ch.y,fl=mix(.16,1.,1.-smoothstep(blade.z-.8,blade.z,dw)),j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5;j*=1.-far;
 for(int i=-4;i<=4;i++){float k=float(i)+j,wi=exp(-k*k*.12);vec3 m=normalize(n+b*k*.044);c+=wi*env(P,reflect(-V,m),fl);w+=wi;}   // 只沿垂直拉丝方向模糊，逐像素错开免得灯边出现重影
 c/=w;float nv=clamp(dot(n,V),0.,1.);c*=.62+.38*pow(1.-nv,5.);c*=1.+mix(.03,.016,far)*st+mix(.16,.02,far)*mill*wall;
 float dep=smoothstep(-.17,.16,Q.z);c*=mix(1.,.14+.86*dep*dep,wall);                              // 越往槽里越黑
 float q=run*5.2+Q.z*3.4,f=fract(q);c+=bars*wall*dep*(.25+.75*h(floor(q)))*smoothstep(-.05,.05,f-.45-.3*h(floor(q)+7.))*(1.-smoothstep(.86,.98,f))*(1.+.5*mill);   // 从正面漏进槽里的斜光
 float bev=smoothstep(.5,.66,LN.z)*(1.-smoothstep(.78,.92,LN.z));c+=rim*bev*(.08+.92*pow(max(.5+.5*sin(run*2.2-key*.9),0.),3.));            // 顺着倒角跑的一道光
 float lit=1.-smoothstep(blade.x-.22,blade.x+.02,ch.y);
 c+=blade.y*lit*(clamp(1.-abs(n.z),0.,1.)*mix(1.7,.45,smoothstep(-.17,.17,Q.z))*exp(-max(ch.x-.09,0.)*16.)+.3*exp(-max(ch.x-.09,0.)*9.));   // 沿缝劈下的光打在两侧
 float e=(dw-blade.z+.32)/.24;c+=blade.w*exp(-e*e);                                                      // 金光从缝里向外漫开的前沿
 c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),1./2.2);
 c*=mix(.2,1.,smoothstep(veil.z,veil.w,dot(gl_FragCoord.xy,veil.xy)));                             // 标题背后压暗，仍是古铜色
 gl_FragColor=vec4(gold(c)+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.,1.);}`;

// 沟槽里的刀光：几层加色薄片，被金属挡住的部分看不见
const BS = `attribute vec3 p;uniform mat4 vp,m;varying vec3 Q;void main(){Q=p;gl_Position=vp*m*vec4(p,1.);}`;
const BF = `precision highp float;varying vec3 Q;uniform vec4 blade;uniform vec2 gain;
${CHAN}
void main(){vec2 c=chan(Q.xy);float b=blade.x-c.y,lit=smoothstep(-.02,.2,b)*exp(-max(b,0.)*gain.y),e=b/.16,hd=exp(-e*e);
 float ends=smoothstep(-.12,.06,c.y)*(1.-smoothstep(2.35,3.,c.y));
 float k=gain.x*blade.y*ends*(lit*(.9*exp(-pow(c.x/.022,2.))+.30*exp(-c.x/.05))+hd*(1.2*exp(-pow(c.x/.035,2.))+.35*exp(-c.x/.12)));
 k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*step(.002,k);
 vec3 q=mix(vec3(.86,.60,.36),vec3(1.,.86,.70),clamp(k*2.5,0.,1.))*clamp(k,0.,.9);gl_FragColor=vec4(q,max(q.r,max(q.g,q.b)));}`;

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]; return o; };
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]], dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function view(eye, at, roll, up) { const f = nrm(eye.map((x, i) => x - at[i])), a = nrm(cross(up, f)), b = cross(f, a), c = Math.cos(roll), d = Math.sin(roll), s = a.map((x, i) => x * c - b[i] * d), u = cross(f, s); return new Float32Array([s[0],u[0],f[0],0, s[1],u[1],f[1],0, s[2],u[2],f[2],0, -dot(s,eye),-dot(u,eye),-dot(f,eye),1]); }
function model({ pos = [0,0,0], rot = [0,0,0] } = {}) { const [x,y,z] = rot, a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z); return new Float32Array([c*e, b*d*e+a*f, -a*d*e+b*f, 0, -c*f, -b*d*f+a*e, a*d*f+b*e, 0, d, -b*c, a*c, 0, ...pos, 1]); }

/** createMark(canvas) -> { gl, resize(清晰度), render(scene) }；没有 WebGL 或只能软件渲染时返回 null
 *  世界单位：队标高 2、宽 1.77，中心在原点，正面在 z=.17，朝 +z
 *  scene = { eye, at, roll, up, fov（竖直视角，弧度）, shift:[x,y]（画面平移，单位是半宽/半高）, rot:[x,y,z]（整体转动）,
 *            key（斜光条的 x，约 -7..7）, keyI, amb, lights:[正面,顶,轮廓,地面], lamp:[x,y,z,强度]（缝底的灯）, bars（缝壁上的斜光）, rim（倒角流光）,
 *            blade:[沿缝走到哪(0..2.27), 强度, 漫光半径(3.6 起全亮), 漫光前沿], veil:[横向权重, 纵向权重, 全暗处, 全亮处] } */
export function createMark(canvas, { maxDpr = 1.75 } = {}) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true }); if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, src]) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); gl.attachShader(p, o); });
    gl.linkProgram(p); if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
    if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(o => gl.getShaderInfoLog(o))); return null;
  };
  const metal = program(VS, FS), light = program(BS, BF); if (!metal || !light) return null;
  const uniforms = (p, names) => Object.fromEntries(names.map(k => [k, gl.getUniformLocation(p, k)]));
  const U = uniforms(metal, ['vp','m','eye','key','keyI','amb','lights','lamp','bars','rim','veil','blade']), W = uniforms(light, ['vp','m','blade','gain']);
  const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const all = new Float32Array([...build(PL, BL), ...build(PG, BG)]), solid = buffer(all), SLICES = 11;
  // 缝里的光是几层薄片，只铺在缝两侧 .4 以内，拐角处斜接
  const strip = [[-.846, 1.9], [-.046, 1.9], [-.046, -.012], [-.846, -.476], [1.271, -.765], [.875, -1.459]];
  const slices = buffer(new Float32Array(Array.from({ length: SLICES }, (_, i) => [0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5].map(k => [...strip[k], -D + 2 * D * i / (SLICES - 1)])).flat(2)));
  const attrs = (p, list, stride) => list.forEach(([k, o]) => { const a = gl.getAttribLocation(p, k); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, stride, o); });
  gl.clearColor(0, 0, 0, 0); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);   // 滤色叠加，再亮也不会爆成纯白
  const resize = (q = 1) => { const d = Math.min(devicePixelRatio || 1, maxDpr) * q, w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } gl.viewport(0, 0, w, h); };
  resize();
  return { gl, resize, render(s) {
    const k = 1 / Math.tan(s.fov / 2), a = canvas.width / canvas.height, n = .01, z = 40, m = model({ rot: s.rot }), [vx, vy, v0, v1] = s.veil;
    const VP = mul(new Float32Array([k/a,0,0,0, 0,k,0,0, -s.shift[0],-s.shift[1],(z+n)/(n-z),-1, 0,0,2*z*n/(n-z),0]), view(s.eye, s.at, s.roll, s.up));
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(metal); gl.bindBuffer(gl.ARRAY_BUFFER, solid); attrs(metal, [['p', 0], ['n', 12], ['t', 24]], 36);
    gl.uniformMatrix4fv(U.vp, false, VP); gl.uniformMatrix4fv(U.m, false, m); gl.uniform3fv(U.eye, s.eye);
    for (const k of ['key', 'keyI', 'amb', 'bars', 'rim']) gl.uniform1f(U[k], s[k]);
    for (const k of ['lights', 'lamp', 'blade']) gl.uniform4fv(U[k], s[k]);
    gl.uniform4f(U.veil, vx / canvas.width, vy / canvas.height, v0, v1);
    gl.drawArrays(gl.TRIANGLES, 0, all.length / 9);
    if (s.blade[1] < .004) return;
    gl.useProgram(light); gl.bindBuffer(gl.ARRAY_BUFFER, slices); attrs(light, [['p', 0]], 12); gl.enable(gl.BLEND); gl.depthMask(false);
    gl.uniformMatrix4fv(W.vp, false, VP); gl.uniformMatrix4fv(W.m, false, m); gl.uniform4fv(W.blade, s.blade); gl.uniform2f(W.gain, 2.4 / SLICES, 1.1);
    gl.drawArrays(gl.TRIANGLES, 0, SLICES * 12);
  } };
}

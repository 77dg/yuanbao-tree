// ============================================================
// main.js — Three.js 螺旋发光粒子圣诞树
// 纯发光点粒子 + 自定义 shader（位置插值在 GPU 完成，极致丝滑）
// ============================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gesture, photos, bus, nextPhotoId } from "./store.js";

console.log("✅ main.js loaded (螺旋发光粒子版)");

export let scene, camera, renderer, controls;

let booted = false;
let clock;
let treeRoot;
let treePoints, treeUniforms;
let ringGroup;
let heartGroup, heartLight, heartGlow, heartSparklePts;
let photoObjects = [];

const _v = new THREE.Vector3();
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
// 移动端适配：识别手机/平板，降低渲染像素比与部分粒子数量以保持流畅
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent || "") || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 1024);
const DPR_CAP = IS_MOBILE ? 1.5 : 2;

/* ============================================================
   一、程序化贴图
   ============================================================ */
function radialTexture(inner = "rgba(255,255,255,0.95)", mid = "rgba(180,220,255,0.35)", outer = "rgba(120,180,255,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.3, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 带相框 + 标题的照片贴图；图片异步加载完成后刷新 */
function frameTexture(image, caption) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const drawFrame = (drawn) => {
    ctx.clearRect(0, 0, 512, 640);
    const g = ctx.createLinearGradient(0, 0, 512, 640);
    g.addColorStop(0, "#f6ead0"); g.addColorStop(0.5, "#d9bd8c"); g.addColorStop(1, "#9a7742");
    ctx.fillStyle = g; roundRect(ctx, 6, 6, 500, 628, 16); ctx.fill();
    ctx.strokeStyle = "rgba(70,44,16,0.5)"; ctx.lineWidth = 3; roundRect(ctx, 14, 14, 484, 612, 12); ctx.stroke();
    ctx.fillStyle = "#0b1610"; roundRect(ctx, 30, 30, 452, 500, 6); ctx.fill();
    if (drawn) {
      ctx.save(); roundRect(ctx, 30, 30, 452, 500, 6); ctx.clip();
      drawCover(ctx, drawn, 30, 30, 452, 500); ctx.restore();
    } else {
      ctx.fillStyle = "rgba(255,225,170,0.12)";
      ctx.font = '64px "Apple Color Emoji","Segoe UI Emoji",serif';
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🎄", 256, 280);
    }
    ctx.fillStyle = "rgba(20,12,4,0.35)"; roundRect(ctx, 30, 546, 452, 62, 5); ctx.fill();
    ctx.fillStyle = "#fff3d4"; ctx.font = '500 27px "Songti SC","SimSun",serif';
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let text = String(caption || "圣诞回忆");
    if (text.length > 12) text = text.slice(0, 11) + "…";
    ctx.fillText(text, 256, 578);
  };
  drawFrame(null);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (image) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { drawFrame(img); tex.needsUpdate = true; };
    img.onerror = () => {};
    img.src = image;
  }
  return tex;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height, br = w / h;
  let sw, sh, sx, sy;
  if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
  else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function demoDataURL(title, sub, c1, c2) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 512, 640);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 640);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.globalAlpha = Math.random() * 0.7 + 0.2;
    ctx.beginPath(); ctx.arc(Math.random() * 512, Math.random() * 640, Math.random() * 1.8 + 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,244,218,0.96)"; ctx.font = '300 62px "Songti SC","SimSun",serif'; ctx.fillText(title, 256, 330);
  ctx.fillStyle = "rgba(255,244,218,0.72)"; ctx.font = '300 24px "Songti SC","SimSun",serif'; ctx.fillText(sub, 256, 380);
  return c.toDataURL("image/jpeg", 0.9);
}

/* ============================================================
   二、树的形态：螺旋丝带 + 层叠环
   ============================================================ */
const TREE_H = 9.6;
const TREE_BOTTOM = -4.8;
const TREE_R = 4.5;
const TREE_BASE_SCALE = 1.2;   // 整棵树（含挂件/礼盒/照片）整体放大倍率

function coneRadius(t) { return TREE_R * Math.pow(1 - t, 0.86); }
function treePoint(t, angle, jitter = 0) {
  const r = coneRadius(t) + jitter;
  return { x: Math.cos(angle) * r, y: TREE_BOTTOM + t * TREE_H, z: Math.sin(angle) * r };
}
function scatterPoint() {
  const r0 = Math.random();
  // 所有分布在 XZ 平面上保持各向同性（横向与纵深同比例），从树顶俯视时整体呈正圆而非椭圆
  if (r0 < 0.4) {
    // 旋臂星云：三条旋臂自中心向外舒展，散开后像一片旋开的银河
    const arm = Math.floor(Math.random() * 3);
    const rr = 2.8 + Math.pow(Math.random(), 0.85) * 9.2;
    const swirl = rr * 0.56;
    const theta = arm * (Math.PI * 2 / 3) + swirl + rand(-0.34, 0.34) * (1 + rr * 0.05);
    const y = Math.sin(theta - swirl) * 0.6 + rand(-1.1, 1.1) * (0.5 + rr * 0.1);
    return { x: Math.cos(theta) * rr, y, z: Math.sin(theta) * rr };
  }
  if (r0 < 0.58) {
    // 扁平星盘光晕
    const theta = Math.random() * Math.PI * 2;
    const rr = 3.0 + Math.sqrt(Math.random()) * 9.4;
    const y = rand(-1, 1) * Math.max(0.28, 2.1 - rr * 0.085);
    return { x: Math.cos(theta) * rr, y, z: Math.sin(theta) * rr };
  }
  if (r0 < 0.82) {
    // 上下星瀑：从星盘向树顶上方与树根下方倾泻的银河光带，越高越收拢成弧
    const up = Math.random() < 0.5 ? 1 : -1;
    const vertical = Math.pow(Math.random(), 0.8);
    const y = up * (2.0 + vertical * 7.3);
    const shrink = 1 - vertical * 0.48;
    const theta = Math.random() * Math.PI * 2;
    const rr = rand(1.4, 10.0) * shrink;
    return {
      x: Math.cos(theta) * rr + rand(-0.65, 0.65),
      y,
      z: Math.sin(theta) * rr + rand(-0.65, 0.65),
    };
  }
  // 漫天星场：大尺度球壳，铺满画面四周与上下角落，俯视同样是圆形轮廓
  const u = Math.random(), v = Math.random();
  const theta = u * Math.PI * 2, phi = Math.acos(2 * v - 1);
  const rr = 5.6 + Math.pow(Math.random(), 0.7) * 7.0;
  return {
    x: Math.sin(phi) * Math.cos(theta) * rr,
    y: Math.cos(phi) * rr * 0.78,
    z: Math.sin(phi) * Math.sin(theta) * rr,
  };
}

/** 生成螺旋 + 层叠混合的树形坐标 */
function spiralTreePoint(i, total) {
  const rnd = Math.random();
  // 按锥面面积反推的分布，再偏向底部：树梢周长小，粒子大幅减少，避免上端糊成一团
  const t = 1 - Math.pow(1 - Math.random(), 0.4);
  const baseR = coneRadius(t);
  let angle, r;
  if (rnd < 0.68) {
    // 螺旋丝带：6 条主螺旋
    const strands = 6, turns = 7.5;
    const strand = i % strands;
    angle = t * turns * Math.PI * 2 + strand * (Math.PI * 2 / strands) + rand(-0.14, 0.14);
    r = baseR * (0.9 + 0.22 * Math.random());
  } else if (rnd < 0.9) {
    // 层叠圆环：13 个离散高度，每层一圈
    const layers = 13;
    const layer = Math.floor(t * layers) / (layers - 1);
    const lt = clamp(layer);
    angle = Math.random() * Math.PI * 2;
    r = coneRadius(lt) * (0.94 + 0.1 * Math.random());
    return { x: Math.cos(angle) * r, y: TREE_BOTTOM + lt * TREE_H + rand(-0.08, 0.08), z: Math.sin(angle) * r, t: lt };
  } else {
    // 飘散粒子：填充锥形内部
    angle = Math.random() * Math.PI * 2;
    r = baseR * Math.sqrt(Math.random());
  }
  return { x: Math.cos(angle) * r, y: TREE_BOTTOM + t * TREE_H + rand(-0.06, 0.06), z: Math.sin(angle) * r, t };
}

/* ============================================================
   三、发光粒子系统（GPU 插值，丝滑）
   ============================================================ */
const PARTICLE_COUNT = IS_MOBILE ? 8500 : 13000;

const VERT = `
  attribute vec3 aTree;
  attribute vec3 aScatter;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uSpread;
  uniform float uTime;
  uniform float uDpr;
  uniform float uFade;
  uniform float uBreath;      // 呼吸波纹振幅倍率（握拳时更强）
  uniform float uAurora;      // 极光颜色流转速度（张开手掌时更快）
  uniform float uAuroraAmt;   // 极光强度 0..1
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vStar = smoothstep(3.3, 4.8, aSize) * (1.0 - 0.2 * uSpread);
    vec3 pos = mix(aTree, aScatter, uSpread);
    // 呼吸波纹：树成形时沿高度轻微起伏，手越握紧越明显
    pos.y += sin(uTime * 1.15 + pos.y * 0.85 + aPhase * 0.2) * 0.05 * uBreath * (1.0 - uSpread);
    // 散开时的漂浮扰动
    float w = uSpread * 0.42;
    pos.x += sin(uTime * 0.7 + aPhase) * w;
    pos.y += cos(uTime * 0.55 + aPhase) * w;
    pos.z += sin(uTime * 0.65 + aPhase * 1.4) * w;
    vColor = aColor;
    // 极光：颜色沿高度与相位缓慢流转，张开手掌时加速、增强
    float auroraWave = 0.5 + 0.5 * sin(uTime * uAurora + pos.y * 0.35 + aPhase * 0.15);
    vColor = mix(vColor, vColor * vec3(1.25, 0.82, 1.3), auroraWave * uAuroraAmt * 0.45);
    // 闪烁 × 整体淡出（OK 文案时粒子隐去）
    // 收拢成树时压低亮度避免叠加过曝；散开后亮度与点径同时放大，星云更明亮饱满
    vAlpha = (0.55 + 0.45 * sin(uTime * 2.2 + aPhase * 2.0)) * (0.74 + 0.66 * uSpread) * uFade;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uDpr * min(72.0 / max(-mv.z, 0.1), 8.0) * (0.9 + 0.8 * uSpread);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    // 双层辉光：紧致亮核 + 柔和外晕，让粒子像真正的发光星点而非硬白点
    float core = smoothstep(0.17, 0.0, d);              // 中心亮点
    float halo = pow(smoothstep(0.5, 0.0, d), 1.35);    // 外围柔光
    // 大星点的十字星芒
    vec2 q = abs(uv);
    float spikeX = smoothstep(0.085, 0.0, q.x) * smoothstep(0.5, 0.0, q.y);
    float spikeY = smoothstep(0.085, 0.0, q.y) * smoothstep(0.5, 0.0, q.x);
    float star = (spikeX + spikeY) * vStar * 0.42;
    float glow = core * 0.85 + halo * 0.6 + star;
    // 亮核处微微提亮并偏白，边缘保留本色，层次更通透
    vec3 lit = mix(vColor, vec3(1.0), core * 0.35 + star * 0.4);
    gl_FragColor = vec4(lit, glow * clamp(vAlpha, 0.0, 1.0));
  }
`;

function treeColor(t) {
  // 深冰蓝 → 冰蓝 → 银白 → 暖粉 → 粉金，五段通透渐变（顶部更饱满梦幻）
  const deep = new THREE.Color(0x3d8fd6);
  const cold = new THREE.Color(0x8fd8ff);
  const white = new THREE.Color(0xf6faff);
  const warm = new THREE.Color(0xffc4e0);
  const gold = new THREE.Color(0xffe0c0);
  const c = new THREE.Color();
  if (t < 0.28) c.copy(deep).lerp(cold, smoothstep(0, 0.28, t));
  else if (t < 0.55) c.copy(cold).lerp(white, smoothstep(0.28, 0.55, t));
  else if (t < 0.82) c.copy(white).lerp(warm, smoothstep(0.55, 0.82, t));
  else c.copy(warm).lerp(gold, smoothstep(0.82, 1, t));
  c.offsetHSL(rand(-0.012, 0.012), rand(-0.035, 0.035), rand(-0.05, 0.07));
  return c;
}

function buildTreeParticles() {
  const geo = new THREE.BufferGeometry();
  const tree = new Float32Array(PARTICLE_COUNT * 3);
  const scatter = new Float32Array(PARTICLE_COUNT * 3);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const tp = spiralTreePoint(i, PARTICLE_COUNT);
    const sc = scatterPoint();
    tree[i * 3] = tp.x; tree[i * 3 + 1] = tp.y; tree[i * 3 + 2] = tp.z;
    scatter[i * 3] = sc.x; scatter[i * 3 + 1] = sc.y; scatter[i * 3 + 2] = sc.z;
    const c = treeColor(tp.t ?? clamp((tp.y - TREE_BOTTOM) / TREE_H));
    // 撒入少量暖金 / 玫瑰金彩点，让冷色树身更有圣诞的丰富层次
    if (Math.random() < 0.075) {
      c.setHex(Math.random() < 0.62 ? 0xffd27a : 0xff9fc4)
        .offsetHSL(rand(-0.02, 0.02), rand(-0.04, 0.04), rand(-0.03, 0.07));
    }
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    // 大小分层：多数星光点 + 少量大亮点；树梢略缩小，保持上端清晰不重叠
    const tt = tp.t ?? clamp((tp.y - TREE_BOTTOM) / TREE_H);
    const topFade = 0.74 + 0.26 * (1 - tt);
    sizes[i] = (Math.random() < 0.1 ? rand(3.9, 5.4) : rand(1.6, 3.0)) * topFade;
    phases[i] = rand(0, Math.PI * 2);
  }

  geo.setAttribute("position", new THREE.BufferAttribute(tree, 3)); // 占位，实际用 aTree
  geo.setAttribute("aTree", new THREE.BufferAttribute(tree, 3));
  geo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  treeUniforms = {
    uSpread: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: DPR_CAP },
    uFade: { value: 1 },
    uBreath: { value: 1 },
    uAurora: { value: 0.22 },
    uAuroraAmt: { value: 0.12 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: treeUniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  treePoints = new THREE.Points(geo, mat);
  treePoints.frustumCulled = false;
  treeRoot.add(treePoints);
}

/* ============================================================
   三·五、星屑树干：从树顶爱心一直延伸到底部的发光树芯
   三条明亮紧密的螺旋星尘丝带缠绕着树干；树散开后树干依旧挺立
   ============================================================ */
let trunkPoints, trunkUniforms;

function buildStarTrunk() {
  const COUNT = IS_MOBILE ? 2000 : 3000;
  // 从爱心正下方的尖尖起步（爱心底部尖尖约在 +4.54，留一点间隙绝不遮挡爱心）
  const topY = TREE_BOTTOM + TREE_H + 0.62 - 17 * 0.052 - 0.05;
  const botY = TREE_BOTTOM - 0.25;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const bright = new Float32Array(COUNT);
  // 螺旋丝带用更亮更暖的星色，内部填充用较柔和的星尘色
  const strandPalette = [0xffe8b8, 0xfff6e0, 0xffd48a, 0xffc4d8, 0xfff0c8];
  const fillPalette = [0xe8b88a, 0xffb6c9, 0xffd9a0, 0xd9c2a8, 0xbfd9f0];
  const c = new THREE.Color();
  for (let i = 0; i < COUNT; i++) {
    const t = Math.pow(Math.random(), 0.9);            // 0 = 底部，1 = 顶部（爱心）
    const y = botY + t * (topY - botY);
    // 树干半径：顶端在爱心尖尖处收束成一点，向下渐粗，最底部稍微外扩成“树根”
    let rMax = 0.05 + 0.95 * Math.pow(1 - t, 0.95);
    rMax += 0.5 * smoothstep(0.14, 0.0, t);
    // 75% 的粒子集中在三条螺旋丝带上（更密、更清晰），25% 填充内部星尘
    const onStrand = (i % 4) < 3;
    let angle, r;
    if (onStrand) {
      const strands = 3;
      const strand = i % strands;
      angle = t * Math.PI * 2 * 3.0 + strand * (Math.PI * 2 / strands) + rand(-0.085, 0.085);
      r = rMax * (0.9 + 0.13 * Math.random());
    } else {
      angle = Math.random() * Math.PI * 2;
      r = rMax * Math.sqrt(Math.random()) * 0.9;
    }
    pos[i * 3] = Math.cos(angle) * r;
    pos[i * 3 + 1] = y + rand(-0.04, 0.04);
    pos[i * 3 + 2] = Math.sin(angle) * r;

    const pal = onStrand ? strandPalette : fillPalette;
    c.setHex(pal[(Math.random() * pal.length) | 0])
      .offsetHSL(rand(-0.015, 0.015), rand(-0.04, 0.04), rand(-0.03, 0.06));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    const topFade = 0.84 + 0.16 * t;
    if (onStrand) {
      size[i] = (Math.random() < 0.14 ? rand(4.6, 6.2) : rand(2.0, 3.5)) * topFade;
      bright[i] = rand(1.2, 1.5);
    } else {
      size[i] = rand(1.3, 2.4) * topFade;
      bright[i] = rand(0.55, 0.8);
    }
    phase[i] = rand(0, Math.PI * 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  geo.setAttribute("aBright", new THREE.BufferAttribute(bright, 1));

  trunkUniforms = {
    uSpread: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: DPR_CAP },
    uFade: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: trunkUniforms,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aBright;
      uniform float uSpread;
      uniform float uTime;
      uniform float uDpr;
      uniform float uFade;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStar;
      void main() {
        vColor = aColor;
        vStar = smoothstep(3.8, 5.2, aSize);
        // 树干不随树散开：始终从树顶爱心垂直延伸到底部
        vec3 pos = position;
        pos.x += sin(uTime * 0.9 + pos.y * 0.7 + aPhase * 0.3) * 0.05;
        pos.z += cos(uTime * 0.9 + pos.y * 0.7 + aPhase * 0.3) * 0.05;
        pos.y += sin(uTime * 1.15 + pos.y * 0.85 + aPhase * 0.2) * 0.035;
        // aBright 让三条螺旋丝带比内部星尘更亮
        vAlpha = (0.60 + 0.40 * sin(uTime * 2.2 + aPhase * 2.0)) * aBright * (1.0 + 0.12 * uSpread) * uFade;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = aSize * uDpr * min(72.0 / max(-mv.z, 0.1), 8.0) * (1.0 + 0.2 * uSpread);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision mediump float;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStar;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        float core = smoothstep(0.17, 0.0, d);
        float halo = pow(smoothstep(0.5, 0.0, d), 1.35);
        vec2 q = abs(uv);
        float spikeX = smoothstep(0.085, 0.0, q.x) * smoothstep(0.5, 0.0, q.y);
        float spikeY = smoothstep(0.085, 0.0, q.y) * smoothstep(0.5, 0.0, q.x);
        float star = (spikeX + spikeY) * vStar * 0.42;
        float glow = core * 0.85 + halo * 0.6 + star;
        vec3 lit = mix(vColor, vec3(1.0), core * 0.35 + star * 0.4);
        gl_FragColor = vec4(lit, glow * clamp(vAlpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  trunkPoints = new THREE.Points(geo, mat);
  trunkPoints.frustumCulled = false;
  treeRoot.add(trunkPoints);
}

/** 底部同心光环 */
function buildGroundRings() {
  ringGroup = new THREE.Group();
  const radii = [2.6, 3.4, 4.3, 5.4];
  const glowTex = radialTexture("rgba(255,255,255,0.95)", "rgba(150,210,255,0.35)", "rgba(120,170,255,0)");
  radii.forEach((radius, ri) => {
    const count = 900 + ri * 250;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.01, 0.01);
      const r = radius + rand(-0.12, 0.12);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = TREE_BOTTOM - 0.15 + rand(-0.05, 0.05);
      pos[i * 3 + 2] = Math.sin(a) * r;
      sizes[i] = rand(0.7, 1.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const ringColors = [0xbfe6ff, 0xffd9e8, 0x9ed4ff, 0xffc9de];
    const mat = new THREE.PointsMaterial({
      color: ringColors[ri % ringColors.length],
      size: 0.16, map: glowTex, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    const ring = new THREE.Points(geo, mat);
    ring.userData.speed = (ri % 2 === 0 ? 1 : -1) * (0.03 + ri * 0.012);
    ringGroup.add(ring);
  });
  treeRoot.add(ringGroup);
}

/** 树顶发光心形：中空的双层点阵轮廓（外轮廓 + 内圈亮边）+ 四周旋转星芒 */
function buildTopHeart() {
  heartGroup = new THREE.Group();
  const glowTex = radialTexture("rgba(255,255,255,1)", "rgba(255,175,212,0.45)", "rgba(255,120,180,0)");
  const HEART_SCALE = 0.052;
  const CY = -2.5;   // 心形曲线自身的中心 y，内圈缩放时围绕它收缩
  const heartXY = (t) => ({
    x: 16 * Math.pow(Math.sin(t), 3),
    y: 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
  });

  const addLayer = (count, size, opacity, colorFn, sampler) => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = sampler();
      pos[i * 3] = s.x; pos[i * 3 + 1] = s.y; pos[i * 3 + 2] = s.z;
      colorFn(c);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size, map: glowTex, vertexColors: true, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    heartGroup.add(pts);
    return pts;
  };

  const outlinePalette = [0xff8fc0, 0xffa9cf, 0xffc6df, 0xffeef6, 0xffb3d4];
  // ① 明亮的心形外轮廓（中空）
  addLayer(1900, 0.3, 0.88, (c) => {
    c.setHex(outlinePalette[(Math.random() * outlinePalette.length) | 0]).offsetHSL(rand(-0.01, 0.01), rand(-0.03, 0.03), rand(-0.02, 0.04));
  }, () => {
    const t = Math.random() * Math.PI * 2;
    const p = heartXY(t);
    return {
      x: (p.x + rand(-0.4, 0.4)) * HEART_SCALE,
      y: (p.y + rand(-0.4, 0.4)) * HEART_SCALE,
      z: rand(-0.07, 0.07),
    };
  });

  // ② 内圈小一号的亮边，让中空爱心更有层次
  addLayer(900, 0.24, 0.62, (c) => {
    c.setHex(Math.random() < 0.4 ? 0xfff2f8 : 0xffb9d8);
  }, () => {
    const t = Math.random() * Math.PI * 2;
    const p = heartXY(t);
    const k = 0.62;
    return {
      x: p.x * k * HEART_SCALE + rand(-0.03, 0.03),
      y: (p.y * k + CY * (1 - k)) * HEART_SCALE + rand(-0.03, 0.03),
      z: rand(-0.04, 0.04),
    };
  });

  // ③ 周围点缀的暖金 / 白粉小星芒（整体缓慢旋转并闪烁）
  heartSparklePts = addLayer(34, 0.44, 0.85, (c) => {
    c.setHex(Math.random() < 0.5 ? 0xffe2a8 : 0xfff4fa);
  }, () => {
    const a = Math.random() * Math.PI * 2;
    const rr = 0.7 + Math.sqrt(Math.random()) * 0.55;
    return {
      x: Math.cos(a) * rr * 1.08,
      y: Math.sin(a) * rr * 0.9 - 0.05,
      z: rand(-0.12, 0.12),
    };
  });

  heartGroup.position.set(0, TREE_BOTTOM + TREE_H + 0.62, 0);

  heartLight = new THREE.PointLight(0xffb0cf, 4.2, 24, 1.8);
  heartGroup.add(heartLight);

  heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,225,240,0.95)", "rgba(255,150,195,0.4)", "rgba(255,120,180,0)"),
    color: 0xffc8de, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9,
  }));
  heartGlow.scale.set(4.2, 4.2, 1);
  heartGroup.add(heartGlow);

  // 第二层更大更淡的外晕，营造柔和光雾
  const heartAura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,200,225,0.5)", "rgba(255,140,190,0.18)", "rgba(255,120,180,0)"),
    color: 0xffd0e2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5,
  }));
  heartAura.scale.set(7.2, 7.2, 1);
  heartGroup.add(heartAura);

  treeRoot.add(heartGroup);
}

/* ============================================================
   三·四、太空星屑背景：闪烁星海 + 斜向银河光带 + 近景漂浮星尘 + 星云雾气
   （全部位于圣诞树之外，营造身在外太空的层次感）
   ============================================================ */
let starsUniforms, cosmicDustUniforms, cosmicDustRoot;

const BG_VERT = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uDpr;
  uniform float uScale;
  uniform float uDrift;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vColor = aColor;
    vStar = smoothstep(4.2, 6.2, aSize);
    vec3 p = position;
    if (uDrift > 0.0) {
      p.x += sin(uTime * 0.13 * aSpeed + aPhase * 6.2831) * uDrift;
      p.y += cos(uTime * 0.11 * aSpeed + aPhase * 6.2831) * uDrift;
      p.z += sin(uTime * 0.09 * aSpeed + aPhase * 6.2831) * uDrift * 0.7;
    }
    float tw = 0.5 + 0.5 * sin(uTime * (0.7 + aSpeed * 1.6) + aPhase * 6.2831);
    vAlpha = 0.35 + 0.65 * pow(tw, 1.4);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uDpr * (uScale / max(-mv.z, 1.0)) * (0.75 + 0.55 * tw);
    gl_Position = projectionMatrix * mv;
  }
`;
const BG_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.16, 0.0, d);
    float glow = pow(smoothstep(0.5, 0.0, d), 1.4);
    vec2 q = abs(uv);
    float star = (smoothstep(0.07, 0.0, q.x) * smoothstep(0.5, 0.0, q.y)
                + smoothstep(0.07, 0.0, q.y) * smoothstep(0.5, 0.0, q.x)) * vStar * 0.55;
    vec3 lit = mix(vColor, vec3(1.0), core * 0.5 + star * 0.5);
    gl_FragColor = vec4(lit, (core * 0.8 + glow * 0.55 + star) * clamp(vAlpha, 0.0, 1.0));
  }
`;

function buildStars() {
  const N = IS_MOBILE ? 2400 : 3600;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const size = new Float32Array(N), phase = new Float32Array(N), speed = new Float32Array(N);
  const palette = [0xffffff, 0xd6e8ff, 0xfff1dc, 0xffc7de, 0xffe2a8, 0xb8c8ff, 0xcfe0ff];
  const c = new THREE.Color();
  // 斜向银河带的平面法线与其切平面基向量
  const bn = new THREE.Vector3(0.34, 0.86, 0.38).normalize();
  const e1 = new THREE.Vector3().crossVectors(bn, new THREE.Vector3(0, 0, 1)).normalize();
  const e2 = new THREE.Vector3().crossVectors(bn, e1).normalize();
  for (let i = 0; i < N; i++) {
    let dx, dy, dz, r;
    if (i < N * 0.45) {
      // 银河光带：沿倾斜的大圆分布，越靠近带中心越密
      const th = Math.random() * Math.PI * 2;
      const g = (Math.random() + Math.random() + Math.random() - 1.5) * 0.16;  // 近似高斯横向散布
      dx = Math.cos(th) * e1.x + Math.sin(th) * e2.x + bn.x * g;
      dy = Math.cos(th) * e1.y + Math.sin(th) * e2.y + bn.y * g;
      dz = Math.cos(th) * e1.z + Math.sin(th) * e2.z + bn.z * g;
      r = rand(48, 88);
    } else {
      // 均匀分布的全天星海
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      dx = Math.sin(ph) * Math.cos(th);
      dy = Math.cos(ph);
      dz = Math.sin(ph) * Math.sin(th);
      r = rand(42, 96);
    }
    const len = Math.hypot(dx, dy, dz) || 1;
    pos[i * 3] = dx / len * r;
    pos[i * 3 + 1] = dy / len * r;
    pos[i * 3 + 2] = dz / len * r;
    c.setHex(palette[(Math.random() * palette.length) | 0]);
    const w = rand(0.55, 1.0);
    col[i * 3] = c.r * w; col[i * 3 + 1] = c.g * w; col[i * 3 + 2] = c.b * w;
    // 大部分细小星点，少量带星芒的大亮星
    size[i] = Math.random() < 0.09 ? rand(4.8, 7.4) : rand(1.3, 2.9);
    phase[i] = Math.random();
    speed[i] = rand(0.4, 1.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  g.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  starsUniforms = {
    uTime: { value: 0 },
    uDpr: { value: DPR_CAP },
    uScale: { value: 140 },
    uDrift: { value: 0 },
  };
  const stars = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: starsUniforms, vertexShader: BG_VERT, fragmentShader: BG_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  stars.frustumCulled = false;
  scene.add(stars);
}

/** 近景太空星尘 + 彩色星云雾气（包裹在树与银河之外的立体空间里） */
function buildCosmicDust() {
  cosmicDustRoot = new THREE.Group();
  scene.add(cosmicDustRoot);

  const N = IS_MOBILE ? 700 : 1000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const size = new Float32Array(N), phase = new Float32Array(N), speed = new Float32Array(N);
  const palette = [0xcfe4ff, 0xd9c8ff, 0xffc7de, 0xffe2a8, 0xffffff, 0xc4f0e6, 0xaec8ff];
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    const r = 17 + Math.pow(Math.random(), 0.7) * 21;   // 17 ~ 38，环绕在树与散开银河的外围
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r * 0.9;
    c.setHex(palette[(Math.random() * palette.length) | 0]);
    const w = rand(0.5, 1.0);
    col[i * 3] = c.r * w; col[i * 3 + 1] = c.g * w; col[i * 3 + 2] = c.b * w;
    const roll = Math.random();
    size[i] = roll < 0.08 ? rand(3.4, 4.9) : roll < 0.32 ? rand(2.0, 3.2) : rand(0.9, 1.9);
    phase[i] = Math.random();
    speed[i] = rand(0.4, 1.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  g.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  cosmicDustUniforms = {
    uTime: { value: 0 },
    uDpr: { value: DPR_CAP },
    uScale: { value: 95 },
    uDrift: { value: 1.1 },
  };
  const dust = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: cosmicDustUniforms, vertexShader: BG_VERT, fragmentShader: BG_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  dust.frustumCulled = false;
  cosmicDustRoot.add(dust);

  // 星云雾气：远处几团淡淡的蓝紫 / 玫瑰 / 青色柔光云
  const nebula = [
    ["rgba(120,140,255,0.34)", "rgba(90,110,225,0.13)", "rgba(60,80,200,0)"],
    ["rgba(180,120,255,0.3)", "rgba(140,90,225,0.11)", "rgba(110,70,200,0)"],
    ["rgba(255,130,190,0.28)", "rgba(230,100,170,0.1)", "rgba(200,80,150,0)"],
    ["rgba(110,190,255,0.28)", "rgba(80,150,225,0.1)", "rgba(60,120,200,0)"],
    ["rgba(255,210,150,0.24)", "rgba(230,180,120,0.09)", "rgba(210,160,100,0)"],
  ];
  for (let i = 0; i < 10; i++) {
    const [a, b, cc] = nebula[i % nebula.length];
    const mat = new THREE.SpriteMaterial({
      map: radialTexture(a, b, cc), transparent: true, opacity: rand(0.75, 1.05),
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    const th = rand(0, Math.PI * 2);
    const zDir = -rand(0.3, 1);                       // 主要分布在树的后方远处
    const xy = Math.sqrt(Math.max(0, 1 - zDir * zDir));
    const r = rand(58, 84);
    sp.position.set(Math.cos(th) * xy * r, Math.sin(th) * xy * r * 0.8, zDir * r);
    const sc = rand(44, 78);
    sp.scale.set(sc, sc, 1);
    cosmicDustRoot.add(sp);
  }
}

/* ============================================================
   三·五、氛围动画：飘雪 / OK 烟花 / 装饰灯串
   ============================================================ */
let snow, snowMat, snowSpeeds, snowBoostCur = 0;

/** ③ 飘雪：常驻细雪，双手入镜时雪势增强 */
function buildSnow() {
  const N = IS_MOBILE ? 900 : 1400;
  const pos = new Float32Array(N * 3);
  snowSpeeds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rand(-16, 16);
    pos[i * 3 + 1] = rand(-6, 18);
    pos[i * 3 + 2] = rand(-14, 6);
    snowSpeeds[i] = rand(0.45, 1.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  snowMat = new THREE.PointsMaterial({
    color: 0xeaf6ff, size: 0.11,
    map: radialTexture("rgba(255,255,255,1)", "rgba(220,240,255,0.4)", "rgba(200,230,255,0)"),
    transparent: true, opacity: 0.55, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  snow = new THREE.Points(g, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);
}

/* —— OK 烟花：一次性爆发粒子 —— */
const FW_COUNT = 1200;
let firework, fwUniforms, lastOkPulseSeen = 0;

const FW_VERT = `
  attribute vec3 aDir;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uProgress;
  uniform vec3 uOrigin;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float dist = p * (2.2 + 3.8 * aPhase);
    vec3 pos = uOrigin + aDir * dist;
    pos.y -= p * p * 1.8;                      // 重力下坠
    vColor = aColor;
    vAlpha = (1.0 - p) * (1.0 - p) * (0.65 + 0.35 * sin(aPhase * 40.0 + p * 25.0));
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uDpr * (60.0 / max(-mv.z, 0.1)) * (0.35 + 0.65 * (1.0 - p));
    gl_Position = projectionMatrix * mv;
  }
`;
const FW_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = smoothstep(0.16, 0.0, d);
    float glow = pow(smoothstep(0.5, 0.0, d), 1.3);
    vec3 lit = mix(vColor, vec3(1.0), core * 0.5);
    gl_FragColor = vec4(lit, (core * 0.8 + glow * 0.7) * clamp(vAlpha, 0.0, 1.0));
  }
`;

function buildFirework() {
  const dir = new Float32Array(FW_COUNT * 3);
  const col = new Float32Array(FW_COUNT * 3);
  const size = new Float32Array(FW_COUNT);
  const phase = new Float32Array(FW_COUNT);
  const palette = [0xffd27a, 0xff9fc4, 0xbfe6ff, 0xfff0c8, 0xc9b6ff];
  const c = new THREE.Color();
  for (let i = 0; i < FW_COUNT; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    let x = Math.sin(phi) * Math.cos(theta);
    let y = Math.cos(phi) * 0.85 + 0.35;       // 向上偏置
    let z = Math.sin(phi) * Math.sin(theta);
    const len = Math.hypot(x, y, z) || 1;
    dir[i * 3] = x / len; dir[i * 3 + 1] = y / len; dir[i * 3 + 2] = z / len;
    c.setHex(palette[i % palette.length]).offsetHSL(rand(-0.02, 0.02), 0, rand(-0.08, 0.08));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    size[i] = rand(0.9, 2.6);
    phase[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(FW_COUNT * 3), 3));
  g.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));

  fwUniforms = {
    uProgress: { value: 1 },
    uOrigin: { value: new THREE.Vector3() },
    uDpr: { value: DPR_CAP },
  };
  firework = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: fwUniforms,
    vertexShader: FW_VERT,
    fragmentShader: FW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  firework.frustumCulled = false;
  firework.visible = false;
  scene.add(firework);
}

/* —— ⑤ 装饰灯串：绕树螺旋的小灯，旋掌时点亮并加速闪烁 —— */
let garland, garlandUniforms;

const GARLAND_VERT = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOpacity;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    float tw = pow(0.5 + 0.5 * sin(uTime * 2.4 * uSpeed + aPhase * 6.2831), 2.0);
    vAlpha = (0.3 + 0.7 * tw) * uOpacity;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1)) * (0.75 + tw * 0.5);
    gl_Position = projectionMatrix * mv;
  }
`;
const GARLAND_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = smoothstep(0.18, 0.0, d);
    float glow = pow(smoothstep(0.5, 0.0, d), 1.35);
    vec3 lit = mix(vColor, vec3(1.0), core * 0.4);
    gl_FragColor = vec4(lit, (core * 0.8 + glow * 0.6) * clamp(vAlpha, 0.0, 1.0));
  }
`;

function buildGarland() {
  const strands = 3, per = 640, turns = 5.5;
  const count = strands * per;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  const palette = [0xffd27a, 0xff9fc4, 0xbfe6ff, 0xfff0c8, 0xff8a8a];
  const c = new THREE.Color();
  let k = 0;
  for (let s = 0; s < strands; s++) {
    for (let i = 0; i < per; i++, k++) {
      const t = i / (per - 1);
      const tt = 0.05 + t * 0.9;
      const angle = t * Math.PI * 2 * turns + s * (Math.PI * 2 / strands);
      const r = coneRadius(tt) * 1.14 + 0.03;
      pos[k * 3] = Math.cos(angle) * r;
      pos[k * 3 + 1] = TREE_BOTTOM + tt * TREE_H + rand(-0.02, 0.02);
      pos[k * 3 + 2] = Math.sin(angle) * r;
      c.setHex(palette[k % palette.length]).offsetHSL(rand(-0.015, 0.015), 0, rand(-0.05, 0.05));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      size[k] = rand(1.2, 2.6);
      phase[k] = Math.random();
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));

  garlandUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 1 },
    uOpacity: { value: 0.6 },
    uDpr: { value: DPR_CAP },
  };
  garland = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: garlandUniforms,
    vertexShader: GARLAND_VERT,
    fragmentShader: GARLAND_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  garland.frustumCulled = false;
  treeRoot.add(garland);
}

/* ============================================================
   三·七、树上装饰 & 树身柔光浮尘（纯装饰，不参与交互）
   ============================================================ */
const decorObjects = [];
const decorMats = [];
// 散开状态下漂浮在星屑里的装饰道具（从树上挂件克隆，独立淡入淡出）
const scatterDecorObjects = [];
const scatterMats = [];
let scatterDecorRoot = null;
let decorRoot = null;
let treeAura = null;
let motes = null, moteSpeeds = null;
let spiralFlow = null, spiralFlowUniforms = null;

function decorMat(color, opts = {}) {
  const base = new THREE.Color(color);
  const emissive = opts.emissive != null
    ? new THREE.Color(opts.emissive)
    : base.clone().multiplyScalar(0.24);
  const m = new THREE.MeshStandardMaterial({
    color,
    map: opts.map || null,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.3,
    emissive,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    transparent: true,
  });
  decorMats.push(m);
  return m;
}

function candyCaneTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff6ee";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#d97b84";
  for (let x = -64; x < 128; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + 16, 0);
    ctx.lineTo(x + 48, 64); ctx.lineTo(x + 32, 64);
    ctx.closePath(); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function lollipopTexture(hex) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const col = "#" + new THREE.Color(hex).getHexString();
  ctx.fillStyle = "#fff7f2";
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = col;
  ctx.lineWidth = 7;
  for (let r = 62; r > 2; r -= 12) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeStarGeometry(outer = 0.21, inner = 0.085) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? outer : inner;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.06, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.014, bevelSegments: 1,
  });
}

/** 冬日 / 圣诞主题道具工厂：传入材质/光晕工厂，既用于树上挂件也用于散开后的漂浮装饰 */
function makeWinterBuilders(mkMat, glowMat) {
  // —— 冬日 / 圣诞新道具：雪花、圣诞帽、圣诞袜、圣诞花环、迷你圣诞树、小企鹅 ——
  const makeSnowflake = () => {
    const g = new THREE.Group();
    const mat = mkMat(0xffffff, { roughness: 0.3, metalness: 0.2, emissive: 0x9fd8ff, emissiveIntensity: 0.9 });
    const armGeo = new THREE.BoxGeometry(0.045, 0.62, 0.045);
    const branchGeo = new THREE.BoxGeometry(0.035, 0.2, 0.035);
    for (let i = 0; i < 6; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i / 6) * Math.PI * 2;
      arm.add(new THREE.Mesh(armGeo, mat));
      const bL = new THREE.Mesh(branchGeo, mat);
      bL.position.set(-0.085, 0.16, 0); bL.rotation.z = 1.05; arm.add(bL);
      const bR = new THREE.Mesh(branchGeo, mat);
      bR.position.set(0.085, 0.16, 0); bR.rotation.z = -1.05; arm.add(bR);
      g.add(arm);
    }
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mat));
    const glow = new THREE.Sprite(glowMat("rgba(215,242,255,0.85)", "rgba(150,210,255,0.32)", "rgba(120,180,255,0)", 0.55));
    glow.scale.set(1.15, 1.15, 1);
    g.add(glow);
    return g;
  };

  const makeSantaHat = () => {
    const g = new THREE.Group();
    const red = mkMat(0xd9615c, { roughness: 0.68, metalness: 0.04, emissive: 0x3a0c0c });
    const white = mkMat(0xf6f1e8, { roughness: 0.82, metalness: 0.02, emissive: 0x30302c, emissiveIntensity: 0.6 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.52, 16), red);
    cone.position.y = 0.08; cone.rotation.z = 0.2;
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 10, 20), white);
    brim.rotation.x = Math.PI / 2; brim.position.y = -0.13;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), white);
    pom.position.set(0.26, 0.33, 0);
    g.add(cone, brim, pom);
    return g;
  };

  const makeStocking = () => {
    const g = new THREE.Group();
    const red = mkMat(0xd9615c, { roughness: 0.72, metalness: 0.04, emissive: 0x3a0c0c });
    const white = mkMat(0xf6f1e8, { roughness: 0.82, metalness: 0.02, emissive: 0x30302c, emissiveIntensity: 0.6 });
    const gold = mkMat(0xf2d58a, { roughness: 0.3, metalness: 0.55, emissive: 0x4a3400 });
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.12), red);
    leg.position.set(0, 0.1, 0);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.13), red);
    foot.position.set(0.09, -0.09, 0);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), red);
    toe.position.set(0.25, -0.075, 0);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.09, 0.16), white);
    cuff.position.set(0, 0.29, 0);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.018, 6, 12), gold);
    loop.position.set(-0.02, 0.37, 0);
    g.add(leg, foot, toe, cuff, loop);
    return g;
  };

  const makeWreath = () => {
    const g = new THREE.Group();
    const green = mkMat(0x6e9e7e, { roughness: 0.78, metalness: 0.04, emissive: 0x0c2416 });
    const red = mkMat(0xe08a8a, { roughness: 0.42, metalness: 0.2, emissive: 0x3a1010 });
    const gold = mkMat(0xf2d58a, { roughness: 0.3, metalness: 0.55, emissive: 0x4a3400 });
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.085, 12, 24), green));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const berry = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), i % 3 === 0 ? gold : red);
      berry.position.set(Math.cos(a) * 0.28, Math.sin(a) * 0.28, 0.075);
      g.add(berry);
    }
    const bowL = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), red);
    bowL.scale.set(1.5, 0.8, 0.8); bowL.position.set(-0.09, -0.3, 0.07);
    const bowR = bowL.clone(); bowR.position.x = 0.09;
    g.add(bowL, bowR);
    return g;
  };

  const makeMiniTree = () => {
    const g = new THREE.Group();
    const green = mkMat(0x5f9575, { roughness: 0.72, metalness: 0.06, emissive: 0x0a2014 });
    const trunk = mkMat(0xb98f6a, { roughness: 0.78, metalness: 0.04, emissive: 0x201408 });
    const gold = mkMat(0xf7de9c, { roughness: 0.3, metalness: 0.5, emissive: 0x6b4a00 });
    const red = mkMat(0xe08a8a, { roughness: 0.38, metalness: 0.32, emissive: 0x401010 });
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 8), trunk);
    t.position.y = -0.3; g.add(t);
    [[0.26, 0.3, -0.18], [0.2, 0.28, 0.03], [0.14, 0.24, 0.21]].forEach(([r, h, y], i) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 12), green);
      c.position.y = y; g.add(c);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), i % 2 ? red : gold);
      ball.position.set(r * 0.62, y - h * 0.1, 0.05);
      g.add(ball);
    });
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), gold);
    star.position.y = 0.38; g.add(star);
    const glow = new THREE.Sprite(glowMat("rgba(255,238,190,0.8)", "rgba(255,205,120,0.3)", "rgba(255,180,90,0)", 0.6));
    glow.position.y = 0.38; glow.scale.set(0.55, 0.55, 1);
    g.add(glow);
    return g;
  };

  const makePenguin = () => {
    const g = new THREE.Group();
    const black = mkMat(0x3c4654, { roughness: 0.62, metalness: 0.08, emissive: 0x10141c });
    const white = mkMat(0xf2f5f7, { roughness: 0.78, metalness: 0.02, emissive: 0x2c3034, emissiveIntensity: 0.7 });
    const orange = mkMat(0xf2b066, { roughness: 0.5, metalness: 0.1, emissive: 0x4a2400 });
    const dark = mkMat(0x1a1f28, { roughness: 0.4, metalness: 0.1, emissive: 0x000000 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), black);
    body.scale.set(0.9, 1.2, 0.85);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), white);
    belly.scale.set(0.85, 1.1, 0.55); belly.position.set(0, -0.02, 0.13);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), black);
    head.position.y = 0.27;
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), dark);
    eyeL.position.set(-0.055, 0.3, 0.135);
    const eyeR = eyeL.clone(); eyeR.position.x = 0.055;
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 8), orange);
    beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.26, 0.17);
    const wingGeo = new THREE.SphereGeometry(0.07, 8, 6);
    const wingL = new THREE.Mesh(wingGeo, black);
    wingL.scale.set(0.5, 1.6, 0.8); wingL.position.set(-0.2, 0.02, 0); wingL.rotation.z = 0.5;
    const wingR = wingL.clone(); wingR.position.x = 0.2; wingR.rotation.z = -0.5;
    const footGeo = new THREE.SphereGeometry(0.06, 8, 6);
    const footL = new THREE.Mesh(footGeo, orange);
    footL.scale.set(1.2, 0.4, 1.6); footL.position.set(-0.08, -0.28, 0.06);
    const footR = footL.clone(); footR.position.x = 0.08;
    g.add(body, belly, head, eyeL, eyeR, beak, wingL, wingR, footL, footR);
    return g;
  };

  return { makeSnowflake, makeSantaHat, makeStocking, makeWreath, makeMiniTree, makePenguin };
}

function buildDecorations() {
  if (decorRoot) return;
  decorRoot = new THREE.Group();
  treeRoot.add(decorRoot);

  // 挂件整体放大倍率（原尺寸在 4.5 半径的树上偏小，放大后更醒目）
  const DECOR_SCALE = 1.6;
  let idx = 0;
  const place = (obj, t, offset, spin) => {
    const angle = idx * 2.399963229728653 + 0.35;
    idx++;
    const r = coneRadius(t) * 1.03 + offset * 1.45 + 0.04;
    obj.position.set(Math.cos(angle) * r, TREE_BOTTOM + t * TREE_H, Math.sin(angle) * r);
    obj.rotation.y = Math.PI / 2 - angle;
    obj.scale.multiplyScalar(DECOR_SCALE);
    decorRoot.add(obj);
    decorObjects.push({
      group: obj,
      baseY: obj.position.y,
      phase: rand(0, Math.PI * 2),
      ...(spin || {}),
    });
    return obj;
  };

  const goldMat = decorMat(0xffd27a, { roughness: 0.28, metalness: 0.65, emissive: 0x4a3000, emissiveIntensity: 1 });
  const goldBright = decorMat(0xffe08a, { roughness: 0.22, metalness: 0.7, emissive: 0x6b4800, emissiveIntensity: 1.1 });

  // —— 彩色圣诞球（低饱和粉彩色系，柔和耐看）——
  const baubleColors = [0xe08a8a, 0x8fc7a4, 0xf2d58a, 0x8fb8e0, 0xf0b6cf, 0xd5dee6, 0xf0b59a, 0xc3aee0];
  const baubleMats = baubleColors.map((c) => decorMat(c, {
    roughness: 0.34, metalness: 0.45,
    emissive: new THREE.Color(c).multiplyScalar(0.22), emissiveIntensity: 0.9,
  }));
  const baubleSizes = [0.15, 0.18, 0.21];
  const baubleGeos = baubleSizes.map((r) => new THREE.SphereGeometry(r, 16, 12));
  const capGeo = new THREE.CylinderGeometry(0.03, 0.042, 0.055, 8);
  for (let i = 0; i < 28; i++) {
    const k = i % 3;
    const r = baubleSizes[k];
    const g = new THREE.Group();
    g.add(new THREE.Mesh(baubleGeos[k], baubleMats[i % baubleMats.length]));
    const cap = new THREE.Mesh(capGeo, goldMat);
    cap.position.y = r + 0.02;
    g.add(cap);
    place(g, rand(0.07, 0.9), r * 0.9 + 0.05);
  }

  // —— 金色小星星（带柔光）——
  const starMat = decorMat(0xffd76a, { roughness: 0.24, metalness: 0.68, emissive: 0x7a5200, emissiveIntensity: 1.2 });
  const starGeo = makeStarGeometry(0.21, 0.085);
  const starGlowMat = new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,236,190,0.75)", "rgba(255,200,110,0.28)", "rgba(255,170,80,0)"),
    transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  starGlowMat.userData.baseOpacity = 0.55;
  decorMats.push(starGlowMat);
  for (let i = 0; i < 10; i++) {
    const g = new THREE.Group();
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.z = 0.03;
    star.rotation.z = rand(-0.35, 0.35);
    const glow = new THREE.Sprite(starGlowMat);
    glow.scale.set(0.85, 0.85, 1);
    g.add(glow, star);
    place(g, rand(0.15, 0.89), 0.2);
  }

  // —— 拐杖糖 ——
  const caneMat = decorMat(0xffffff, {
    roughness: 0.34, metalness: 0.12, map: candyCaneTexture(),
    emissive: 0x2a0a0a, emissiveIntensity: 0.5,
  });
  const caneCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.34, 0),
    new THREE.Vector3(0, -0.08, 0),
    new THREE.Vector3(0, 0.14, 0),
    new THREE.Vector3(0.04, 0.28, 0),
    new THREE.Vector3(0.15, 0.34, 0),
    new THREE.Vector3(0.26, 0.27, 0),
    new THREE.Vector3(0.28, 0.14, 0),
    new THREE.Vector3(0.22, 0.04, 0),
  ]);
  const caneGeo = new THREE.TubeGeometry(caneCurve, 36, 0.045, 8, false);
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(caneGeo, caneMat));
    g.rotation.z = rand(-0.3, 0.3);
    place(g, rand(0.1, 0.84), 0.2);
  }

  // —— 迷你礼物盒 ——
  const giftPalette = [0xd98b84, 0x7fb39a, 0x86a5c9, 0xe6c77a, 0xb596b4, 0xcf9f7f, 0x86bdb4];
  const bowGeo = new THREE.SphereGeometry(0.05, 9, 7);
  for (let i = 0; i < 7; i++) {
    const sz = rand(0.28, 0.4);
    const g = new THREE.Group();
    const bm = decorMat(giftPalette[i % giftPalette.length], { roughness: 0.48, metalness: 0.22 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(sz, sz * 0.78, sz), bm);
    box.position.y = sz * 0.39;
    const r1 = new THREE.Mesh(new THREE.BoxGeometry(sz * 0.13, sz * 0.8, sz * 1.04), goldMat);
    r1.position.y = sz * 0.39;
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(sz * 1.04, sz * 0.8, sz * 0.13), goldMat);
    r2.position.y = sz * 0.39;
    const bL = new THREE.Mesh(bowGeo, goldMat);
    bL.scale.set(1.7, 0.7, 1);
    bL.position.set(-sz * 0.14, sz * 0.8, 0);
    const bR = bL.clone();
    bR.position.x = sz * 0.14;
    g.add(box, r1, r2, bL, bR);
    place(g, rand(0.1, 0.72), sz * 0.55 + 0.12);
  }

  // —— 棒棒糖（会转）——
  const lolliColors = [0xf59bb6, 0xf7c688, 0xa9d6f2, 0xc9b6f0];
  const stickMat = decorMat(0xf4ead8, { roughness: 0.6, metalness: 0.05, emissive: 0x1a140c });
  const stickGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6);
  for (let i = 0; i < 5; i++) {
    const color = lolliColors[i % lolliColors.length];
    const faceMat = decorMat(0xffffff, {
      roughness: 0.28, metalness: 0.1, map: lollipopTexture(color), side: THREE.DoubleSide,
      emissive: new THREE.Color(color).multiplyScalar(0.22),
    });
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.17, 24), faceMat);
    disc.position.y = 0.1;
    const stick = new THREE.Mesh(stickGeo, stickMat);
    stick.position.y = -0.1;
    g.add(disc, stick);
    place(g, rand(0.14, 0.66), 0.24, { spinner: disc, spinAxis: "z", spinSpeed: rand(0.7, 1.4) });
  }

  // —— 小陀螺（会转）——
  const topColors = [0xf29a9a, 0x9ed2f2, 0xf5dc94, 0xc9b6f0];
  const topBodyGeo = new THREE.ConeGeometry(0.14, 0.26, 16);
  const topKnobGeo = new THREE.SphereGeometry(0.045, 10, 8);
  const topBandGeo = new THREE.TorusGeometry(0.085, 0.018, 8, 20);
  for (let i = 0; i < 4; i++) {
    const color = topColors[i % topColors.length];
    const tm = decorMat(color, {
      roughness: 0.3, metalness: 0.45,
      emissive: new THREE.Color(color).multiplyScalar(0.25),
    });
    const g = new THREE.Group();
    const spin = new THREE.Group();
    const body = new THREE.Mesh(topBodyGeo, tm);
    body.rotation.x = Math.PI;
    const band = new THREE.Mesh(topBandGeo, goldMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.03;
    spin.add(body, band);
    const knob = new THREE.Mesh(topKnobGeo, goldMat);
    knob.position.y = 0.17;
    g.add(spin, knob);
    place(g, rand(0.16, 0.7), 0.22, { spinner: spin, spinAxis: "y", spinSpeed: rand(1.2, 2.4) });
  }

  // —— 小雪人（2 个）——
  const snowMat = decorMat(0xf2f7ff, { roughness: 0.72, metalness: 0.04, emissive: 0x1e2a38, emissiveIntensity: 0.7 });
  const eyeMat = decorMat(0x14181f, { roughness: 0.4, metalness: 0.1, emissive: 0x000000 });
  const noseMat = decorMat(0xff8a2a, { roughness: 0.4, metalness: 0.05, emissive: 0x4a1e00 });
  const scarfMats = [
    decorMat(0xd98b84, { roughness: 0.6, metalness: 0.05, emissive: 0x2a0c0c }),
    decorMat(0x7fb39a, { roughness: 0.6, metalness: 0.05, emissive: 0x0a1f16 }),
  ];
  const hatMat = decorMat(0x1b1e26, { roughness: 0.55, metalness: 0.1, emissive: 0x05060a });
  const snowBalls = [0.16, 0.12, 0.085].map((r) => new THREE.SphereGeometry(r, 14, 10));
  const snowEyeGeo = new THREE.SphereGeometry(0.013, 6, 5);
  const snowNoseGeo = new THREE.ConeGeometry(0.02, 0.1, 8);
  const snowScarfGeo = new THREE.TorusGeometry(0.092, 0.024, 8, 18);
  const snowBrimGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.02, 14);
  const snowTopGeo = new THREE.CylinderGeometry(0.068, 0.072, 0.1, 14);
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const b1 = new THREE.Mesh(snowBalls[0], snowMat); b1.position.y = 0.16;
    const b2 = new THREE.Mesh(snowBalls[1], snowMat); b2.position.y = 0.4;
    const b3 = new THREE.Mesh(snowBalls[2], snowMat); b3.position.y = 0.59;
    const eyeL = new THREE.Mesh(snowEyeGeo, eyeMat); eyeL.position.set(-0.03, 0.615, 0.075);
    const eyeR = eyeL.clone(); eyeR.position.x = 0.03;
    const nose = new THREE.Mesh(snowNoseGeo, noseMat);
    nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.59, 0.12);
    const scarf = new THREE.Mesh(snowScarfGeo, scarfMats[i]);
    scarf.rotation.x = Math.PI / 2; scarf.position.y = 0.515;
    const hatBrim = new THREE.Mesh(snowBrimGeo, hatMat); hatBrim.position.y = 0.672;
    const hatTop = new THREE.Mesh(snowTopGeo, hatMat); hatTop.position.y = 0.73;
    g.add(b1, b2, b3, eyeL, eyeR, nose, scarf, hatBrim, hatTop);
    g.scale.setScalar(1.15);
    place(g, i === 0 ? 0.09 : 0.17, 0.4);
  }

  // —— 金色铃铛 ——
  const bellGeo = new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const clapperGeo = new THREE.SphereGeometry(0.03, 8, 6);
  const ringGeo = new THREE.TorusGeometry(0.03, 0.01, 6, 12);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const bell = new THREE.Mesh(bellGeo, goldBright); bell.position.y = 0.03;
    const clap = new THREE.Mesh(clapperGeo, goldMat); clap.position.y = -0.02;
    const ring = new THREE.Mesh(ringGeo, goldMat); ring.position.y = 0.135;
    g.add(bell, clap, ring);
    place(g, rand(0.2, 0.82), 0.16);
  }

  // —— 冬日 / 圣诞新元素挂上树：雪花、圣诞帽、圣诞袜、花环、迷你圣诞树、小企鹅 ——
  const treeGlowCache = new Map();
  const treeGlow = (inner, mid, outer, baseOpacity = 0.6) => {
    const key = inner + mid + outer;
    if (treeGlowCache.has(key)) return treeGlowCache.get(key);
    const m = new THREE.SpriteMaterial({
      map: radialTexture(inner, mid, outer),
      transparent: true, opacity: baseOpacity, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    m.userData.baseOpacity = baseOpacity;
    decorMats.push(m);
    treeGlowCache.set(key, m);
    return m;
  };
  const winter = makeWinterBuilders(decorMat, treeGlow);
  for (let i = 0; i < 6; i++) place(winter.makeSnowflake(), rand(0.14, 0.88), 0.3);
  for (let i = 0; i < 4; i++) place(winter.makeSantaHat(), rand(0.2, 0.84), 0.34);
  for (let i = 0; i < 3; i++) place(winter.makeStocking(), rand(0.14, 0.74), 0.34);
  for (let i = 0; i < 2; i++) place(winter.makeWreath(), rand(0.26, 0.72), 0.34);
  for (let i = 0; i < 3; i++) place(winter.makeMiniTree(), rand(0.12, 0.5), 0.46);
  for (let i = 0; i < 3; i++) place(winter.makePenguin(), rand(0.08, 0.34), 0.5);

  // 树上挂件在此全部就绪：挑一部分克隆出来，作为散开时漂浮在星屑里的装饰道具
  buildScatterDecor(decorObjects.map((d) => d.group));

  // —— 螺旋环绕上升的装饰彩带：沿树身表面自下而上缠绕的红金丝带 + 灯珠 + 小星星 ——
  const SPIRAL_TURNS = 4.5;
  const SPIRAL_PHASE = 0.9;
  const spiralPoint = (t, rMul = 1.09, rOff = 0.08) => {
    const tt = 0.035 + t * 0.9;
    const angle = t * Math.PI * 2 * SPIRAL_TURNS + SPIRAL_PHASE;
    const rr = coneRadius(tt) * rMul + rOff;
    return {
      x: Math.cos(angle) * rr,
      y: TREE_BOTTOM + tt * TREE_H,
      z: Math.sin(angle) * rr,
      angle,
    };
  };

  class SpiralCurve extends THREE.Curve {
    getPoint(t, target = new THREE.Vector3()) {
      const p = spiralPoint(t, 1.09, 0.08);
      return target.set(p.x, p.y, p.z);
    }
  }

  // 红金条纹贴图：沿丝带长度方向重复，像一根缠绕圣诞树的糖果彩带
  const ribbonTex = (() => {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 16;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 128, 0);
    grad.addColorStop(0, "#f5d79c");
    grad.addColorStop(0.28, "#fff3da");
    grad.addColorStop(0.6, "#f3cf8f");
    grad.addColorStop(1, "#f5d79c");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 16);
    ctx.fillStyle = "rgba(214,128,136,0.85)";
    ctx.fillRect(14, 0, 22, 16);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(64, 0, 6, 16);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(40, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const ribbonMat = decorMat(0xffffff, {
    map: ribbonTex, roughness: 0.32, metalness: 0.3,
    emissive: 0xffffff, emissiveIntensity: 0.55, side: THREE.DoubleSide,
  });
  ribbonMat.emissiveMap = ribbonTex;
  const ribbon = new THREE.Mesh(
    new THREE.TubeGeometry(new SpiralCurve(), 560, 0.05, 8, false),
    ribbonMat
  );
  decorRoot.add(ribbon);

  // 缠绕在丝带上的灯珠与小星星
  const spiralGlowMat = new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,244,214,0.85)", "rgba(255,210,140,0.32)", "rgba(255,180,90,0)"),
    transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  spiralGlowMat.userData.baseOpacity = 0.6;
  decorMats.push(spiralGlowMat);

  const SPIRAL_ORNS = 48;
  for (let i = 0; i < SPIRAL_ORNS; i++) {
    const t = (i + 0.5) / SPIRAL_ORNS;
    const p = spiralPoint(t, 1.12, 0.11);
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = Math.PI / 2 - p.angle;
    if (i % 3 !== 2) {
      // 彩色灯球
      const k = i % baubleGeos.length;
      const ball = new THREE.Mesh(baubleGeos[k], baubleMats[i % baubleMats.length]);
      ball.scale.setScalar(1.12);
      const glow = new THREE.Sprite(spiralGlowMat);
      glow.scale.set(0.95, 0.95, 1);
      g.add(ball, glow);
    } else {
      // 金色小星星
      const star = new THREE.Mesh(starGeo, starMat);
      star.position.z = 0.025;
      star.rotation.z = rand(-0.4, 0.4);
      const glow = new THREE.Sprite(starGlowMat);
      glow.scale.set(0.95, 0.95, 1);
      g.add(glow, star);
    }
    g.scale.multiplyScalar(DECOR_SCALE * 0.85);
    decorRoot.add(g);
    decorObjects.push({
      group: g,
      baseY: p.y,
      phase: rand(0, Math.PI * 2),
    });
  }

  // 沿螺旋自下而上追逐流动的光点，让整条装饰带“活”起来
  const FLOW_COUNT = 190;
  const fPos = new Float32Array(FLOW_COUNT * 3);
  const fCol = new Float32Array(FLOW_COUNT * 3);
  const fSize = new Float32Array(FLOW_COUNT);
  const fOff = new Float32Array(FLOW_COUNT);
  const flowPalette = [0xffe3a0, 0xfff6e0, 0xffb3c8, 0xbfe6ff];
  const fc = new THREE.Color();
  for (let i = 0; i < FLOW_COUNT; i++) {
    const t = i / (FLOW_COUNT - 1);
    const p = spiralPoint(t, 1.1, 0.13);
    fPos[i * 3] = p.x; fPos[i * 3 + 1] = p.y; fPos[i * 3 + 2] = p.z;
    fOff[i] = t;
    fSize[i] = rand(3.2, 6.2);
    fc.setHex(flowPalette[i % flowPalette.length]);
    fCol[i * 3] = fc.r; fCol[i * 3 + 1] = fc.g; fCol[i * 3 + 2] = fc.b;
  }
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute("position", new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute("aColor", new THREE.BufferAttribute(fCol, 3));
  fGeo.setAttribute("aSize", new THREE.BufferAttribute(fSize, 1));
  fGeo.setAttribute("aOff", new THREE.BufferAttribute(fOff, 1));
  spiralFlowUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 1 },
    uDpr: { value: DPR_CAP },
  };
  spiralFlow = new THREE.Points(fGeo, new THREE.ShaderMaterial({
    uniforms: spiralFlowUniforms,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aOff;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDpr;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        // 自下而上（t 递增）追逐的亮波
        float chase = pow(0.5 + 0.5 * sin(uTime * 2.2 - aOff * 46.0), 5.0);
        float tw = 0.5 + 0.5 * sin(uTime * 3.2 + aOff * 120.0);
        vAlpha = (0.14 + 0.86 * chase) * (0.72 + 0.28 * tw) * uOpacity;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1)) * (0.8 + chase * 0.85);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision mediump float;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        float core = smoothstep(0.17, 0.0, d);
        float glow = pow(smoothstep(0.5, 0.0, d), 1.35);
        vec2 q = abs(uv);
        float star = (smoothstep(0.07, 0.0, q.x) * smoothstep(0.5, 0.0, q.y)
                    + smoothstep(0.07, 0.0, q.y) * smoothstep(0.5, 0.0, q.x)) * 0.3;
        vec3 lit = mix(vColor, vec3(1.0), core * 0.4 + star * 0.4);
        gl_FragColor = vec4(lit, (core * 0.85 + glow * 0.55 + star) * clamp(vAlpha, 0.0, 1.0));
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  spiralFlow.frustumCulled = false;
  decorRoot.add(spiralFlow);
}

/** 散开状态漂浮在星屑银河里的装饰道具：克隆树上挂件，散开时淡入并缓慢旋转漂浮 */
function buildScatterDecor(templates) {
  if (scatterDecorRoot || !templates.length) return;
  scatterDecorRoot = new THREE.Group();
  treeRoot.add(scatterDecorRoot);

  const cloneMatCache = new Map();
  const propMatCache = new Map();

  // —— 供新道具使用的独立材质（透明、初始隐藏，登记到 scatterMats 统一淡入淡出）——
  const propMat = (color, opts = {}) => {
    const key = "m" + color + "|" + (opts.roughness ?? "") + "|" + (opts.metalness ?? "") + "|" + (opts.emissive ?? "") + "|" + (opts.emissiveIntensity ?? "");
    if (propMatCache.has(key)) return propMatCache.get(key);
    const c = new THREE.Color(color);
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.5,
      metalness: opts.metalness ?? 0.2,
      emissive: opts.emissive != null ? new THREE.Color(opts.emissive) : c.clone().multiplyScalar(0.25),
      emissiveIntensity: opts.emissiveIntensity ?? 1,
      transparent: true,
      opacity: 0,
    });
    m.userData.baseOpacity = 1;
    propMatCache.set(key, m);
    scatterMats.push(m);
    return m;
  };
  const propGlow = (inner, mid, outer, baseOpacity = 0.6) => {
    const key = "g" + inner + mid + outer;
    if (propMatCache.has(key)) return propMatCache.get(key);
    const m = new THREE.SpriteMaterial({
      map: radialTexture(inner, mid, outer),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    m.userData.baseOpacity = baseOpacity;
    propMatCache.set(key, m);
    scatterMats.push(m);
    return m;
  };

  const { makeSnowflake, makeSantaHat, makeStocking, makeWreath, makeMiniTree, makePenguin } = makeWinterBuilders(propMat, propGlow);

  // 按挂件的生成顺序挑出树上各类挂件克隆（球 / 星 / 拐杖糖 / 礼物盒 / 棒棒糖 / 陀螺 / 雪人 / 铃铛）
  const picks = [];
  const pickRange = (start, end, step) => {
    for (let i = start; i <= end; i += step) {
      if (templates[i]) picks.push({ src: templates[i], rawScale: templates[i].scale.x, clone: true });
    }
  };
  pickRange(0, 27, 2);
  pickRange(28, 37, 1);
  pickRange(38, 46, 3);
  pickRange(47, 53, 2);
  pickRange(54, 58, 2);
  pickRange(59, 62, 1);
  pickRange(63, 64, 1);
  pickRange(65, 70, 2);
  // 追加冬日 / 圣诞主题新道具
  const addProps = (factory, rawScale, count) => {
    for (let k = 0; k < count; k++) picks.push({ src: factory(), rawScale, clone: false });
  };
  addProps(makeSnowflake, 1.15, 6);
  addProps(makeSantaHat, 1.3, 4);
  addProps(makeStocking, 1.35, 3);
  addProps(makeWreath, 1.05, 2);
  addProps(makeMiniTree, 1.25, 4);
  addProps(makePenguin, 1.25, 3);

  // —— 按屏幕区域分区排布：上半部 40%、下半部 40%、中部 20%，保证上下两端也有足够装饰 ——
  const zones = [[], [], []];
  picks.forEach((item, i) => {
    const r = i % 5;
    zones[r < 2 ? 0 : (r < 4 ? 1 : 2)].push(item);
  });
  const zoneDefs = [
    { yMin: 3.0, yMax: 6.8 },
    { yMin: -7.0, yMax: -3.0 },
    { yMin: -2.6, yMax: 2.6 },
  ];
  const COLS = 6;
  let globalIdx = 0;
  zoneDefs.forEach((zd, zi) => {
    const list = zones[zi];
    const rows = Math.max(1, Math.ceil(list.length / COLS));
    list.forEach((item, j) => {
      const src = item.src;
      let obj;
      if (item.clone) {
        obj = src.clone(true);
        obj.traverse((o) => {
          if (!o.material) return;
          let cm = cloneMatCache.get(o.material);
          if (!cm) {
            cm = o.material.clone();
            cm.transparent = true;
            if (cm.userData.baseOpacity == null) cm.userData.baseOpacity = cm.opacity ?? 1;
            cm.opacity = 0;
            cloneMatCache.set(o.material, cm);
            scatterMats.push(cm);
          }
          o.material = cm;
        });
      } else {
        obj = src;
      }

      // 水平方向按圆盘分布（黄金角均匀撒开，半径按面积开方分布），
      // 这样俯视时与星屑一样呈圆形轮廓；y 在所属区域（上/下/中）内上下交错
      const idx = globalIdx++;
      const ang = idx * 2.399963229728653 + rand(-0.18, 0.18);
      const rr = 3.0 + Math.sqrt(Math.random()) * 5.8;
      const x = Math.cos(ang) * rr;
      const z = Math.sin(ang) * rr;
      const ryRaw = rows > 1 ? ((j % rows) + 0.5) / rows : 0.5;
      const ry = ((j + idx) % 2 === 0) ? ryRaw : 1 - ryRaw;
      const y = lerp(zd.yMin, zd.yMax, ry) + rand(-0.35, 0.35);
      const basePos = new THREE.Vector3(x, y, z);
      const baseScale = item.rawScale * rand(1.25, 1.6);
      obj.position.copy(basePos);
      obj.scale.setScalar(0.001);
      scatterDecorRoot.add(obj);
      scatterDecorObjects.push({
        obj,
        basePos,
        baseScale,
        phase: rand(0, Math.PI * 2),
        rotY: rand(0, Math.PI * 2),
        spinSpeed: rand(0.15, 0.55) * (Math.random() < 0.5 ? -1 : 1),
      });
    });
  });
}

/** 树后柔光，让整棵树像被光雾托着 */
function buildTreeAura() {
  const mat = new THREE.SpriteMaterial({
    map: radialTexture("rgba(165,215,255,0.55)", "rgba(255,190,230,0.2)", "rgba(0,0,0,0)"),
    transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  treeAura = new THREE.Sprite(mat);
  treeAura.position.set(0, 0.2, -0.8);
  treeAura.scale.set(12.5, 14.5, 1);
  treeRoot.add(treeAura);
}

/** 树下缓缓上浮的金色 / 冰蓝浮尘 */
function buildMotes() {
  const N = IS_MOBILE ? 180 : 280;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  moteSpeeds = new Float32Array(N);
  const warm = new THREE.Color(0xffd9a0), cool = new THREE.Color(0xbfe6ff);
  for (let i = 0; i < N; i++) {
    const a = rand(0, Math.PI * 2), r = rand(5.2, 11.5);
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = rand(-5, 9);
    pos[i * 3 + 2] = Math.sin(a) * r;
    const c = Math.random() < 0.55 ? warm : cool;
    const w = rand(0.45, 1);
    col[i * 3] = c.r * w; col[i * 3 + 1] = c.g * w; col[i * 3 + 2] = c.b * w;
    moteSpeeds[i] = rand(0.12, 0.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  motes = new THREE.Points(g, new THREE.PointsMaterial({
    size: 0.2, vertexColors: true, transparent: true, opacity: 0.55,
    sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: radialTexture("rgba(255,255,255,1)", "rgba(255,230,190,0.3)", "rgba(255,210,150,0)"),
  }));
  motes.frustumCulled = false;
  scene.add(motes);
}

/* ============================================================
   四、照片（相框 + 光晕 + 各自出场动效）
   ============================================================ */
const ENTRANCES = [
  (p) => ({ s: 0.25 + 0.75 * smoothstep(0, 1, p) + Math.sin(p * Math.PI) * 0.28, ry: 0, rz: 0, y: 0, o: smoothstep(0, 0.25, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: (1 - p) * Math.PI, rz: 0, y: 0, o: smoothstep(0, 0.4, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: 0, rz: (1 - p) * Math.PI * 2, y: (1 - p) * 5, o: smoothstep(0, 0.5, p) }),
  (p) => ({ s: 1, ry: p < 0.5 ? (0.5 - p) * Math.PI * 2 : 0, rz: 0, y: 0, o: smoothstep(0, 0.2, p) }),
  (p) => {
    const c = 1.70158, c3 = c + 1;
    const e = 1 + c3 * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
    return { s: clamp(e, 0, 1.45), ry: 0, rz: 0, y: (1 - p) * -2, o: smoothstep(0, 0.3, p) };
  },
  (p) => ({ s: smoothstep(0, 1, p) * (1 + Math.sin(p * Math.PI * 3) * 0.06), ry: 0, rz: (1 - p) * 0.5, y: (1 - p) * -3.5, o: smoothstep(0, 0.45, p) }),
];

function createPhotoObject(rec) {
  const glowTex = radialTexture("rgba(255,240,220,0.9)", "rgba(255,200,150,0.35)", "rgba(255,170,110,0)");
  const tex = frameTexture(rec.src, rec.caption);
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.02),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 2.1),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  halo.position.z = -0.05;
  group.add(halo, plane);
  treeRoot.add(group);

  // 随机挂在树上（不同高度、不同角度）
  const t = rand(0.14, 0.88);
  const tree = treePoint(t, rand(0, Math.PI * 2), rand(0.15, 0.55));
  const sc = scatterPoint();
  const obj = {
    id: rec.id, group, plane, halo, tex,
    tx: tree.x, ty: tree.y, tz: tree.z,
    sx: sc.x, sy: sc.y, sz: sc.z,
    baseRotY: rand(-0.3, 0.3), phase: rand(0, 6.28),
    style: rec.id % ENTRANCES.length,
    enterStart: clock ? clock.getElapsedTime() : 0,
    enterDur: rand(0.85, 1.35),
    highlight: 0, highlightTarget: 0,
  };
  rec._obj = obj;
  photoObjects.push(obj);
  return obj;
}

export function addPhoto(src, caption) {
  const rec = { id: nextPhotoId(), src, caption: caption || "圣诞回忆" };
  photos.push(rec);
  if (booted) createPhotoObject(rec);
  bus.emit("photo:added", rec);
  return rec;
}
export function removePhoto(id) {
  const i = photos.findIndex(p => p.id === id);
  if (i >= 0) photos.splice(i, 1);
  const oi = photoObjects.findIndex(o => o.id === id);
  if (oi >= 0) {
    const o = photoObjects[oi];
    treeRoot.remove(o.group);
    o.plane.geometry.dispose(); o.plane.material.dispose();
    o.halo.geometry.dispose(); o.halo.material.map?.dispose(); o.halo.material.dispose();
    o.tex.dispose();
    photoObjects.splice(oi, 1);
  }
  bus.emit("photo:removed", id);
}
export function getScreenPhotos() {
  if (!booted) return [];
  treeRoot.updateMatrixWorld(true);
  const W = window.innerWidth, H = window.innerHeight;
  return photoObjects.map(o => {
    _v.copy(o.group.position); treeRoot.localToWorld(_v);
    const ndc = _v.clone().project(camera);
    return {
      id: o.id,
      x: (ndc.x * 0.5 + 0.5) * W, y: (-ndc.y * 0.5 + 0.5) * H,
      nx: ndc.x * 0.5 + 0.5, ny: -ndc.y * 0.5 + 0.5,
      visible: ndc.z < 1,
    };
  }).filter(p => p.visible);
}
export function highlightPhoto(id, on) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = on ? 1 : 0;
}
export function pulsePhoto(id) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = 1;
}

/* ============================================================
   四·五、圣诞礼盒（比心手势打开，升起 gifts/ 里的照片）
   ============================================================ */
const MAX_GIFTS = 6;
const gifts = [];
let heartCur = 0;

// 礼盒登台动画状态机（比心：礼盒飞离树 → 放大到镜头中央 → 开盖 → 照片升起）
let giftSpotlightRecs = [];
let giftStageEls = null;
let giftPhotoTextures = [];
const GIFT_STAGE_DIST = 5.6;       // 礼盒舞台距镜头距离
const GIFT_PHOTO_RISE = 0.72;      // 照片最终在礼盒本地坐标里的中心高度（配合舞台锚点居中）
const GIFT_PHOTO_Z = 0.42;         // 照片最终飘到盒前的位置（本地 z，略高于盒前沿）
const GIFT_TIMING = {
  summon: 1.05, opening: 0.8, reveal: 1.2,
  closing: 0.9, returning: 0.95,
};
let giftSeq = "idle";              // idle | summon | opening | reveal | hold | closing | returning
let giftSeqT = 0;
let giftFeaturedIdx = -1;          // 当前飞离树、在镜头前的礼盒下标
let giftPhotoIdx = 0;              // 当前展示的照片下标
let giftOrderIdx = 0;              // 下一次比心该展示第几张（按图片修改顺序依次轮换）
let giftHeartArmed = true;         // 比心边沿触发：张开后需松开再比心才会触发下一次
let giftLidP = 0;                  // 盒盖开合 0..1
let giftPhotoP = 0;                // 照片从盒中升起 0..1
let giftBurst = null, giftBurstUniforms = null;   // 开盖 / 出图时的星光粒子特效
const _giftBurstOrigin = new THREE.Vector3();
let giftCloseFromPhoto = 1;        // 开始收合瞬间的照片展开度
let giftCloseFromLid = 1;          // 开始收合瞬间的盒盖开合度
let giftReturnFromPos = new THREE.Vector3();
let giftReturnFromQuat = new THREE.Quaternion();
let giftReturnFromScale = 1;

const _giftStagePos = new THREE.Vector3();
const _giftCtrlPos = new THREE.Vector3();
const _giftHomePos = new THREE.Vector3();
const _giftHomeQuat = new THREE.Quaternion();
const _giftTmpPos = new THREE.Vector3();
const _giftTmpQuat = new THREE.Quaternion();
const _giftSpinQ = new THREE.Quaternion();
const _giftAxisY = new THREE.Vector3(0, 1, 0);
const _giftScaleV = new THREE.Vector3();
const _giftHomeScaleV = new THREE.Vector3();

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t) => t * t * t;
const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
function quadBezier(a, c, b, t, out) {
  const u = 1 - t;
  return out.set(
    u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    u * u * a.z + 2 * u * t * c.z + t * t * b.z
  );
}

const GIFT_COLORS = [0xc0392b, 0x1e7d4e, 0xd4a017, 0x2b5d8a, 0x7a3b69, 0xb5651d];

function disposeGiftCache() {
  giftPhotoTextures.forEach((t) => { try { t.dispose(); } catch (e) {} });
  giftPhotoTextures = [];
}

function disposeGift(g) {
  if (g.group.parent) g.group.parent.remove(g.group);
  const geos = new Set(), mats = new Set(), texs = new Set();
  const cached = new Set(giftPhotoTextures);
  g.group.traverse((o) => {
    if (o.geometry) geos.add(o.geometry);
    if (o.material) {
      mats.add(o.material);
      ["map", "alphaMap", "emissiveMap"].forEach((k) => {
        if (o.material[k] && !cached.has(o.material[k])) texs.add(o.material[k]);
      });
    }
  });
  geos.forEach((x) => x.dispose());
  mats.forEach((x) => x.dispose());
  texs.forEach((x) => x.dispose());
}

function clearGifts() {
  while (gifts.length) disposeGift(gifts.pop());
}

function createGift(rec, i) {
  const group = new THREE.Group();
  const baseColor = GIFT_COLORS[i % GIFT_COLORS.length];
  const boxMat = new THREE.MeshStandardMaterial({
    color: baseColor, roughness: 0.5, metalness: 0.15, transparent: true,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseColor).offsetHSL(0, 0.02, 0.07),
    roughness: 0.42, metalness: 0.2, transparent: true,
  });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a, roughness: 0.28, metalness: 0.55,
    emissive: 0x3a2400, transparent: true,
  });

  // 盒身 + 十字缎带
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.62), boxMat);
  box.position.y = 0.25;
  const rbA = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.64), ribbonMat);
  rbA.position.y = 0.25;
  const rbB = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.52, 0.08), ribbonMat);
  rbB.position.y = 0.25;
  group.add(box, rbA, rbB);

  // 盒盖：以后沿为轴，向上翻开
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.5, -0.31);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.7), lidMat);
  lid.position.set(0, 0.06, 0.31);
  const lrA = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.72), ribbonMat);
  lrA.position.set(0, 0.06, 0.31);
  const lrB = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 0.08), ribbonMat);
  lrB.position.set(0, 0.06, 0.31);
  const bowL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), ribbonMat);
  bowL.scale.set(1.5, 0.7, 1);
  bowL.position.set(-0.07, 0.17, 0.31);
  const bowR = bowL.clone();
  bowR.position.x = 0.07;
  lidPivot.add(lid, lrA, lrB, bowL, bowR);
  group.add(lidPivot);

  // 盒内照片：打开时从盒口升起，并始终面向镜头
  const tex = giftPhotoTextures[i] || frameTexture(rec.src, rec.caption);
  const photoMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false, opacity: 0,
  });
  const photo = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.98), photoMat);
  const haloMat = new THREE.MeshBasicMaterial({
    map: radialTexture("rgba(255,240,215,0.95)", "rgba(255,205,150,0.35)", "rgba(255,170,110,0)"),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.5), haloMat);
  halo.position.z = -0.04;
  const photoGroup = new THREE.Group();
  photoGroup.add(halo, photo);
  photoGroup.visible = false;
  group.add(photoGroup);

  // 盒口内部柔光：开盖瞬间从盒中透出的暖光
  const glowMat = new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,246,220,0.95)", "rgba(255,214,140,0.5)", "rgba(255,180,90,0)"),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const innerGlow = new THREE.Sprite(glowMat);
  innerGlow.position.set(0, 0.56, 0);
  innerGlow.scale.set(0.62, 0.5, 1);
  group.add(innerGlow);

  // 盒后光柱：开盖与照片升起时从盒中透出的竖直暖光
  const beamMat = new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,236,196,0.85)", "rgba(255,206,136,0.38)", "rgba(255,180,100,0)"),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const beam = new THREE.Sprite(beamMat);
  beam.position.set(0, 1.25, -0.16);
  beam.scale.set(2.2, 3.0, 1);
  group.add(beam);

  return {
    group, lidPivot, photoGroup, photoMat, haloMat, glowMat, innerGlow, beamMat, beam,
    boxMat, lidMat, ribbonMat,
    phase: rand(0, Math.PI * 2),
    baseY: 0,
    homePos: new THREE.Vector3(),
    homeQuat: new THREE.Quaternion(),
    homeScale: 1.2,
  };
}

function makeGiftPlaceholder() {
  return {
    src: demoDataURL("🎁", "把照片放进 gifts 文件夹", "#281a30", "#4a2438"),
    caption: "礼盒回忆",
  };
}

/** 把正在展示的礼盒复位回树上（重建礼盒时用） */
function resetGiftShowState() {
  if (giftFeaturedIdx >= 0 && gifts[giftFeaturedIdx]) {
    const g = gifts[giftFeaturedIdx];
    if (g.group.parent === scene && treeRoot) {
      treeRoot.add(g.group);
      g.group.position.copy(g.homePos);
      g.group.quaternion.copy(g.homeQuat);
      g.group.scale.setScalar(g.homeScale);
      g.photoGroup.visible = false;
      g.photoMat.opacity = 0;
      g.haloMat.opacity = 0;
      g.glowMat.opacity = 0;
      g.beamMat.opacity = 0;
      g.lidPivot.rotation.x = 0;
      g.lidPivot.position.y = 0.5;
    }
  }
  giftSeq = "idle"; giftSeqT = 0;
  giftFeaturedIdx = -1;
  giftPhotoIdx = 0;
  giftOrderIdx = 0;
  giftHeartArmed = true;
  giftLidP = 0; giftPhotoP = 0;
  if (giftBurst) { giftBurst.visible = false; giftBurstUniforms.uTime.value = 99; }
  closeGiftStageDom();
}

/** 重建礼盒：list 为空时放 3 个带提示占位图的礼盒 */
function buildGifts(list) {
  clearGifts();
  disposeGiftCache();
  resetGiftShowState();
  // 六个礼盒常驻挂在树上；有照片的礼盒依次装入照片，没有照片的只作树上的装饰，不参与比心特效
  const realRecs = (list && list.length) ? list.slice(0, MAX_GIFTS) : [];
  giftSpotlightRecs = realRecs;
  giftPhotoTextures = realRecs.map((rec) => frameTexture(rec.src, rec.caption));
  const placeholder = makeGiftPlaceholder();
  const n = MAX_GIFTS;
  for (let i = 0; i < n; i++) {
    const rec = realRecs[i] || placeholder;
    const t = 0.16 + (i / (n - 1)) * 0.62;
    const angle = (i / n) * Math.PI * 2 + 0.65;
    const r = coneRadius(t) * 1.08 + 0.52;
    const gift = createGift(rec, i);
    gift.hasPhoto = i < realRecs.length;
    gift.baseY = TREE_BOTTOM + t * TREE_H;
    gift.group.position.set(Math.cos(angle) * r, gift.baseY, Math.sin(angle) * r);
    gift.group.rotation.y = Math.PI / 2 - angle;
    gift.group.scale.setScalar(gift.homeScale);   // 整盒略放大，远看也能看清
    gift.homePos.copy(gift.group.position);
    gift.homeQuat.copy(gift.group.quaternion);
    treeRoot.add(gift.group);
    gifts.push(gift);
  }
}

function loadGiftPhotos() {
  const applyList = (list) => {
    buildGifts((list || []).slice(0, MAX_GIFTS).map((item, i) => ({
      src: item.url,
      caption: item.name || `礼盒回忆 ${String(i + 1).padStart(2, "0")}`,
    })));
  };
  fetch("./api/gifts")
    .then((r) => {
      if (!r.ok) throw new Error("no-api");
      return r.json();
    })
    .then((data) => applyList(data && Array.isArray(data.photos) ? data.photos : []))
    .catch(() => {
      // 静态托管（如手机 HTTPS 网页版）没有 Node API：回退读取随包附带的 gifts-manifest.json
      fetch("./gifts-manifest.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (data && Array.isArray(data.photos)) applyList(data.photos); })
        .catch(() => { /* 没有清单时树上保持六个空礼盒 */ });
    });
}

/* —— 礼盒星屑爆发特效：开盖瞬间一簇、照片升起瞬间一簇 —— */
function buildGiftBurst() {
  const N = 220;
  const dir = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const phase = new Float32Array(N);
  const delay = new Float32Array(N);
  const palette = [0xffe3a0, 0xfff3d6, 0xffb3c8, 0xbfe6ff, 0xffd27a, 0xf7c9e6];
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const az = Math.random() * Math.PI * 2;
    // 大幅向外扩散的星屑：飞向照片四周乃至画面边缘，形成环绕照片的星环
    const radial = rand(0.95, 1.4) * rand(1.6, 2.9);
    dir[i * 3] = Math.cos(az) * radial;
    dir[i * 3 + 1] = rand(-0.25, 3.3);
    dir[i * 3 + 2] = Math.sin(az) * radial * 0.5;
    c.setHex(palette[i % palette.length]).offsetHSL(rand(-0.02, 0.02), rand(-0.08, 0.08), rand(-0.04, 0.08));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    size[i] = Math.random() < 0.25 ? rand(5.8, 9.6) : rand(2.4, 4.6);
    phase[i] = Math.random();
    // 前 32% 在开盖瞬间喷出，其余在照片升起时绽放
    delay[i] = i < N * 0.32 ? rand(0.06, 0.3) : rand(0.52, 0.9);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  geo.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
  giftBurstUniforms = {
    uTime: { value: 99 },
    uOrigin: { value: new THREE.Vector3() },
    uDpr: { value: DPR_CAP },
  };
  giftBurst = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: giftBurstUniforms,
    vertexShader: `
      attribute vec3 aDir;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aDelay;
      uniform float uTime;
      uniform vec3 uOrigin;
      uniform float uDpr;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStar;
      void main() {
        float t = uTime - aDelay;
        vColor = aColor;
        vStar = smoothstep(3.2, 5.0, aSize);
        vec3 pos = uOrigin;
        float alpha = 0.0;
        float life = 0.0;
        if (t > 0.0) {
          float dur = 2.1 + aPhase * 1.0;
          float k = clamp(t / dur, 0.0, 1.0);
          float ease = 1.0 - pow(1.0 - k, 1.9);      // 快速喷出后减速散开
          float ang = aPhase * 6.2831 + k * 2.8;     // 边扩散边涡旋
          float ca = cos(ang), sa = sin(ang);
          vec3 d = vec3(aDir.x * ca - aDir.z * sa, aDir.y, aDir.x * sa + aDir.z * ca);
          pos += d * ease;
          pos.y -= k * k * 0.7;                      // 轻微下坠
          pos.x += sin(k * 5.0 + aPhase * 12.0) * 0.2 * k;
          pos.z += cos(k * 4.0 + aPhase * 9.0) * 0.1 * k;
          alpha = pow(sin(k * 3.14159), 0.75) * (0.7 + 0.3 * sin(uTime * 16.0 + aPhase * 30.0)) * 0.88;
          life = k < 0.999 ? 1.0 : 0.0;
        }
        vAlpha = alpha;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1)) * (0.55 + 0.45 * life) * step(0.0001, t);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision mediump float;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStar;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        float core = smoothstep(0.17, 0.0, d);
        float glow = pow(smoothstep(0.5, 0.0, d), 1.35);
        vec2 q = abs(uv);
        float star = (smoothstep(0.075, 0.0, q.x) * smoothstep(0.5, 0.0, q.y)
                    + smoothstep(0.075, 0.0, q.y) * smoothstep(0.5, 0.0, q.x)) * vStar * 0.45;
        vec3 lit = mix(vColor, vec3(1.0), core * 0.45 + star * 0.4);
        gl_FragColor = vec4(lit, (core * 0.85 + glow * 0.6 + star) * clamp(vAlpha, 0.0, 1.0));
      }
    `,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }));
  giftBurst.frustumCulled = false;
  giftBurst.renderOrder = 999;   // 永远绘制在礼盒与照片之上，避免被展开的照片挡住
  giftBurst.visible = false;
  scene.add(giftBurst);
}

function triggerGiftBurst(origin) {
  if (!giftBurst) return;
  giftBurstUniforms.uOrigin.value.copy(origin);
  giftBurstUniforms.uTime.value = 0;
  giftBurst.visible = true;
}

function getGiftStageEls() {
  if (!giftStageEls) {
    giftStageEls = {
      stage: document.getElementById("gift-stage"),
      card: document.getElementById("gift-stage-card"),
      image: document.getElementById("gift-stage-image"),
      title: document.getElementById("gift-stage-title"),
      counter: document.getElementById("gift-stage-counter"),
      flash: document.getElementById("gift-stage-flash"),
      caption: document.querySelector(".gift-stage__caption"),
    };
  }
  return giftStageEls;
}

/** 礼盒舞台的光影氛围层（背景、光晕、底部提示与计数），照片本体由 3D 场景呈现 */
function openGiftStageDom() {
  const els = getGiftStageEls();
  if (!els.stage) return;
  document.body.classList.add("gift-open");
  els.stage.classList.add("is-visible");
  els.stage.setAttribute("aria-hidden", "false");
  updateGiftStageMeta();
}

function closeGiftStageDom() {
  const els = getGiftStageEls();
  if (els.stage) {
    els.stage.classList.remove("is-visible");
    els.stage.setAttribute("aria-hidden", "true");
  }
  document.body.classList.remove("gift-open");
}

function updateGiftStageMeta() {
  const els = getGiftStageEls();
  const rec = giftSpotlightRecs[giftPhotoIdx];
  if (!els.stage || !rec) return;
  if (els.title) els.title.textContent = rec.caption || "礼盒回忆";
  const multi = giftSpotlightRecs.length > 1;
  if (els.counter) {
    els.counter.style.display = multi ? "" : "none";
    if (multi) {
      els.counter.textContent =
        `${String(giftPhotoIdx + 1).padStart(2, "0")} / ${String(giftSpotlightRecs.length).padStart(2, "0")}`;
    }
  }
}

function flashGiftStage(strength = 0.6, dur = 700) {
  const els = getGiftStageEls();
  if (!els.flash) return;
  els.flash.getAnimations().forEach((a) => a.cancel());
  els.flash.animate([
    { opacity: 0 },
    { opacity: strength, offset: 0.25 },
    { opacity: 0 },
  ], { duration: dur, easing: "ease-out" });
}

/** 计算镜头前舞台的尺寸：礼盒大小、照片最终大小、舞台锚点高度（随视口比例自适应） */
function giftStageMetrics() {
  const aspect = camera.aspect || (window.innerWidth / Math.max(1, window.innerHeight));
  const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const scale = Math.min(3.9, 6.4 * aspect);
  // 照片最终飘到盒前，离镜头更近，需要按它自己的成像距离来算屏幕占比
  const photoDist = Math.max(1.5, GIFT_STAGE_DIST - GIFT_PHOTO_Z * scale);
  const photoVisH = 2 * photoDist * halfTan;
  const photoVisW = photoVisH * aspect;
  const photoScale = Math.min(
    (0.62 * photoVisH) / (0.98 * scale),
    (0.68 * photoVisW) / (0.78 * scale)
  );
  return { scale, photoScale, anchorY: -GIFT_PHOTO_RISE * scale };
}

/** 比心触发：按图片修改顺序取下一张照片对应的礼盒，让它从树上的原位飞到镜头正前方 */
function beginGiftShow() {
  if (!gifts.length || !camera) return false;
  // 没有可展示的照片时，比心不触发任何礼盒特效
  const total = giftSpotlightRecs.length;
  if (!total) return false;
  const idx = giftOrderIdx % total;
  giftOrderIdx = (idx + 1) % total;      // 下一次比心展示下一张，播完回到第一张
  giftPhotoIdx = idx;
  giftFeaturedIdx = idx < gifts.length ? idx : 0;
  const g = gifts[giftFeaturedIdx];

  // 记录起飞瞬间的世界变换
  treeRoot.updateMatrixWorld(true);
  g.group.updateMatrixWorld(true);
  g.group.matrixWorld.decompose(giftReturnFromPos, giftReturnFromQuat, _giftScaleV);
  giftReturnFromScale = _giftScaleV.x;
  scene.attach(g.group);   // 脱离树，直接挂在场景里飞行

  g.photoGroup.visible = false;
  g.photoGroup.position.set(0, 0.5, -0.06);
  g.photoGroup.scale.setScalar(0.32);
  g.photoGroup.quaternion.identity();
  g.photoMat.opacity = 0;
  g.haloMat.opacity = 0;
  g.glowMat.opacity = 0;
  g.beamMat.opacity = 0;
  g.photoMat.map = giftPhotoTextures[giftPhotoIdx] || g.photoMat.map;
  g.photoMat.needsUpdate = true;
  g.boxMat.opacity = 0.99;
  g.lidMat.opacity = 0.99;
  g.ribbonMat.opacity = 0.99;
  g.lidPivot.rotation.x = 0;
  g.lidPivot.position.y = 0.5;

  giftLidP = 0;
  giftPhotoP = 0;
  giftCloseFromPhoto = 1;
  giftCloseFromLid = 1;
  giftSeq = "summon";
  giftSeqT = 0;
  if (giftBurst) { giftBurst.visible = false; giftBurstUniforms.uTime.value = 99; }
  openGiftStageDom();
}

function updateGifts(time, dt = 0.016) {
  // 树散开或 OK 文案期间，留在树上的礼盒跟着淡出
  const presence = fadeCur * (1 - smoothstep(0.18, 0.62, spreadCur));

  // 星屑特效计时
  if (giftBurst && giftBurst.visible) {
    giftBurstUniforms.uTime.value += dt;
    if (giftBurstUniforms.uTime.value > 4.4) giftBurst.visible = false;
  }

  const heartOn = heartCur > 0.5;
  const heartOff = heartCur < 0.35;
  // 比心改为边沿触发：一次比心只开一次礼盒、出一张照片；松开后再比心才是下一张
  if (giftSeq === "idle") {
    if (heartOff) giftHeartArmed = true;
    if (heartOn && giftHeartArmed) {
      giftHeartArmed = false;
      beginGiftShow();
    }
  } else if (heartOff && giftSeq !== "closing" && giftSeq !== "returning" && giftSeq !== "summon") {
    giftCloseFromPhoto = Math.max(0, giftPhotoP);
    giftCloseFromLid = Math.max(0, giftLidP);
    giftSeq = "closing";
    giftSeqT = 0;
  }

  // 留在树上的礼盒：保持闭合，只做轻微摇曳与淡出
  gifts.forEach((g, i) => {
    if (giftSeq !== "idle" && i === giftFeaturedIdx) return;
    const vis = presence > 0.01;
    g.group.visible = vis;
    if (!vis) return;
    g.boxMat.opacity = 0.96 * presence;
    g.lidMat.opacity = 0.96 * presence;
    g.ribbonMat.opacity = 0.96 * presence;
    g.glowMat.opacity = 0;
    g.beamMat.opacity = 0;
    g.photoMat.opacity = 0;
    g.haloMat.opacity = 0;
    g.photoGroup.visible = false;
    g.group.position.y = g.baseY + Math.sin(time * 0.8 + g.phase) * 0.035;
    g.group.rotation.z = Math.sin(time * 0.55 + g.phase) * 0.018;
    g.group.scale.setScalar(g.homeScale);
    g.lidPivot.rotation.x = 0;
    g.lidPivot.position.y = 0.5;
  });

  if (giftSeq === "idle" || giftFeaturedIdx < 0) return;
  const g = gifts[giftFeaturedIdx];
  if (!g) return;
  g.group.visible = true;
  g.boxMat.opacity = 0.99;
  g.lidMat.opacity = 0.99;
  g.ribbonMat.opacity = 0.99;

  const m = giftStageMetrics();
  // 舞台位于镜头正前方（随镜头旋转 / 缩放始终居中）
  _giftStagePos.set(0, m.anchorY, -GIFT_STAGE_DIST).applyQuaternion(camera.quaternion).add(camera.position);
  const stageQuat = camera.quaternion;

  // 礼盒在树上的原位（世界坐标）
  treeRoot.updateMatrixWorld(true);
  _giftHomePos.copy(g.homePos).applyMatrix4(treeRoot.matrixWorld);
  treeRoot.getWorldQuaternion(_giftHomeQuat).multiply(g.homeQuat);
  treeRoot.getWorldScale(_giftHomeScaleV);
  const homeScale = _giftHomeScaleV.x * g.homeScale;

  let scaleOut = m.scale;
  let hoverY = 0;
  let returned = false;

  switch (giftSeq) {
    case "summon": {
      giftSeqT += dt;
      const p = clamp(giftSeqT / GIFT_TIMING.summon);
      const e = easeInOutCubic(p);
      // 一道弧线从树梢旁腾起，飞到镜头中央
      _giftCtrlPos.copy(giftReturnFromPos).lerp(_giftStagePos, 0.5);
      _giftCtrlPos.y += 1.7;
      _giftCtrlPos.z += 0.4;
      quadBezier(giftReturnFromPos, _giftCtrlPos, _giftStagePos, e, _giftTmpPos);
      _giftTmpQuat.copy(giftReturnFromQuat).slerp(stageQuat, smoothstep(0, 1, e));
      _giftSpinQ.setFromAxisAngle(_giftAxisY, Math.sin(e * Math.PI) * 0.32);
      _giftTmpQuat.multiply(_giftSpinQ);
      scaleOut = lerp(giftReturnFromScale, m.scale * 1.04, easeOutBack(clamp(giftSeqT / (GIFT_TIMING.summon * 0.9))));
      giftLidP = 0;
      giftPhotoP = 0;
      g.glowMat.opacity = Math.sin(p * Math.PI) * 0.35;
      g.beamMat.opacity = 0;

      if (heartOff && p < 1) {
        // 半途松手：从当前位置直接折返
        g.group.position.copy(_giftTmpPos);
        g.group.quaternion.copy(_giftTmpQuat);
        g.group.scale.setScalar(scaleOut);
        giftReturnFromPos.copy(_giftTmpPos);
        giftReturnFromQuat.copy(_giftTmpQuat);
        giftReturnFromScale = scaleOut;
        giftSeq = "returning";
        giftSeqT = 0;
      } else if (p >= 1) {
        // 到达镜头前：在盒口位置点燃星屑特效（开盖一簇 + 出图一簇）
        _giftBurstOrigin.set(0, 0.56 * m.scale, 0.1).applyQuaternion(stageQuat).add(_giftStagePos);
        triggerGiftBurst(_giftBurstOrigin);
        giftSeq = "opening";
        giftSeqT = 0;
      }
      break;
    }
    case "opening": {
      giftSeqT += dt;
      const p = clamp(giftSeqT / GIFT_TIMING.opening);
      _giftTmpPos.copy(_giftStagePos);
      _giftTmpQuat.copy(stageQuat);
      const ap = clamp(p / 0.16);            // 先微微下压蓄力
      const op = clamp((p - 0.16) / 0.84);   // 再“啵”地弹开
      giftLidP = p < 0.16 ? 0 : clamp(easeOutBack(op), 0, 1.06);
      hoverY = p < 0.16 ? -Math.sin(ap * Math.PI) * 0.05 : Math.sin(op * Math.PI) * 0.08;
      scaleOut = m.scale * (1 + Math.sin(op * Math.PI) * 0.04);
      g.glowMat.opacity = smoothstep(0.12, 0.8, p) * (0.7 + 0.15 * Math.sin(time * 9));
      g.beamMat.opacity = smoothstep(0.1, 0.85, p) * (0.8 + 0.12 * Math.sin(time * 8));
      if (p >= 1) {
        giftLidP = 1;
        g.photoMat.map = giftPhotoTextures[giftPhotoIdx] || g.photoMat.map;
        g.photoMat.needsUpdate = true;
        flashGiftStage(0.35, 520);
        giftSeq = "reveal";
        giftSeqT = 0;
      }
      break;
    }
    case "reveal": {
      giftSeqT += dt;
      const p = clamp(giftSeqT / GIFT_TIMING.reveal);
      _giftTmpPos.copy(_giftStagePos);
      _giftTmpQuat.copy(stageQuat);
      giftLidP = 1;
      giftPhotoP = clamp(easeOutBack(clamp(p / 0.9)), 0, 1.06);
      g.glowMat.opacity = 0.5 + 0.22 * Math.sin(time * 6);
      g.beamMat.opacity = 0.95 + 0.12 * Math.sin(time * 5);
      if (p >= 1) {
        giftPhotoP = 1;
        giftSeq = "hold";
        giftSeqT = 0;
        flashGiftStage(0.7, 950);
      }
      break;
    }
    case "hold": {
      _giftTmpPos.copy(_giftStagePos);
      _giftTmpQuat.copy(stageQuat);
      giftLidP = 1;
      hoverY = Math.sin(time * 1.25) * 0.045;
      giftPhotoP = 1 + Math.sin(time * 1.1) * 0.01;
      g.glowMat.opacity = 0.4 + 0.12 * Math.sin(time * 3.2);
      g.beamMat.opacity = 0.72 + 0.1 * Math.sin(time * 2.6 + g.phase);
      break;
    }
    case "closing": {
      giftSeqT += dt;
      const p = clamp(giftSeqT / GIFT_TIMING.closing);
      _giftTmpPos.copy(_giftStagePos);
      _giftTmpQuat.copy(stageQuat);
      giftPhotoP = giftCloseFromPhoto * (1 - easeInCubic(clamp(p / 0.52)));
      giftLidP = giftCloseFromLid * (1 - easeInOutCubic(clamp((p - 0.42) / 0.58)));
      g.glowMat.opacity = (1 - p) * 0.4;
      g.beamMat.opacity = (1 - p) * 0.6;
      if (p >= 1) {
        giftPhotoP = 0;
        giftLidP = 0;
        giftReturnFromPos.copy(_giftStagePos);
        giftReturnFromQuat.copy(stageQuat);
        giftReturnFromScale = m.scale;
        giftPhotoGroupHidden(g);
        giftSeq = "returning";
        giftSeqT = 0;
      }
      break;
    }
    case "returning": {
      giftSeqT += dt;
      const p = clamp(giftSeqT / GIFT_TIMING.returning);
      const e = easeInOutCubic(p);
      _giftCtrlPos.copy(giftReturnFromPos).lerp(_giftHomePos, 0.5);
      _giftCtrlPos.y += 1.5;
      quadBezier(giftReturnFromPos, _giftCtrlPos, _giftHomePos, e, _giftTmpPos);
      _giftTmpQuat.copy(giftReturnFromQuat).slerp(_giftHomeQuat, smoothstep(0, 1, e));
      _giftSpinQ.setFromAxisAngle(_giftAxisY, -Math.sin(e * Math.PI) * 0.28);
      _giftTmpQuat.multiply(_giftSpinQ);
      const s = lerp(giftReturnFromScale, homeScale, e);
      giftLidP = 0;
      giftPhotoP = 0;
      g.glowMat.opacity = 0;
      g.beamMat.opacity = 0;
      if (p >= 1) {
        // 回到树上原位
        treeRoot.add(g.group);
        g.group.position.copy(g.homePos);
        g.group.quaternion.copy(g.homeQuat);
        g.group.scale.setScalar(g.homeScale);
        giftPhotoGroupHidden(g);
        g.lidPivot.rotation.x = 0;
        g.lidPivot.position.y = 0.5;
        giftSeq = "idle";
        giftSeqT = 0;
        giftFeaturedIdx = -1;
        closeGiftStageDom();
        returned = true;
      } else {
        g.group.position.copy(_giftTmpPos);
        g.group.quaternion.copy(_giftTmpQuat);
        g.group.scale.setScalar(s);
      }
      break;
    }
  }

  if (returned || giftSeq === "returning") return;

  // —— 应用礼盒整体位姿 ——
  g.group.position.copy(_giftTmpPos);
  g.group.position.y += hoverY;
  g.group.quaternion.copy(_giftTmpQuat);
  if (giftSeq !== "summon") {
    // 在镜头前悬浮时极轻微地摇摆，更有生命感
    g.group.rotateZ(Math.sin(time * 0.9 + g.phase) * 0.014);
    g.group.rotateX(Math.sin(time * 0.7 + g.phase) * 0.012);
  }
  g.group.scale.setScalar(scaleOut);

  // —— 盒盖：向后上方翻开（负角度才是向上抬起）——
  g.lidPivot.rotation.x = -giftLidP * 2.05;
  g.lidPivot.position.y = 0.5 + giftLidP * 0.14;

  // —— 照片：从盒中升起、由小变大展开并飘到盒前 ——
  const pe = clamp(giftPhotoP, 0, 1.06);
  g.photoGroup.visible = pe > 0.015;
  if (g.photoGroup.visible) {
    const pp = clamp(pe, 0, 1);
    const rise = lerp(0.5, GIFT_PHOTO_RISE, smoothstep(0, 1, pp));
    const zOut = lerp(-0.06, GIFT_PHOTO_Z, smoothstep(0.12, 0.72, pp));
    const pop = 1 + Math.sin(pp * Math.PI) * 0.06;
    const sc = Math.max(0.001, lerp(0.32, m.photoScale, easeOutCubic(pp)) * pop);
    g.photoGroup.position.set(0, rise, zOut);
    g.photoGroup.scale.setScalar(sc);
    g.photoGroup.quaternion.identity();   // 礼盒整体已正对镜头，照片本地不旋转即面向镜头
    g.photoMat.opacity = clamp(smoothstep(0.02, 0.34, pp));
    g.haloMat.opacity = clamp(smoothstep(0.15, 0.85, pp)) * (0.55 + 0.18 * Math.sin(time * 2.4 + g.phase));
  } else {
    g.photoMat.opacity = 0;
    g.haloMat.opacity = 0;
  }

  // 盒后光柱随照片升起而舒展（宽于照片，从两侧与上方透出金色光晕）
  const grow = smoothstep(0.05, 0.9, clamp(giftPhotoP, 0, 1));
  g.beam.position.set(0, 1.05 + grow * 0.5, -0.18);
  g.beam.scale.set(2.6 + grow * 2.8, 2.8 + grow * 2.6, 1);
}

/** 收起礼盒里的照片（隐藏并归零） */
function giftPhotoGroupHidden(g) {
  giftPhotoP = 0;
  g.photoGroup.visible = false;
  g.photoMat.opacity = 0;
  g.haloMat.opacity = 0;
}

/* ============================================================
   四·七、手指手势舞台：祝福文字（1/2 指）与响指烟花秀（3D 火树银花）
   ============================================================ */
const WORD_PHRASES = {
  merry: {
    chars: "圣诞节快乐",
    eyebrow: "✦ MERRY CHRISTMAS ✦",
    sub: "愿这束星光，把祝福送到你身边",
  },
  happy: {
    chars: "天天开心",
    eyebrow: "✦ HAPPY EVERY DAY ✦",
    sub: "愿你每一天，都有好心情",
  },
};

let oneCur = 0, twoCur = 0;
let wordShown = "";
let wordStageEls = null;
let wordFlakesBuilt = false;

function getWordStageEls() {
  if (!wordStageEls) {
    wordStageEls = {
      stage: document.getElementById("word-stage"),
      eyebrow: document.getElementById("word-stage-eyebrow"),
      title: document.getElementById("word-stage-title"),
      sub: document.getElementById("word-stage-sub"),
      flash: document.getElementById("word-stage-flash"),
      flakes: document.getElementById("word-stage-flakes"),
      rule: document.querySelector(".word-stage__rule"),
    };
  }
  return wordStageEls;
}

function buildWordFlakes() {
  const els = getWordStageEls();
  if (wordFlakesBuilt || !els.flakes) return;
  wordFlakesBuilt = true;
  const glyphs = ["❄", "✦", "✧", "·", "❉"];
  for (let i = 0; i < 20; i++) {
    const s = document.createElement("span");
    s.className = "word-stage__flake";
    s.textContent = glyphs[i % glyphs.length];
    s.style.left = `${rand(2, 96)}%`;
    s.style.setProperty("--sz", `${rand(10, 22)}px`);
    s.style.setProperty("--dur", `${rand(7, 14)}s`);
    s.style.setProperty("--delay", `${rand(-12, 0)}s`);
    s.style.setProperty("--drift", `${rand(-70, 70)}px`);
    s.style.setProperty("--rot", `${rand(-220, 220)}deg`);
    els.flakes.appendChild(s);
  }
}

function showWordStage(theme) {
  const els = getWordStageEls();
  const data = WORD_PHRASES[theme];
  if (!els.stage || !data) return;
  buildWordFlakes();
  els.stage.dataset.theme = theme;
  els.eyebrow.textContent = data.eyebrow;
  els.sub.textContent = data.sub;

  // 逐字拆开，让每个字单独入场、单独流光
  els.title.textContent = "";
  const chars = [...data.chars];
  const fs = Math.min(80 / chars.length, 27);   // 5 字≈16vw，4 字≈20vw，铺满屏幕宽度
  els.title.style.fontSize = `min(${fs.toFixed(2)}vw, 28vh)`;
  chars.forEach((ch, i) => {
    const wrap = document.createElement("span");
    wrap.className = "word-stage__char";
    const glyph = document.createElement("span");
    glyph.className = "word-stage__glyph";
    glyph.textContent = ch;
    glyph.style.setProperty("--i", i);
    wrap.appendChild(glyph);
    els.title.appendChild(wrap);
  });

  els.stage.classList.add("is-visible");
  els.stage.setAttribute("aria-hidden", "false");

  els.title.querySelectorAll(".word-stage__char").forEach((el, i) => {
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([
      { opacity: 0, transform: "translateY(0.55em) scale(0.55) rotateX(72deg)", filter: "blur(16px)" },
      { opacity: 1, transform: "translateY(0) scale(1) rotateX(0deg)", filter: "blur(0)" },
    ], {
      duration: 950,
      delay: 110 + i * 115,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "both",
    });
  });
  if (els.eyebrow) {
    els.eyebrow.getAnimations().forEach((a) => a.cancel());
    els.eyebrow.animate([
      { opacity: 0, transform: "translateY(12px)", letterSpacing: "0.85em" },
      { opacity: 1, transform: "translateY(0)", letterSpacing: "0.52em" },
    ], { duration: 850, delay: 60, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" });
  }
  if (els.rule) {
    els.rule.getAnimations().forEach((a) => a.cancel());
    els.rule.animate([
      { opacity: 0, transform: "scaleX(0.25)" },
      { opacity: 1, transform: "scaleX(1)" },
    ], { duration: 900, delay: 450, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" });
  }
  if (els.sub) {
    els.sub.getAnimations().forEach((a) => a.cancel());
    els.sub.animate([
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 800, delay: 620, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" });
  }
  if (els.flash) {
    els.flash.getAnimations().forEach((a) => a.cancel());
    els.flash.animate([
      { opacity: 0 },
      { opacity: 0.85, offset: 0.2 },
      { opacity: 0 },
    ], { duration: 1000, easing: "ease-out" });
  }
}

function hideWordStage() {
  const els = getWordStageEls();
  if (!els.stage) return;
  els.stage.classList.remove("is-visible");
  els.stage.setAttribute("aria-hidden", "true");
}

/* ============================================================
   四·八、1 指 / 2 指 3D 祝福文字特效（柔美清透版）
   —— 立体发光字牌逐字飞入落位（清晰可读）+ 星屑闪烁点缀 +
      漂浮 3D 爱心、梦幻光斑、倾斜光环与柔光晕，随镜头悬浮正前方。
   ============================================================ */
const WORD3D_DEFS = {
  merry: {
    chars: "圣诞节快乐",
    palette: [0xfffaf0, 0xffe6cc, 0xffd0b8, 0xfff6fb, 0xffdcc2],
    gradTop: "#fffaf2",
    gradMid: "#ffd6b0",
    gradBot: "#ffaec8",
    charGlow: "rgba(255,168,156,0.95)",
    glowInner: "rgba(255,236,216,0.85)",
    glowMid: "rgba(255,182,172,0.30)",
    glowOuter: "rgba(255,150,170,0)",
    ringColor: 0xffd2c4,
    sparkColors: [0xfff0dc, 0xffd8c2, 0xffc4da, 0xffffff, 0xffe4b8],
    heartColors: [0xffa8c8, 0xffc8dc, 0xffdca8, 0xfff0f6, 0xffb8d8],
    bokehColors: [0xffd9c2, 0xffc2d8, 0xfff0dc, 0xffe2b8, 0xfff6fb],
  },
  happy: {
    chars: "天天开心",
    palette: [0xfff7fc, 0xffcce6, 0xffaad4, 0xffffff, 0xffd8f0],
    gradTop: "#fff8fd",
    gradMid: "#ffb6da",
    gradBot: "#d4a8ff",
    charGlow: "rgba(255,140,208,0.95)",
    glowInner: "rgba(255,226,244,0.85)",
    glowMid: "rgba(255,150,206,0.30)",
    glowOuter: "rgba(255,120,190,0)",
    ringColor: 0xffb8dc,
    sparkColors: [0xffd8f0, 0xfff5fb, 0xffa8d2, 0xffe4b8, 0xffffff],
    heartColors: [0xff8fc0, 0xffb3d6, 0xffd0e8, 0xd9b8ff, 0xfff0f8],
    bokehColors: [0xffc2e0, 0xffd9ee, 0xdcc8ff, 0xfff2fa, 0xffe0c8],
  },
};
let word3DRoot = null, word3DBackdrop = null;
const word3DThemes = {};
let word3DTheme = "";
let word3DReveal = 0;

const WORD_TEXT_VERT = `
  attribute vec3 aColor;
  attribute vec3 aScatter;
  attribute float aSize;
  attribute float aLetter;
  attribute float aPhase;
  uniform float uReveal;
  uniform float uTime;
  uniform float uDpr;
  uniform float uScale;
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vColor = aColor;
    vStar = smoothstep(1.7, 2.3, aSize);
    float delay = aLetter * 0.42 + aPhase * 0.05;
    float t = clamp((uReveal - delay) / 0.5, 0.0, 1.0);
    float ease = 1.0 - pow(1.0 - t, 3.0);
    vec3 p = mix(aScatter, position, clamp(ease, 0.0, 1.0));
    p.y += sin(uTime * 1.8 + p.x * 1.4 + aPhase * 2.2) * 0.03;
    p.z += cos(uTime * 1.5 + p.x * 1.1 + aPhase * 1.7) * 0.05;
    float tw = 0.5 + 0.5 * sin(uTime * 3.2 + aPhase * 20.0);
    vAlpha = ease * (0.55 + 0.45 * tw) * uOpacity;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uDpr * (uScale / max(-mv.z, 0.5)) * (0.8 + 0.4 * tw);
    gl_Position = projectionMatrix * mv;
  }
`;

const WORD_SPARK_VERT = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uReveal;
  uniform float uTime;
  uniform float uDpr;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vColor = aColor;
    vStar = smoothstep(1.9, 2.7, aSize);
    float burst = smoothstep(0.0, 0.85, uReveal);
    vec3 p = position;
    p.xy *= mix(0.35, 1.0, burst);
    p.y += sin(uTime * 0.8 + aPhase * 6.2831) * 0.18;
    p.z += cos(uTime * 0.65 + aPhase * 4.0) * 0.24;
    float tw = 0.5 + 0.5 * sin(uTime * 2.4 + aPhase * 19.0);
    vAlpha = burst * (0.3 + 0.7 * tw) * smoothstep(0.0, 0.3, uReveal);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uDpr * (uScale / max(-mv.z, 0.5)) * (0.7 + 0.5 * tw);
    gl_Position = projectionMatrix * mv;
  }
`;

const WORD_BOKEH_VERT = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uReveal;
  uniform float uTime;
  uniform float uDpr;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vec3 p = position;
    p.x += sin(uTime * 0.24 + aPhase * 6.2831) * 0.28;
    p.y += sin(uTime * 0.33 + aPhase * 4.2) * 0.24;
    p.z += cos(uTime * 0.2 + aPhase * 5.0) * 0.32;
    float tw = 0.5 + 0.5 * sin(uTime * 1.1 + aPhase * 12.0);
    vAlpha = smoothstep(0.0, 0.7, uReveal) * (0.18 + 0.24 * tw);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uDpr * (uScale / max(-mv.z, 0.5)) * (0.85 + 0.3 * tw);
    gl_Position = projectionMatrix * mv;
  }
`;

const WORD_BOKEH_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.04, d);
    float ring = smoothstep(0.5, 0.37, d) * smoothstep(0.18, 0.33, d) * 0.32;
    gl_FragColor = vec4(vColor, (soft * soft * 0.82 + ring) * clamp(vAlpha, 0.0, 1.0));
  }
`;

const WORD_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.17, 0.0, d);
    float glow = pow(smoothstep(0.5, 0.0, d), 1.35);
    vec2 q = abs(uv);
    float star = (smoothstep(0.075, 0.0, q.x) * smoothstep(0.5, 0.0, q.y)
                + smoothstep(0.075, 0.0, q.y) * smoothstep(0.5, 0.0, q.x)) * vStar * 0.55;
    vec3 lit = mix(vColor, vec3(1.0), core * 0.45 + star * 0.4);
    gl_FragColor = vec4(lit, (core * 0.85 + glow * 0.58 + star) * clamp(vAlpha, 0.0, 1.0));
  }
`;

/** 把单个汉字画成清晰柔美的渐变字牌贴图（带柔和外发光与珍珠白高光边） */
function makeWordCharTexture(ch, def) {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.font = `900 196px "Microsoft YaHei","PingFang SC","Heiti SC","SimHei","Noto Sans SC",sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const grad = ctx.createLinearGradient(0, 34, 0, 224);
  grad.addColorStop(0, def.gradTop);
  grad.addColorStop(0.5, def.gradMid);
  grad.addColorStop(1, def.gradBot);
  // 柔光外晕
  ctx.save();
  ctx.shadowColor = def.charGlow;
  ctx.shadowBlur = 26;
  ctx.fillStyle = grad;
  ctx.fillText(ch, 128, 132);
  ctx.restore();
  // 清晰主体（再画一遍去掉阴影，边缘锐利）
  ctx.fillStyle = grad;
  ctx.fillText(ch, 128, 132);
  // 顶部珍珠白高光描边，增添精致感
  ctx.save();
  const hl = ctx.createLinearGradient(0, 36, 0, 142);
  hl.addColorStop(0, "rgba(255,255,255,0.92)");
  hl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.strokeStyle = hl;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = "round";
  ctx.strokeText(ch, 128, 132);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 立体小爱心几何体（供 3D 漂浮爱心使用） */
let _wordHeartGeo = null;
function wordHeartGeometry() {
  if (_wordHeartGeo) return _wordHeartGeo;
  const shape = new THREE.Shape();
  const S = 0.011;
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3) * S;
    const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) * S;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  _wordHeartGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2,
  });
  _wordHeartGeo.center();
  return _wordHeartGeo;
}

/** 把单个汉字画到离屏画布并采样为归一化点集（用于字面上闪烁的细碎星屑） */
function sampleWordGlyph(ch, cellPx, step) {
  const c = document.createElement("canvas");
  c.width = c.height = cellPx;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, cellPx, cellPx);
  ctx.fillStyle = "#fff";
  ctx.font = `900 ${Math.round(cellPx * 0.8)}px "Microsoft YaHei","PingFang SC","Heiti SC","SimHei","Noto Sans SC",sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ch, cellPx / 2, cellPx / 2 + cellPx * 0.015);
  const data = ctx.getImageData(0, 0, cellPx, cellPx).data;
  const pts = [];
  const jitter = (step / cellPx) * 0.32;
  for (let y = 0; y < cellPx; y += step) {
    for (let x = 0; x < cellPx; x += step) {
      const a = data[(y * cellPx + x) * 4 + 3];
      if (a > 110) {
        pts.push({
          u: (x / cellPx - 0.5) + rand(-jitter, jitter),
          v: -(y / cellPx - 0.5) + rand(-jitter, jitter),
        });
      }
    }
  }
  return pts;
}

function buildWord3DFx() {
  word3DRoot = new THREE.Group();
  word3DRoot.visible = false;
  scene.add(word3DRoot);

  // 柔和暗紫梦境暗角：压在文字后方、圣诞树前方，让字迹清晰突出又保留梦幻氛围
  const backdropMat = new THREE.MeshBasicMaterial({
    map: radialTexture("rgba(6,7,22,0.97)", "rgba(12,10,32,0.84)", "rgba(12,10,32,0)"),
    transparent: true, opacity: 0, depthWrite: false,
  });
  const backdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backdropMat);
  backdropMesh.position.z = -0.8;
  word3DRoot.add(backdropMesh);
  word3DBackdrop = { mesh: backdropMesh, mat: backdropMat };

  Object.keys(WORD3D_DEFS).forEach((theme) => {
    const def = WORD3D_DEFS[theme];
    const chars = [...def.chars];
    const n = chars.length;
    const group = new THREE.Group();
    word3DRoot.add(group);

    // ① 清晰可读的 3D 发光字牌（每个字一张独立贴图，可单独飞入与 3D 摇摆）
    const charGeo = new THREE.PlaneGeometry(1.06, 1.06);
    const charItems = [];
    chars.forEach((ch, k) => {
      const tex = makeWordCharTexture(ch, def);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const glowMat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      });
      const holder = new THREE.Group();
      const glowMesh = new THREE.Mesh(charGeo, glowMat);
      glowMesh.scale.setScalar(1.08);
      glowMesh.position.z = -0.03;
      const mesh = new THREE.Mesh(charGeo, mat);
      holder.add(glowMesh, mesh);
      holder.position.set(k - (n - 1) / 2, 0, 0);
      group.add(holder);
      charItems.push({
        holder, mat, glowMat, tex,
        baseX: k - (n - 1) / 2,
        scatter: new THREE.Vector3(rand(-2.2, 2.2) + (k - (n - 1) / 2) * 0.5, rand(-1.5, 1.5), rand(-2.4, 2.4)),
        delay: (k / Math.max(1, n - 1)) * 0.42,
        phase: rand(0, Math.PI * 2),
      });
    });

    // ② 字面上的细碎星屑（稀疏、小巧，只做闪烁点缀不糊字）
    const pos = [], col = [], scatter = [], size = [], letter = [], phase = [];
    const palette = def.palette.map((hex) => new THREE.Color(hex));
    chars.forEach((ch, k) => {
      const glyphPts = sampleWordGlyph(ch, 220, 7);
      glyphPts.forEach((gp) => {
        const x = (k - (n - 1) / 2) + gp.u * 0.94;
        const y = gp.v * 0.94;
        const z = rand(-0.1, 0.1);
        pos.push(x, y, z);
        const az = rand(0, Math.PI * 2);
        const el = rand(-0.75, 0.75);
        const rr = rand(1.6, 3.4);
        scatter.push(
          x * 0.35 + Math.cos(az) * Math.cos(el) * rr,
          Math.sin(el) * rr + y * 0.6,
          Math.sin(az) * Math.cos(el) * rr * 1.2
        );
        const c = palette[(Math.random() * palette.length) | 0];
        const w = rand(0.75, 1.0);
        col.push(c.r * w, c.g * w, c.b * w);
        size.push(Math.random() < 0.07 ? rand(1.6, 2.2) : rand(0.55, 1.05));
        letter.push(k / Math.max(1, n - 1));
        phase.push(Math.random());
      });
    });
    const textGeo = new THREE.BufferGeometry();
    textGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    textGeo.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(col), 3));
    textGeo.setAttribute("aScatter", new THREE.BufferAttribute(new Float32Array(scatter), 3));
    textGeo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(size), 1));
    textGeo.setAttribute("aLetter", new THREE.BufferAttribute(new Float32Array(letter), 1));
    textGeo.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(phase), 1));
    const textUniforms = {
      uReveal: { value: 0 },
      uTime: { value: 0 },
      uDpr: { value: DPR_CAP },
      uScale: { value: 34 },
      uOpacity: { value: 0.9 },
    };
    const textPts = new THREE.Points(textGeo, new THREE.ShaderMaterial({
      uniforms: textUniforms, vertexShader: WORD_TEXT_VERT, fragmentShader: WORD_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    textPts.frustumCulled = false;
    group.add(textPts);

    // ③ 环绕星芒（文字四周的漂浮小亮点）
    const SN = 200;
    const sPos = new Float32Array(SN * 3), sCol = new Float32Array(SN * 3);
    const sSize = new Float32Array(SN), sPhase = new Float32Array(SN);
    const sparkPalette = def.sparkColors.map((hex) => new THREE.Color(hex));
    const halfW = n / 2 + 1.4;
    for (let i = 0; i < SN; i++) {
      sPos[i * 3] = rand(-halfW, halfW);
      sPos[i * 3 + 1] = rand(-1.35, 1.35);
      sPos[i * 3 + 2] = rand(-1.5, 1.5);
      const c = sparkPalette[(Math.random() * sparkPalette.length) | 0];
      const w = rand(0.6, 1.0);
      sCol[i * 3] = c.r * w; sCol[i * 3 + 1] = c.g * w; sCol[i * 3 + 2] = c.b * w;
      sSize[i] = Math.random() < 0.12 ? rand(2.0, 2.8) : rand(0.75, 1.55);
      sPhase[i] = Math.random();
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    sparkGeo.setAttribute("aColor", new THREE.BufferAttribute(sCol, 3));
    sparkGeo.setAttribute("aSize", new THREE.BufferAttribute(sSize, 1));
    sparkGeo.setAttribute("aPhase", new THREE.BufferAttribute(sPhase, 1));
    const sparkUniforms = {
      uReveal: { value: 0 },
      uTime: { value: 0 },
      uDpr: { value: DPR_CAP },
      uScale: { value: 30 },
    };
    const sparkPts = new THREE.Points(sparkGeo, new THREE.ShaderMaterial({
      uniforms: sparkUniforms, vertexShader: WORD_SPARK_VERT, fragmentShader: WORD_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparkPts.frustumCulled = false;
    group.add(sparkPts);

    // ④ 梦幻光斑（柔焦圆形珍珠光球）
    const BN = 42;
    const bPos = new Float32Array(BN * 3), bCol = new Float32Array(BN * 3);
    const bSize = new Float32Array(BN), bPhase = new Float32Array(BN);
    const bokehPalette = def.bokehColors.map((hex) => new THREE.Color(hex));
    for (let i = 0; i < BN; i++) {
      bPos[i * 3] = rand(-(n / 2 + 2.2), n / 2 + 2.2);
      bPos[i * 3 + 1] = rand(-1.55, 1.55);
      bPos[i * 3 + 2] = rand(-1.6, 1.6);
      const c = bokehPalette[(Math.random() * bokehPalette.length) | 0];
      bCol[i * 3] = c.r; bCol[i * 3 + 1] = c.g; bCol[i * 3 + 2] = c.b;
      bSize[i] = rand(5.0, 11.0);
      bPhase[i] = Math.random();
    }
    const bokehGeo = new THREE.BufferGeometry();
    bokehGeo.setAttribute("position", new THREE.BufferAttribute(bPos, 3));
    bokehGeo.setAttribute("aColor", new THREE.BufferAttribute(bCol, 3));
    bokehGeo.setAttribute("aSize", new THREE.BufferAttribute(bSize, 1));
    bokehGeo.setAttribute("aPhase", new THREE.BufferAttribute(bPhase, 1));
    const bokehUniforms = {
      uReveal: { value: 0 },
      uTime: { value: 0 },
      uDpr: { value: DPR_CAP },
      uScale: { value: 13 },
    };
    const bokehPts = new THREE.Points(bokehGeo, new THREE.ShaderMaterial({
      uniforms: bokehUniforms, vertexShader: WORD_BOKEH_VERT, fragmentShader: WORD_BOKEH_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    bokehPts.frustumCulled = false;
    group.add(bokehPts);

    // ⑤ 漂浮 3D 立体小爱心（围绕文字缓慢公转、上下浮动）
    const heartGeo = wordHeartGeometry();
    const hearts = [];
    const HN = 9;
    for (let i = 0; i < HN; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: def.heartColors[i % def.heartColors.length],
        transparent: true, opacity: 0, toneMapped: false,
      });
      const mesh = new THREE.Mesh(heartGeo, mat);
      group.add(mesh);
      hearts.push({
        mesh, mat,
        rx: n / 2 + rand(0.9, 2.3),
        ry: rand(0.7, 1.25),
        rz: rand(0.8, 1.5),
        speed: rand(0.28, 0.62) * (Math.random() < 0.5 ? -1 : 1),
        phase: rand(0, Math.PI * 2),
        baseScale: rand(0.42, 0.8),
        tiltSpeed: rand(0.8, 1.8),
      });
    }

    // ⑥ 背后主题色柔光
    const glowMat = new THREE.SpriteMaterial({
      map: radialTexture(def.glowInner, def.glowMid, def.glowOuter),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.set(0, 0, -0.9);
    glow.scale.set(n * 0.95 + 2.6, 3.6, 1);
    group.add(glow);

    // ⑦ 两道倾斜丝带光环，环绕文字缓慢反向旋转
    const ringMats = [];
    const rings = [];
    const ringR = n / 2 + 0.7;
    const ringConf = [
      { rx: 1.18, ry: 0.25, speed: 0.35, scale: 1.0, tube: 0.024 },
      { rx: 0.82, ry: -0.55, speed: -0.22, scale: 0.86, tube: 0.018 },
    ];
    ringConf.forEach((rc) => {
      const mat = new THREE.MeshBasicMaterial({
        color: def.ringColor, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR * rc.scale, rc.tube, 8, 120), mat);
      ring.rotation.x = rc.rx;
      ring.rotation.y = rc.ry;
      ring.userData.speed = rc.speed;
      ring.userData.baseRx = rc.rx;
      ring.userData.baseRy = rc.ry;
      group.add(ring);
      ringMats.push(mat);
      rings.push(ring);
    });

    group.visible = false;
    word3DThemes[theme] = {
      group, charItems, textUniforms, sparkUniforms, bokehUniforms, glowMat, ringMats, rings, hearts, n,
    };
  });
}

function triggerWord3D(theme) {
  if (!word3DRoot || !word3DThemes[theme]) return;
  word3DTheme = theme;
  Object.entries(word3DThemes).forEach(([key, t]) => { t.group.visible = (key === theme); });
  // 新主题从“聚拢”状态开始逐字飞入；直接切换主题时缩短重新入场时间
  word3DReveal = Math.min(word3DReveal, 0.25);
  word3DRoot.visible = true;
}

function stopWord3D() {
  word3DTheme = "";
}

function updateWord3DFx(dt, time) {
  if (!word3DRoot) return;
  const target = word3DTheme ? 1 : 0;
  const rate = word3DTheme ? 3.6 : 7.5;
  word3DReveal += (target - word3DReveal) * (1 - Math.exp(-dt * rate));
  if (!word3DTheme && word3DReveal < 0.015) {
    word3DRoot.visible = false;
    Object.values(word3DThemes).forEach((t) => { t.group.visible = false; });
    return;
  }
  word3DRoot.visible = true;

  // 舞台悬浮在镜头正前方（随视角始终正对观众）
  const D = 5.4;
  const aspect = camera.aspect || (window.innerWidth / Math.max(1, window.innerHeight));
  const visH = 2 * D * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const visW = visH * aspect;
  _giftStagePos.set(0, 0.18, -D).applyQuaternion(camera.quaternion).add(camera.position);
  word3DRoot.position.copy(_giftStagePos);
  word3DRoot.quaternion.copy(camera.quaternion);
  if (word3DBackdrop) {
    word3DBackdrop.mesh.scale.set(visW * 1.42, visH * 1.28, 1);
    word3DBackdrop.mat.opacity = word3DReveal * 0.95;
  }

  Object.values(word3DThemes).forEach((t) => {
    if (!t.group.visible) return;
    const textH = Math.min(visH * 0.38, (visW * 0.84) / t.n);
    t.group.scale.setScalar(textH);
    // 轻微 3D 摇摆，让字牌厚度、爱心与光环更有空间感
    t.group.rotation.set(
      Math.sin(time * 0.45 + 0.5) * 0.06,
      Math.sin(time * 0.55) * 0.15,
      Math.sin(time * 0.4) * 0.012
    );

    // 字牌：逐字飞入、错落漂浮、3D 轻微摇摆
    t.charItems.forEach((c) => {
      const tt = clamp((word3DReveal - c.delay) / 0.5, 0.0, 1.0);
      const ease = 1 - Math.pow(1 - tt, 3);
      const pop = ease + Math.sin(tt * Math.PI) * 0.07;
      const op = clamp(tt * 1.7, 0, 1);
      c.holder.visible = op > 0.01;
      if (!c.holder.visible) return;
      const back = 1 - ease;
      c.holder.position.set(
        c.baseX + c.scatter.x * back,
        c.scatter.y * back + Math.sin(time * 1.5 + c.phase) * 0.035,
        c.scatter.z * back + Math.sin(time * 1.2 + c.phase) * 0.06
      );
      c.holder.scale.setScalar(0.55 + 0.45 * pop);
      c.holder.rotation.set(
        c.scatter.y * back * 0.55 + Math.sin(time * 0.7 + c.phase) * 0.07,
        c.scatter.x * back * 0.8 + Math.sin(time * 0.8 + c.phase) * 0.16,
        c.scatter.x * back * 0.3 + Math.sin(time * 0.6 + c.phase) * 0.02
      );
      c.mat.opacity = op;
      c.glowMat.opacity = op * 0.5;
    });

    t.textUniforms.uTime.value = time;
    t.textUniforms.uReveal.value = word3DReveal;
    t.textUniforms.uOpacity.value = 0.9;
    t.sparkUniforms.uTime.value = time;
    t.sparkUniforms.uReveal.value = word3DReveal;
    t.bokehUniforms.uTime.value = time;
    t.bokehUniforms.uReveal.value = word3DReveal;
    t.glowMat.opacity = word3DReveal * (0.55 + 0.12 * Math.sin(time * 1.6));

    // 漂浮立体小爱心
    t.hearts.forEach((h) => {
      const a = time * h.speed + h.phase;
      const show = smoothstep(0.05, 0.45, word3DReveal);
      h.mat.opacity = show * 0.95;
      h.mesh.visible = show > 0.01;
      if (!h.mesh.visible) return;
      h.mesh.position.set(
        Math.cos(a) * h.rx,
        Math.sin(a * 1.3 + h.phase) * h.ry * 0.5 + Math.sin(time * 0.9 + h.phase) * 0.28,
        Math.sin(a) * h.rz
      );
      h.mesh.scale.setScalar(h.baseScale * (0.45 + 0.55 * show) * (1 + 0.08 * Math.sin(time * 2.1 + h.phase)));
      h.mesh.rotation.set(
        Math.sin(time * 0.9 + h.phase) * 0.45,
        time * h.tiltSpeed + h.phase,
        Math.sin(a + h.phase) * 0.35
      );
    });

    t.rings.forEach((ring, i) => {
      ring.rotation.z += dt * ring.userData.speed;
      ring.rotation.x = ring.userData.baseRx + Math.sin(time * 0.4 + i * 1.3) * 0.08;
      t.ringMats[i].opacity = word3DReveal * (0.32 + 0.14 * Math.sin(time * 1.4 + i * 1.7));
    });
  });
}

/* ============================================================
   响指烟花秀：3D 火树银花（从圣诞树内部与四周发射）
   不占用新画面：直接在世界空间中渲染，保留圣诞树初始画面
   ============================================================ */
const HANABI_MAX = 16000;
const HANABI_DURATION = 12.0;       // 整场演出时长（秒），结束后解锁手势
// 整场烟花编排：覆盖更大的天空范围，加入螺旋星系、土星环、十字裂变、变色牡丹、樱花等新花型，
// 末段为多炮齐发的盛大终场
const HB_SPECIALS = [
  { t: 0.12, type: "sakura", target: [0.8, 8.4, -1.0], from: "tree" },
  { t: 0.5, type: "peony", target: [-7.6, 6.4, 0.5], from: "ground" },
  { t: 0.9, type: "ring", target: [8.0, 7.4, -0.5], from: "ground" },
  { t: 1.3, type: "spiral", target: [-3.4, 8.6, -1.2], from: "tree" },
  { t: 1.7, type: "kamuro", target: [-8.6, 7.4, -1.5], from: "ground" },
  { t: 2.05, type: "heart", target: [3.6, 7.4, 1.0], from: "tree" },
  { t: 2.4, type: "saturn", target: [8.6, 6.8, 0.0], from: "ground" },
  { t: 2.75, type: "crossette", target: [-5.4, 8.2, 0.5], from: "ground" },
  { t: 3.1, type: "dahlia", target: [0.4, 9.0, -1.6], from: "tree" },
  { t: 3.45, type: "willow", target: [-9.2, 5.8, -0.5], from: "ground" },
  { t: 3.8, type: "smiley", target: [5.0, 8.4, 0.6], from: "tree" },
  { t: 4.15, type: "spiral", target: [7.8, 8.0, -0.8], from: "ground" },
  { t: 4.45, type: "doubleRing", target: [-1.8, 8.8, 0.0], from: "tree" },
  { t: 4.8, type: "palm", target: [9.4, 5.4, 0.0], from: "ground" },
  { t: 5.1, type: "sakura", target: [-7.4, 8.4, -0.8], from: "ground" },
  { t: 5.4, type: "strobe", target: [0.6, 8.2, 1.2], from: "tree" },
  { t: 5.75, type: "saturn", target: [-4.4, 7.0, 0.8], from: "tree" },
  { t: 6.05, type: "peony", target: [6.4, 8.6, -0.5], from: "tree" },
  { t: 6.35, type: "heart", target: [-8.2, 6.8, 0.8], from: "ground" },
  { t: 6.65, type: "crossette", target: [8.8, 7.2, -0.8], from: "ground" },
  { t: 6.95, type: "kamuro", target: [2.8, 9.0, -1.4], from: "tree" },
  { t: 7.25, type: "spiral", target: [-6.0, 8.6, -1.0], from: "ground" },
  { t: 7.55, type: "dahlia", target: [4.2, 7.2, 0.8], from: "ground" },
  { t: 7.85, type: "willow", target: [-9.4, 6.2, -0.6], from: "ground" },
  { t: 8.05, type: "willow", target: [9.4, 6.2, -0.6], from: "ground" },
  { t: 8.25, type: "doubleRing", target: [0.0, 9.0, -1.0], from: "tree" },
  { t: 8.45, type: "chrys", target: [-7.6, 7.8, 0.0], from: "ground" },
  { t: 8.5, type: "chrys", target: [7.6, 7.8, 0.0], from: "ground" },
  { t: 8.65, type: "peony", target: [-4.6, 6.6, 0.6], from: "tree" },
  { t: 8.67, type: "peony", target: [4.6, 6.6, 0.6], from: "tree" },
  { t: 8.8, type: "sakura", target: [-2.4, 9.2, -0.8], from: "ground" },
  { t: 8.82, type: "sakura", target: [2.4, 9.2, -0.8], from: "ground" },
  { t: 8.95, type: "spiral", target: [-8.2, 7.0, 0.0], from: "ground" },
  { t: 8.97, type: "spiral", target: [8.2, 7.0, 0.0], from: "ground" },
  { t: 9.1, type: "saturn", target: [0.0, 9.2, 0.0], from: "tree" },
  { t: 9.18, type: "crossette", target: [-5.8, 8.4, 0.0], from: "ground" },
  { t: 9.2, type: "crossette", target: [5.8, 8.4, 0.0], from: "ground" },
  { t: 9.32, type: "strobe", target: [-3.2, 8.0, 1.0], from: "tree" },
  { t: 9.34, type: "strobe", target: [3.2, 8.0, 1.0], from: "tree" },
  { t: 9.46, type: "kamuro", target: [-8.8, 7.4, -0.5], from: "ground" },
  { t: 9.48, type: "kamuro", target: [8.8, 7.4, -0.5], from: "ground" },
  { t: 9.6, type: "heart", target: [0.0, 8.2, 1.0], from: "tree" },
  { t: 9.72, type: "dahlia", target: [-4.2, 8.8, -1.0], from: "ground" },
  { t: 9.74, type: "dahlia", target: [4.2, 8.8, -1.0], from: "ground" },
  { t: 9.86, type: "willow", target: [0.0, 8.8, 0.0], from: "tree" },
];
HB_SPECIALS.sort((a, b) => a.t - b.t);

const HB_COLOR = {
  gold: 0xffd27a, champagne: 0xffe9bd, silver: 0xf2f7ff, white: 0xffffff,
  ruby: 0xff5a6e, sakura: 0xff9fc4, pink: 0xffc4dc, wisteria: 0xb98bff,
  mint: 0x7fffc4, sky: 0x7fd4ff, orange: 0xff9a4d, lemon: 0xfff07a,
};
const HB_PALETTE = [
  HB_COLOR.gold, HB_COLOR.sakura, HB_COLOR.sky, HB_COLOR.wisteria,
  HB_COLOR.mint, HB_COLOR.orange, HB_COLOR.lemon, HB_COLOR.ruby,
  HB_COLOR.champagne, HB_COLOR.silver,
];

const HB_HEAD_VERT = `
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vStar;
  void main() {
    vColor = aColor;
    vStar = smoothstep(4.6, 6.8, aSize);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1));
    gl_Position = projectionMatrix * mv;
  }
`;
const HB_HEAD_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vStar;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.2, 0.0, d);
    float halo = pow(smoothstep(0.5, 0.0, d), 1.4);
    vec2 q = abs(uv);
    float star = (smoothstep(0.06, 0.0, q.x) * smoothstep(0.5, 0.0, q.y)
                + smoothstep(0.06, 0.0, q.y) * smoothstep(0.5, 0.0, q.x)) * vStar * 1.35;
    vec3 lit = vColor * 1.35 + vec3(0.95) * core + vec3(1.0) * star * 0.5;
    gl_FragColor = vec4(lit, min(1.0, core + halo * 0.7 + star));
  }
`;
const HB_TRAIL_VERT = `
  attribute vec3 aColor;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const HB_TRAIL_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 1.0);
  }
`;

const hbParticles = [];
const hbLights = [];
let hbHeads = null, hbTrails = null;
let hbHeadPos, hbHeadCol, hbHeadSize;
let hbTrailPos, hbTrailCol;
const hbHeadUniforms = { uDpr: { value: DPR_CAP } };
let hbLightIdx = 0;
let hbActive = false;
let hbStartTime = 0;
let hbEndTime = 0;
let hbGlowCur = 0;
let hbNextRandomLaunch = 0;
let hbSpecialIdx = 0;
let hbFountainAcc = 0;
let lastFireworksPulseSeen = 0;

const _hbC = new THREE.Color();
const _hbRgbCache = new Map();
function hbRgb(hex) {
  let c = _hbRgbCache.get(hex);
  if (!c) {
    _hbC.setHex(hex);
    c = { r: _hbC.r, g: _hbC.g, b: _hbC.b };
    _hbRgbCache.set(hex, c);
  }
  return c;
}
function hbPickColor() {
  return HB_PALETTE[(Math.random() * HB_PALETTE.length) | 0];
}
function hbPickTwo() {
  const a = hbPickColor();
  let b = hbPickColor();
  if (b === a) b = HB_PALETTE[(HB_PALETTE.indexOf(a) + 3) % HB_PALETTE.length];
  return [a, b];
}

function buildHanabiSystem() {
  const headGeo = new THREE.BufferGeometry();
  hbHeadPos = new Float32Array(HANABI_MAX * 3);
  hbHeadCol = new Float32Array(HANABI_MAX * 3);
  hbHeadSize = new Float32Array(HANABI_MAX);
  headGeo.setAttribute("position", new THREE.BufferAttribute(hbHeadPos, 3).setUsage(THREE.DynamicDrawUsage));
  headGeo.setAttribute("aColor", new THREE.BufferAttribute(hbHeadCol, 3).setUsage(THREE.DynamicDrawUsage));
  headGeo.setAttribute("aSize", new THREE.BufferAttribute(hbHeadSize, 1).setUsage(THREE.DynamicDrawUsage));
  headGeo.setDrawRange(0, 0);
  hbHeads = new THREE.Points(headGeo, new THREE.ShaderMaterial({
    uniforms: hbHeadUniforms,
    vertexShader: HB_HEAD_VERT,
    fragmentShader: HB_HEAD_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  hbHeads.frustumCulled = false;
  hbHeads.renderOrder = 20;
  hbHeads.visible = false;
  scene.add(hbHeads);

  const trailGeo = new THREE.BufferGeometry();
  hbTrailPos = new Float32Array(HANABI_MAX * 2 * 3);
  hbTrailCol = new Float32Array(HANABI_MAX * 2 * 3);
  trailGeo.setAttribute("position", new THREE.BufferAttribute(hbTrailPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute("aColor", new THREE.BufferAttribute(hbTrailCol, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setDrawRange(0, 0);
  hbTrails = new THREE.LineSegments(trailGeo, new THREE.ShaderMaterial({
    vertexShader: HB_TRAIL_VERT,
    fragmentShader: HB_TRAIL_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  hbTrails.frustumCulled = false;
  hbTrails.renderOrder = 19;
  hbTrails.visible = false;
  scene.add(hbTrails);

  // 绽放时的瞬时照明，让树上挂件被烟花照亮
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 60, 1.5);
    l.position.set(0, 6, 0);
    scene.add(l);
    hbLights.push(l);
  }
}

function hbAdd(o) {
  if (hbParticles.length >= HANABI_MAX) return null;
  const col = hbRgb(o.color);
  const life = o.life ?? 1.5;
  const p = {
    x: o.x, y: o.y, z: o.z,
    vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
    r: col.r, g: col.g, b: col.b,
    c2: o.color2 != null ? hbRgb(o.color2) : null,   // 尾段渐变色（变色烟花）
    life, maxLife: life,
    size: o.size ?? 2.2,
    drag: o.drag ?? 1.2,
    gravity: o.gravity ?? 2.2,
    trail: o.trail ?? 0.06,
    glitter: o.glitter ?? 0,
    phase: Math.random() * Math.PI * 2,
    rocket: o.rocket || null,
    split: o.split || null,   // 二次裂变（如十字裂变炮）
    flash: o.flash ? 1 : 0,   // 爆心闪光
  };
  hbParticles.push(p);
  return p;
}

/** 圣诞树当前姿态下的表面点（世界坐标） */
function hbTreeSurfacePoint(t, angle, rFactor = 1.0) {
  const ry = treeRoot ? treeRoot.rotation.y : 0;
  const sc = treeRoot ? treeRoot.scale.x : 1;
  const a = angle - ry;
  const rad = coneRadius(t) * rFactor * sc;
  return {
    x: Math.cos(a) * rad,
    y: (treeRoot ? treeRoot.position.y : 0) + (TREE_BOTTOM + t * TREE_H) * sc,
    z: Math.sin(a) * rad,
  };
}

function hbMakeShellStart(kind) {
  if (kind === "tree") {
    // 直接从圣诞树内部 / 树冠里发射
    const t = rand(0.12, 0.78);
    const angle = rand(0, Math.PI * 2);
    return hbTreeSurfacePoint(t, angle, rand(0.25, 0.78));
  }
  // 从树四周的地面光环发射（范围更广，让烟花从四面八方升空）
  const a = rand(0, Math.PI * 2);
  const r = rand(5.5, 10.2);
  return { x: Math.cos(a) * r, y: TREE_BOTTOM - 0.1, z: Math.sin(a) * r * 0.78 };
}

function hbRandomTarget(fromTree) {
  if (fromTree) {
    return { x: rand(-8.8, 8.8), y: rand(4.2, 9.2), z: rand(-3.4, 3.4) };
  }
  return { x: rand(-11.2, 11.2), y: rand(3.0, 8.8), z: rand(-3.8, 3.8) };
}

function hbLaunchRocket(start, target, type) {
  const g = 2.6;
  const dx = target.x - start.x, dy = target.y - start.y, dz = target.z - start.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const dur = clamp(0.72 + dist * 0.05, 0.8, 1.55);
  const vx = dx / dur;
  const vy = (dy + 0.5 * g * dur * dur) / dur;
  const vz = dz / dur;
  hbAdd({
    x: start.x, y: start.y, z: start.z, vx, vy, vz,
    color: Math.random() < 0.5 ? HB_COLOR.champagne : HB_COLOR.gold,
    life: dur + 0.4, size: 4.2, drag: 0, gravity: g, trail: 0.13,
    rocket: { age: 0, dur, type },
  });
}

function hbSphereDir(i, n, jitter = 0.035) {
  const y = 1 - (i / Math.max(n - 1, 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const th = i * 2.399963229728653;
  return {
    x: Math.cos(th) * r + rand(-jitter, jitter),
    y: y + rand(-jitter, jitter),
    z: Math.sin(th) * r + rand(-jitter, jitter),
  };
}

function hbBasis() {
  let nx = rand(-0.8, 0.8), ny = rand(-0.7, 0.85), nz = rand(-0.8, 0.8);
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  let ux, uy, uz;
  if (Math.abs(ny) > 0.9) {
    ux = 1; uy = 0; uz = 0;
  } else {
    ux = nz; uy = 0; uz = -nx;
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul; uz /= ul;
  }
  const vx = ny * uz - nz * uy;
  const vy = nz * ux - nx * uz;
  const vz = nx * uy - ny * ux;
  return { ux, uy, uz, vx, vy, vz };
}

function hbFlashLight(x, y, z, colorHex, power = 6) {
  if (!hbLights.length) return;
  const l = hbLights[hbLightIdx++ % hbLights.length];
  l.position.set(x, y, z);
  l.color.setHex(colorHex);
  l.intensity = power;
}

/**
 * 在 (x, y, z) 绽放一簇烟花。
 * type: chrys 菊花 / peony 牡丹 / willow 垂柳 / kamuro 冠菊 /
 *       ring 光环 / doubleRing 双色环 / heart 爱心 / smiley 笑脸 /
 *       palm 椰子 / strobe 闪光
 */
function hbBurstAt(x, y, z, type, scale = 1) {
  const kind = type || "chrys";
  const S = scale;
  const [c1, c2] = hbPickTwo();
  hbFlashLight(x, y, z, c1, ((kind === "willow" || kind === "kamuro") ? 18 : 14) * S);

  // 爆心柔光闪光（大而柔的瞬间光团，让绽放更有冲击力）
  if (kind !== "mini") {
    hbAdd({
      x, y, z, color: c1, life: 0.42, size: rand(11, 15) * S,
      drag: 0, gravity: 0, trail: 0, flash: 1,
    });
  }

  if (kind === "mini") {
    // 十字裂变后的子烟花：小型牡丹
    const n = 46;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.05);
      const sp = rand(8.0, 10.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 5 === 0 ? HB_COLOR.white : c1,
        life: rand(1.0, 1.45), size: rand(2.2, 3.2),
        drag: 1.12, gravity: 1.4, trail: 0.08,
        glitter: Math.random() < 0.25 ? 0.9 : 0,
      });
    }
    return;
  }

  if (kind === "peony") {
    // 牡丹：外层大球 + 内层花芯双色
    const n = 260;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.035);
      const sp = rand(10.4, 13.4) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 7 === 0 ? HB_COLOR.white : c1,
        life: rand(1.9, 2.5), size: rand(3.0, 4.8),
        drag: 1.3, gravity: 1.5, trail: 0.075,
        glitter: Math.random() < 0.16 ? 1 : 0,
      });
    }
    for (let i = 0; i < 46; i++) {
      const d = hbSphereDir(i, 46, 0.05);
      const sp = rand(4.4, 6.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: c2, life: rand(1.2, 1.7), size: rand(2.4, 3.4),
        drag: 1.35, gravity: 1.2, trail: 0.06, glitter: 0.4,
      });
    }
  } else if (kind === "sakura") {
    // 樱花：粉白渐变的重瓣花球
    const pinks = [HB_COLOR.sakura, HB_COLOR.pink, HB_COLOR.ruby, HB_COLOR.white];
    const base = pinks[(Math.random() * 3) | 0];
    const n = 250;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.035);
      const sp = rand(10.2, 12.8) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 6 === 0 ? HB_COLOR.white : base,
        color2: HB_COLOR.white,
        life: rand(2.0, 2.7), size: rand(3.0, 4.6),
        drag: 1.28, gravity: 1.1, trail: 0.085,
        glitter: Math.random() < 0.32 ? 0.95 : 0,
      });
    }
    for (let i = 0; i < 70; i++) {
      const d = hbSphereDir(i, 70, 0.05);
      const sp = rand(5.2, 7.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.pink, color2: HB_COLOR.sakura,
        life: rand(1.6, 2.1), size: rand(2.4, 3.4),
        drag: 1.4, gravity: 0.9, trail: 0.07, glitter: 0.35,
      });
    }
  } else if (kind === "dahlia") {
    // 大丽花：内外两层，绽放途中渐变颜色
    const n = 210;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.035);
      const sp = rand(11.2, 13.4) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: c1, color2: c2,
        life: rand(2.1, 2.8), size: rand(3.0, 4.4),
        drag: 1.3, gravity: 1.35, trail: 0.09,
        glitter: Math.random() < 0.22 ? 0.9 : 0,
      });
    }
    for (let i = 0; i < 130; i++) {
      const d = hbSphereDir(i, 130, 0.045);
      const sp = rand(6.4, 8.6) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: c2, color2: c1,
        life: rand(1.7, 2.3), size: rand(2.6, 3.8),
        drag: 1.35, gravity: 1.2, trail: 0.075, glitter: 0.3,
      });
    }
    for (let i = 0; i < 38; i++) {
      const d = hbSphereDir(i, 38, 0.06);
      const sp = rand(2.6, 3.8) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.white, life: rand(1.1, 1.6), size: rand(2.2, 3.0),
        drag: 1.5, gravity: 0.8, trail: 0.05, glitter: 0.5,
      });
    }
  } else if (kind === "willow") {
    // 垂柳：金 / 香槟 / 银 长尾下垂，满带闪烁余烬
    const cols = [HB_COLOR.gold, HB_COLOR.champagne, HB_COLOR.silver];
    const baseCol = cols[(Math.random() * cols.length) | 0];
    const n = 250;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.04);
      const sp = rand(5.4, 7.8) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: Math.random() < 0.25 ? HB_COLOR.silver : baseCol,
        life: rand(3.4, 4.8), size: rand(2.8, 4.0),
        drag: 1.0, gravity: 5.2, trail: rand(0.19, 0.26),
        glitter: Math.random() < 0.62 ? 0.95 : 0,
      });
    }
  } else if (kind === "kamuro") {
    // 冠菊：内层饱满金球 + 外层超长垂尾
    for (let i = 0; i < 160; i++) {
      const d = hbSphereDir(i, 160, 0.035);
      const sp = rand(9.0, 10.8) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.gold, color2: HB_COLOR.champagne,
        life: rand(1.9, 2.4), size: rand(3.0, 4.4),
        drag: 1.2, gravity: 2.4, trail: 0.11, glitter: 0.35,
      });
    }
    for (let i = 0; i < 230; i++) {
      const d = hbSphereDir(i, 230, 0.04);
      const sp = rand(5.4, 7.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: Math.random() < 0.5 ? HB_COLOR.champagne : HB_COLOR.silver,
        life: rand(3.6, 4.8), size: rand(2.6, 3.8),
        drag: 1.0, gravity: 5.0, trail: 0.21,
        glitter: Math.random() < 0.7 ? 0.95 : 0,
      });
    }
  } else if (kind === "ring" || kind === "doubleRing") {
    // 光环 / 双色环 / 三环星冕
    const B = hbBasis();
    const n = 160;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sp = 10.4 * (0.94 + Math.random() * 0.12) * S;
      hbAdd({
        x, y, z,
        vx: (ca * B.ux + sa * B.vx) * sp,
        vy: (ca * B.uy + sa * B.vy) * sp,
        vz: (ca * B.uz + sa * B.vz) * sp,
        color: c1, color2: HB_COLOR.white,
        life: rand(1.9, 2.5), size: rand(2.8, 4.2),
        drag: 1.2, gravity: 1.3, trail: 0.11, glitter: 0.25,
      });
    }
    if (kind === "doubleRing") {
      const B2 = hbBasis();
      for (let i = 0; i < 105; i++) {
        const a = (i / 105) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const sp = 5.8 * (0.94 + Math.random() * 0.12) * S;
        hbAdd({
          x, y, z,
          vx: (ca * B2.ux + sa * B2.vx) * sp,
          vy: (ca * B2.uy + sa * B2.vy) * sp,
          vz: (ca * B2.uz + sa * B2.vz) * sp,
          color: c2, color2: HB_COLOR.white,
          life: rand(1.7, 2.2), size: rand(2.4, 3.4),
          drag: 1.3, gravity: 1.1, trail: 0.085, glitter: 0.25,
        });
      }
      for (let i = 0; i < 24; i++) {
        const d = hbSphereDir(i, 24, 0.06);
        const sp = rand(2.0, 3.2) * S;
        hbAdd({
          x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
          color: HB_COLOR.white, life: rand(1.0, 1.5), size: rand(1.6, 2.4),
          drag: 1.6, gravity: 0.9, trail: 0.04, glitter: 0.55,
        });
      }
    }
  } else if (kind === "spiral") {
    // 螺旋星系：三条旋臂自中心旋开，形状随减速完整保留
    const B = hbBasis();
    const arms = 3;
    const n = 290;
    for (let i = 0; i < n; i++) {
      const arm = i % arms;
      const rr = 0.26 + Math.pow(Math.random(), 0.65) * 0.74;   // 0.26 ~ 1
      const a2 = arm * (Math.PI * 2 / arms) + rr * 3.8 + rand(-0.07, 0.07);
      const sp = 12.4 * rr * (0.92 + Math.random() * 0.16) * S;
      const ca = Math.cos(a2), sa = Math.sin(a2);
      hbAdd({
        x, y, z,
        vx: (ca * B.ux + sa * B.vx) * sp,
        vy: (ca * B.uy + sa * B.vy) * sp,
        vz: (ca * B.uz + sa * B.vz) * sp,
        color: rr < 0.42 ? c2 : c1, color2: HB_COLOR.white,
        life: rand(1.9, 2.6), size: rand(2.4, 3.4) + rr * 0.9,
        drag: 1.35, gravity: 1.0, trail: 0.1,
        glitter: Math.random() < 0.3 ? 0.9 : 0,
      });
    }
    for (let i = 0; i < 36; i++) {
      const d = hbSphereDir(i, 36, 0.08);
      const sp = rand(1.8, 3.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 2 ? HB_COLOR.white : HB_COLOR.champagne,
        life: rand(1.4, 2.0), size: rand(2.4, 3.4),
        drag: 1.5, gravity: 0.8, trail: 0.06, glitter: 0.4,
      });
    }
  } else if (kind === "saturn") {
    // 土星：明亮球核 + 宽大倾斜光环 + 内细环
    const B = hbBasis();
    for (let i = 0; i < 140; i++) {
      const d = hbSphereDir(i, 140, 0.04);
      const sp = rand(6.2, 8.2) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: c1, color2: HB_COLOR.white,
        life: rand(1.8, 2.4), size: rand(3.0, 4.2),
        drag: 1.25, gravity: 1.2, trail: 0.075, glitter: 0.2,
      });
    }
    for (let i = 0; i < 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sp = (12.0 + rand(-0.3, 0.3)) * S;
      hbAdd({
        x, y, z,
        vx: (ca * B.ux + sa * B.vx) * sp,
        vy: (ca * B.uy + sa * B.vy) * sp,
        vz: (ca * B.uz + sa * B.vz) * sp,
        color: i % 6 === 0 ? HB_COLOR.white : c2,
        color2: HB_COLOR.white,
        life: rand(1.9, 2.5), size: rand(2.6, 3.8),
        drag: 1.3, gravity: 1.0, trail: 0.1, glitter: 0.25,
      });
    }
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sp = 8.6 * S;
      hbAdd({
        x, y, z,
        vx: (ca * B.ux + sa * B.vx) * sp,
        vy: (ca * B.uy + sa * B.vy) * sp,
        vz: (ca * B.uz + sa * B.vz) * sp,
        color: c1, life: rand(1.6, 2.1), size: rand(2.0, 2.8),
        drag: 1.32, gravity: 1.0, trail: 0.07,
      });
    }
  } else if (kind === "crossette") {
    // 十字裂变炮：大星飞行一瞬后各自二次爆开成小烟花
    const n = 11;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.05);
      const sp = 8.0 * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 2 ? HB_COLOR.gold : c1,
        life: 1.7, size: 4.2, drag: 0.85, gravity: 1.0, trail: 0.19,
        split: { age: 0, delay: rand(0.42, 0.58), type: "mini", scale: 0.42 * S },
      });
    }
    for (let i = 0; i < 26; i++) {
      const d = hbSphereDir(i, 26, 0.07);
      const sp = rand(2.4, 4.0) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.white, life: rand(0.7, 1.1), size: rand(1.6, 2.4),
        drag: 1.5, gravity: 1.0, trail: 0.05, glitter: 0.6,
      });
    }
  } else if (kind === "heart") {
    // 爱心：大气饱满的双层粉红心形
    const col = Math.random() < 0.5 ? HB_COLOR.sakura : HB_COLOR.ruby;
    const n = 200;
    const k = 0.54;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(a), 3);
      const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
      hbAdd({
        x, y, z, vx: hx * k * S, vy: hy * k * S, vz: rand(-0.3, 0.3),
        color: i % 5 === 0 ? HB_COLOR.white : col, color2: HB_COLOR.white,
        life: rand(2.2, 2.8), size: rand(2.8, 4.2),
        drag: 1.12, gravity: 0.8, trail: 0.11,
        glitter: Math.random() < 0.3 ? 0.9 : 0,
      });
    }
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(a), 3) * 0.45;
      const hy = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 0.45;
      hbAdd({
        x, y, z, vx: hx * k * 1.5 * S, vy: hy * k * 1.5 * S, vz: rand(-0.15, 0.15),
        color: HB_COLOR.pink, color2: HB_COLOR.sakura,
        life: rand(1.7, 2.2), size: rand(2.2, 3.0),
        drag: 1.32, gravity: 0.6, trail: 0.07,
      });
    }
  } else if (kind === "smiley") {
    const col = Math.random() < 0.5 ? HB_COLOR.lemon : HB_COLOR.gold;
    const V = 9.2 * S;
    for (let i = 0; i < 132; i++) {
      const a = (i / 132) * Math.PI * 2;
      hbAdd({
        x, y, z, vx: Math.cos(a) * V, vy: Math.sin(a) * V, vz: rand(-0.25, 0.25),
        color: col, life: rand(2.1, 2.6), size: rand(2.8, 3.8),
        drag: 1.2, gravity: 0.8, trail: 0.1, glitter: 0.18,
      });
    }
    for (const ex of [-0.34, 0.34]) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const px = ex + Math.cos(a) * 0.1;
        const py = 0.34 + Math.sin(a) * 0.1;
        hbAdd({
          x, y, z, vx: px * V, vy: py * V, vz: 0,
          color: HB_COLOR.white, life: 2.3, size: 2.8,
          drag: 1.2, gravity: 0.8, trail: 0.06,
        });
      }
    }
    for (let i = 0; i < 54; i++) {
      const a = Math.PI + 0.42 + (i / 53) * (Math.PI - 0.84);
      const px = Math.cos(a) * 0.58;
      const py = -0.06 + Math.sin(a) * 0.58;
      hbAdd({
        x, y, z, vx: px * V, vy: py * V, vz: 0,
        color: col, life: rand(2.1, 2.5), size: 2.9,
        drag: 1.2, gravity: 0.8, trail: 0.06,
      });
    }
  } else if (kind === "palm") {
    // 棕榈：粗壮长臂向外喷展
    const arms = 13;
    const col = Math.random() < 0.5 ? HB_COLOR.gold : HB_COLOR.orange;
    for (let a = 0; a < arms; a++) {
      const theta = (a / arms) * Math.PI * 2 + rand(-0.18, 0.18);
      const yy = rand(-0.15, 0.85);
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      const dx = Math.cos(theta) * rr, dy = yy, dz = Math.sin(theta) * rr;
      const baseSp = rand(8.8, 11.2) * S;
      for (let k = 0; k < 19; k++) {
        const sp = baseSp * (0.82 + (k / 18) * 0.28) + rand(-0.2, 0.2);
        hbAdd({
          x, y, z,
          vx: dx * sp + rand(-0.25, 0.25),
          vy: dy * sp + rand(-0.25, 0.25),
          vz: dz * sp + rand(-0.25, 0.25),
          color: k === 18 ? HB_COLOR.champagne : col,
          life: rand(2.4, 3.2), size: rand(3.4, 4.8),
          drag: 1.1, gravity: 2.8, trail: 0.19,
          glitter: Math.random() < 0.35 ? 0.9 : 0,
        });
      }
    }
    for (let i = 0; i < 32; i++) {
      const d = hbSphereDir(i, 32, 0.07);
      const sp = rand(2.2, 3.6) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.champagne, life: rand(1.1, 1.6), size: rand(2.0, 2.8),
        drag: 1.5, gravity: 1.2, trail: 0.06, glitter: 0.4,
      });
    }
  } else if (kind === "strobe") {
    // 闪光星爆：满屏高频闪烁的银白星点
    const n = 230;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.04);
      const sp = rand(7.6, 9.6) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: Math.random() < 0.5 ? HB_COLOR.silver : HB_COLOR.white,
        life: rand(2.8, 3.6), size: rand(2.6, 3.6),
        drag: 1.5, gravity: 1.8, trail: 0.05, glitter: 1,
      });
    }
  } else {
    // chrys 菊花：外层大球 + 内层花芯 + 亮蕊
    const n = 280;
    for (let i = 0; i < n; i++) {
      const d = hbSphereDir(i, n, 0.03);
      const sp = rand(9.6, 12.0) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: i % 4 === 0 ? c2 : c1, color2: HB_COLOR.white,
        life: rand(2.0, 2.6), size: rand(2.6, 4.0),
        drag: 1.08, gravity: 1.9, trail: rand(0.1, 0.14),
        glitter: Math.random() < 0.2 ? 0.85 : 0,
      });
    }
    for (let i = 0; i < 62; i++) {
      const d = hbSphereDir(i, 62, 0.05);
      const sp = rand(4.0, 5.6) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: c2, life: rand(1.5, 2.0), size: rand(2.2, 3.2),
        drag: 1.35, gravity: 1.5, trail: 0.07, glitter: 0.5,
      });
    }
    for (let i = 0; i < 22; i++) {
      const d = hbSphereDir(i, 22, 0.07);
      const sp = rand(1.6, 2.6) * S;
      hbAdd({
        x, y, z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp,
        color: HB_COLOR.white, life: rand(1.0, 1.4), size: rand(1.8, 2.4),
        drag: 1.6, gravity: 0.8, trail: 0.04, glitter: 0.6,
      });
    }
  }
}

/** 火树银花：从圣诞树表面不断喷出的金 / 银火花 */
function hbEmitFountain(dt, elapsed) {
  let rate = 0;
  if (elapsed > 1.6 && elapsed < 9.9) {
    const ramp = smoothstep(1.6, 3.6, elapsed);
    const finale = (elapsed > 5.6 && elapsed < 9.5) ? 1.4 : 0.9;
    rate = 350 * ramp * finale;
  }
  hbFountainAcc += rate * dt;
  let guard = 0;
  while (hbFountainAcc >= 1 && guard++ < 16) {
    hbFountainAcc -= 1;
    if (hbParticles.length >= HANABI_MAX - 20) break;
    const t = rand(0.02, 0.96);
    const angle = rand(0, Math.PI * 2);
    const p = hbTreeSurfacePoint(t, angle, rand(0.82, 1.06));
    const ry = treeRoot ? treeRoot.rotation.y : 0;
    const a = angle - ry;
    const out = rand(1.0, 3.8);
    const up = rand(2.4, 7.2);
    const tang = rand(-1.4, 1.4);
    const cosA = Math.cos(a), sinA = Math.sin(a);
    const vx = cosA * out - sinA * tang + rand(-0.4, 0.4);
    const vz = sinA * out + cosA * tang + rand(-0.4, 0.4);
    const roll = Math.random();
    const color = roll < 0.46 ? HB_COLOR.silver
      : roll < 0.74 ? HB_COLOR.gold
      : roll < 0.9 ? HB_COLOR.champagne
      : HB_COLOR.pink;
    hbAdd({
      x: p.x, y: p.y, z: p.z, vx, vy: up, vz,
      color, life: rand(1.2, 2.6), size: rand(2.0, 3.6),
      drag: 1.5, gravity: 3.4, trail: rand(0.11, 0.17),
      glitter: Math.random() < 0.45 ? 0.85 : 0,
    });
  }
}

function startHanabiShow(time) {
  if (hbActive) return;
  hbActive = true;
  hbStartTime = time;
  hbEndTime = time + HANABI_DURATION;
  hbSpecialIdx = 0;
  hbNextRandomLaunch = time + 0.9;
  hbFountainAcc = 0;
  hbParticles.length = 0;
  gesture.fireworksActive = true;
  bus.emit("fx:start");
  if (hbHeads) hbHeads.visible = true;
  if (hbTrails) hbTrails.visible = true;

  // 开场立刻在树顶绽放一朵大型变色牡丹，并同时从树里 / 地面发射两发
  hbBurstAt(0, 7.6, 0, "dahlia");
  hbFlashLight(0, 7.6, 0, HB_COLOR.gold, 16);
  const s1 = hbTreeSurfacePoint(0.55, rand(0, Math.PI * 2), 0.4);
  hbLaunchRocket(s1, { x: rand(-5.5, 5.5), y: rand(7.2, 9.0), z: rand(-1.5, 1.5) }, "spiral");
  const s2 = hbMakeShellStart("ground");
  hbLaunchRocket(s2, { x: rand(-8, 8), y: rand(6.2, 8.6), z: rand(-1, 1) }, "saturn");
}

function finishHanabiShow() {
  hbActive = false;
  gesture.fireworksActive = false;
  hbParticles.length = 0;
  for (const l of hbLights) l.intensity = 0;
  if (hbHeads) {
    hbHeads.geometry.setDrawRange(0, 0);
    hbHeads.visible = false;
  }
  if (hbTrails) {
    hbTrails.geometry.setDrawRange(0, 0);
    hbTrails.visible = false;
  }
}

function updateHanabi(dt, time) {
  if (hbActive && time >= hbEndTime) finishHanabiShow();
  hbGlowCur += ((hbActive ? 1 : 0) - hbGlowCur) * (1 - Math.exp(-dt * 3));

  // 闪光灯衰减
  for (const l of hbLights) {
    if (l.intensity > 0) l.intensity *= Math.exp(-dt * 4.2);
  }

  if (!hbActive && hbParticles.length === 0) {
    if (hbHeads && hbHeads.visible) {
      hbHeads.geometry.setDrawRange(0, 0);
      hbTrails.geometry.setDrawRange(0, 0);
      hbHeads.visible = false;
      hbTrails.visible = false;
    }
    return;
  }

  const elapsed = hbActive ? time - hbStartTime : HANABI_DURATION;
  const fade = hbActive ? clamp((hbEndTime - time) / 0.9) : 0;

  if (hbActive) {
    // 定向排期
    while (hbSpecialIdx < HB_SPECIALS.length && elapsed >= HB_SPECIALS[hbSpecialIdx].t) {
      const sp = HB_SPECIALS[hbSpecialIdx++];
      hbLaunchRocket(
        hbMakeShellStart(sp.from),
        { x: sp.target[0], y: Math.min(sp.target[1], 9.6), z: sp.target[2] },
        sp.type
      );
    }
    // 随机补充，让天空持续热闹（花型更多、频率更高）
    if (elapsed < 8.6 && time >= hbNextRandomLaunch) {
      const fromTree = Math.random() < 0.45;
      const types = [
        "chrys", "sakura", "peony", "dahlia", "spiral", "saturn", "crossette",
        "ring", "willow", "kamuro", "strobe", "doubleRing", "palm",
      ];
      hbLaunchRocket(
        hbMakeShellStart(fromTree ? "tree" : "ground"),
        hbRandomTarget(fromTree),
        types[(Math.random() * types.length) | 0]
      );
      if (Math.random() < 0.5) {
        hbLaunchRocket(
          hbMakeShellStart(Math.random() < 0.45 ? "tree" : "ground"),
          hbRandomTarget(Math.random() < 0.45),
          types[(Math.random() * types.length) | 0]
        );
      }
      hbNextRandomLaunch = time + rand(0.24, 0.44);
    }
    // 火树银花：树身持续喷出银 / 金火花
    hbEmitFountain(dt, elapsed);
  }

  // 物理更新，同时把存活粒子紧凑写入 GPU 缓冲
  const pendingBursts = [];
  let n = 0;
  for (let i = 0; i < hbParticles.length; i++) {
    const p = hbParticles[i];

    if (p.rocket) {
      p.rocket.age += dt;
      if (p.rocket.age >= p.rocket.dur) {
        pendingBursts.push({ x: p.x, y: p.y, z: p.z, type: p.rocket.type, scale: 1 });
        continue;
      }
    }
    // 十字裂变：飞行一瞬后二次爆开成小烟花
    if (p.split) {
      p.split.age += dt;
      if (p.split.age >= p.split.delay) {
        pendingBursts.push({ x: p.x, y: p.y, z: p.z, type: p.split.type, scale: p.split.scale });
        continue;
      }
    }

    if (p.drag > 0) {
      const f = Math.exp(-p.drag * dt);
      p.vx *= f; p.vz *= f;
      p.vy = p.vy * f - p.gravity * dt;
    } else {
      p.vy -= p.gravity * dt;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.life -= dt;
    if (p.life <= 0) continue;

    const lf = p.life / p.maxLife;
    let alpha;
    if (p.flash) {
      // 爆心闪光：由亮迅速衰减，光团向外晕开
      alpha = clamp(lf * lf * fade, 0, 1);
    } else {
      alpha = Math.min(1, lf * 1.8) * fade;
      if (p.glitter) alpha *= 0.4 + 0.6 * Math.abs(Math.sin(time * (16 + p.glitter * 12) + p.phase));
      if (p.rocket) alpha = Math.max(alpha, 0.85 * fade);
      alpha = clamp(alpha, 0, 1);
    }

    // 尾段渐变到第二种颜色（变色烟花）
    let br = p.r, bg = p.g, bb = p.b;
    if (p.c2) {
      const kk = clamp((0.62 - lf) / 0.5, 0, 1);
      br += (p.c2.r - br) * kk;
      bg += (p.c2.g - bg) * kk;
      bb += (p.c2.b - bb) * kk;
    }
    const cr = br * alpha, cg = bg * alpha, cb = bb * alpha;
    if (n < HANABI_MAX) {
      const i3 = n * 3;
      hbHeadPos[i3] = p.x; hbHeadPos[i3 + 1] = p.y; hbHeadPos[i3 + 2] = p.z;
      hbHeadCol[i3] = cr; hbHeadCol[i3 + 1] = cg; hbHeadCol[i3 + 2] = cb;
      if (p.flash) {
        hbHeadSize[n] = p.size * (1.55 - 0.8 * lf) * (0.5 + 0.5 * lf);
      } else {
        hbHeadSize[n] = p.size * (p.rocket ? 1.0 : (0.55 + 0.45 * lf)) * (0.75 + 0.35 * alpha);
      }

      const i6 = n * 6;
      hbTrailPos[i6] = p.x - p.vx * p.trail;
      hbTrailPos[i6 + 1] = p.y - p.vy * p.trail;
      hbTrailPos[i6 + 2] = p.z - p.vz * p.trail;
      hbTrailPos[i6 + 3] = p.x;
      hbTrailPos[i6 + 4] = p.y;
      hbTrailPos[i6 + 5] = p.z;
      hbTrailCol[i6] = 0; hbTrailCol[i6 + 1] = 0; hbTrailCol[i6 + 2] = 0;
      hbTrailCol[i6 + 3] = cr;
      hbTrailCol[i6 + 4] = cg;
      hbTrailCol[i6 + 5] = cb;
    }
    hbParticles[n++] = p;
  }
  hbParticles.length = n;

  for (const b of pendingBursts) hbBurstAt(b.x, b.y, b.z, b.type, b.scale || 1);

  const cnt = Math.min(n, HANABI_MAX);
  if (hbHeads) {
    hbHeads.geometry.setDrawRange(0, cnt);
    hbHeads.geometry.attributes.position.needsUpdate = true;
    hbHeads.geometry.attributes.aColor.needsUpdate = true;
    hbHeads.geometry.attributes.aSize.needsUpdate = true;
    hbHeads.visible = cnt > 0;
  }
  if (hbTrails) {
    hbTrails.geometry.setDrawRange(0, cnt * 2);
    hbTrails.geometry.attributes.position.needsUpdate = true;
    hbTrails.geometry.attributes.aColor.needsUpdate = true;
    hbTrails.visible = cnt > 0;
  }
}

function updateGestureStages(dt, time) {
  const k = 1 - Math.exp(-dt * 8);
  const locked = !!gesture.fireworksActive;
  oneCur += (((gesture.one && !locked) ? 1 : 0) - oneCur) * k;
  twoCur += (((gesture.two && !locked) ? 1 : 0) - twoCur) * k;

  // —— 1 指 / 2 指 → 全屏祝福文字 ——
  if (wordShown === "merry") {
    if (oneCur < 0.35) wordShown = "";
  } else if (wordShown === "happy") {
    if (twoCur < 0.35) wordShown = "";
  }
  if (locked) {
    if (wordShown) {
      wordShown = "";
      stopWord3D();
      document.body.classList.remove("word-open");
    }
  } else if (!wordShown) {
    if (oneCur > 0.55) {
      wordShown = "merry";
      triggerWord3D("merry");
      document.body.classList.add("word-open");
    } else if (twoCur > 0.55) {
      wordShown = "happy";
      triggerWord3D("happy");
      document.body.classList.add("word-open");
    }
  } else {
    // 一只手从 1 指直接换成 2 指时的平滑切换
    if (wordShown === "merry" && twoCur > 0.8 && oneCur < 0.2) {
      wordShown = "happy";
      triggerWord3D("happy");
    } else if (wordShown === "happy" && oneCur > 0.8 && twoCur < 0.2) {
      wordShown = "merry";
      triggerWord3D("merry");
    }
  }
  if (!wordShown && document.body.classList.contains("word-open")) {
    stopWord3D();
    document.body.classList.remove("word-open");
  }

  // —— 响指 → 3D 火树银花烟花秀（自动播放完整时长，期间锁定其他手势）——
  if (gesture.fireworksPulse !== lastFireworksPulseSeen) {
    lastFireworksPulseSeen = gesture.fireworksPulse;
    if (!hbActive && !gesture.fireworksActive) startHanabiShow(time);
  }
  updateWord3DFx(dt, time);
  updateHanabi(dt, time);
}

/* ============================================================
   五、主循环
   ============================================================ */
let spreadCur = 0;
let scaleCur = 1;
let spinCur = 0;   // 手掌旋转驱动的角速度
let fadeCur = 1;   // 整体淡出：1=完整显示，≈0=隐去（OK文案时）

function updatePhotos(time, fade = 1) {
  for (const o of photoObjects) {
    let s = 1, ry = 0, rz = 0, oy = 0, opa = 1;
    if (o.enterStart >= 0) {
      const p = clamp((time - o.enterStart) / o.enterDur);
      const st = ENTRANCES[o.style](p);
      s = st.s; ry = st.ry; rz = st.rz; oy = st.y; opa = st.o;
      if (p >= 1) o.enterStart = -1;
    }
    o.highlight += (o.highlightTarget - o.highlight) * 0.12;
    const k = clamp(spreadCur, 0, 1);
    const bob = Math.sin(time * 0.9 + o.phase) * 0.12;
    o.group.position.set(
      lerp(o.tx, o.sx, k),
      lerp(o.ty, o.sy, k) + oy + bob,
      lerp(o.tz, o.sz, k)
    );
    o.group.scale.setScalar(s * (1 + 0.35 * o.highlight));
    o.group.lookAt(camera.position);
    o.group.rotateY(o.baseRotY + ry);
    o.group.rotateZ(rz);
    o.plane.material.opacity = opa * fade;
    o.halo.material.opacity = ((0.28 + 0.14 * Math.sin(time * 1.8 + o.phase)) * opa + o.highlight * 0.45) * fade;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.getElapsedTime();
  const fxLock = !!gesture.fireworksActive;   // 烟花秀自动播放中：锁定为圣诞树初始画面

  // 手势 → 形态（烟花播放期间保持在初始成形状态）
  // 1 指 / 2 指祝福特效展示期间：整棵树同步散开成星屑银河，动作结束自动收紧回圣诞树
  const wordFxActive = wordShown === "merry" || wordShown === "happy" || !!word3DTheme;
  let target = fxLock ? 0 : smoothstep(0.16, 0.82, gesture.openness);
  if (!gesture.handPresent || fxLock) target = 0;
  if (!fxLock && gesture.pinch) target = Math.max(target, 0.9);   // 捏合：保持散开
  if (!fxLock && gesture.ok) target = 1;                          // OK：粒子彻底四散
  if (!fxLock && wordFxActive) target = 1;                        // 1 指 / 2 指祝福：树也随之完全散开
  spreadCur += (target - spreadCur) * (1 - Math.exp(-dt * 4.2));

  // 整体淡出：OK 文案展示期间粒子几乎隐去（烟花播放期间始终显示树）
  let fadeTarget = 1;
  if (gesture.wishActive && !fxLock) fadeTarget = 0.06;          // 文案：粒子隐去
  fadeCur += (fadeTarget - fadeCur) * (1 - Math.exp(-dt * ((gesture.wishActive && !fxLock) ? 4.5 : 3.2)));

  const sTarget = (gesture.handPresent && !fxLock) ? clamp(gesture.scale, 0.55, 1.75) : 1;
  scaleCur += (sTarget - scaleCur) * (1 - Math.exp(-dt * 4));
  treeRoot.scale.setScalar(scaleCur * TREE_BASE_SCALE);

  // 旋转：基础缓慢旋转 + 手掌顺逆时针控制；OK 四散时轻微加速，营造绽放感
  spinCur += ((fxLock ? 0 : gesture.spin) - spinCur) * (1 - Math.exp(-dt * 6));
  const spinBoost = (!fxLock && gesture.ok) ? 0.5 : 0;
  treeRoot.rotation.y += dt * (0.06 + spreadCur * 0.12 + spinCur + spinBoost);
  treeRoot.position.y = Math.sin(time * 0.7) * 0.1;

  // 更新 shader uniform（位置插值全在 GPU）
  treeUniforms.uSpread.value = spreadCur;
  if (trunkUniforms) {
    trunkUniforms.uSpread.value = spreadCur;
    trunkUniforms.uTime.value = time;
    trunkUniforms.uFade.value = fadeCur;
  }
  // 太空背景：远处星海与近景星尘闪烁、缓慢漂移
  if (starsUniforms) starsUniforms.uTime.value = time;
  if (cosmicDustUniforms) cosmicDustUniforms.uTime.value = time;
  if (cosmicDustRoot) cosmicDustRoot.rotation.y += dt * 0.006;
  treeUniforms.uTime.value = time;
  treeUniforms.uFade.value = fadeCur;

  // —— ① 呼吸波纹：握拳越紧越明显 ——
  const fistAmt = (gesture.handPresent && !fxLock) ? smoothstep(0.38, 0.06, gesture.openness) : 0.35;
  treeUniforms.uBreath.value = 0.7 + fistAmt * 1.4;
  // —— ② 极光变色：张开手掌时流转更快、更明显 ——
  const openAmt = (gesture.handPresent && !fxLock) ? smoothstep(0.3, 0.92, gesture.openness) : 0.12;
  treeUniforms.uAurora.value = 0.22 + openAmt * 0.9;
  treeUniforms.uAuroraAmt.value = 0.12 + openAmt * 0.55;

  // —— ③ 飘雪：常驻细雪，双手同时入镜时雪势增强 ——
  const snowTarget = (!fxLock && gesture.handCount >= 2) ? 1 : 0;
  snowBoostCur += (snowTarget - snowBoostCur) * (1 - Math.exp(-dt * 2.4));
  snowMat.opacity = (0.28 + 0.5 * snowBoostCur) * fadeCur;
  snowMat.size = 0.09 + 0.05 * snowBoostCur;
  {
    const sp = snow.geometry.attributes.position;
    const arr = sp.array;
    const fallSpeed = 1 + snowBoostCur * 2.0;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= dt * snowSpeeds[i / 3] * fallSpeed;
      arr[i] += Math.sin(time * 0.7 + i) * dt * 0.1;
      if (arr[i + 1] < -6.5) {
        arr[i + 1] = 18;
        arr[i] = rand(-16, 16);
        arr[i + 2] = rand(-14, 6);
      }
    }
    sp.needsUpdate = true;
  }

  // —— ④ OK 烟花：每次 OK 脉冲在树顶上方绽开一簇 ——
  if (gesture.okPulse !== lastOkPulseSeen) {
    lastOkPulseSeen = gesture.okPulse;
    fwUniforms.uOrigin.value.set(
      rand(-2.5, 2.5),
      TREE_BOTTOM + TREE_H + rand(0.1, 2.0),
      rand(-1.5, 1.5)
    );
    fwUniforms.uProgress.value = 0;
    firework.visible = true;
  }
  if (firework.visible) {
    fwUniforms.uProgress.value += dt / 1.7;
    if (fwUniforms.uProgress.value >= 1) firework.visible = false;
  }

  // —— ⑤ 装饰灯串：旋掌时点亮、闪烁加速；烟花秀期间整树灯串更亮 ——
  const spinAmt = clamp(Math.abs(fxLock ? 0 : gesture.spin) / 1.5, 0, 1);
  garlandUniforms.uTime.value = time;
  garlandUniforms.uSpeed.value = 1 + spinAmt * 2.4 + hbGlowCur * 0.8;
  garlandUniforms.uOpacity.value =
    fadeCur * (1 - smoothstep(0.1, 0.55, spreadCur)) * Math.min(1, 0.55 + 0.45 * spinAmt + hbGlowCur * 0.45);

  // 光环随散开淡入并反向缓慢旋转（跟随整体淡出）
  ringGroup.children.forEach(r => {
    r.rotation.y += dt * r.userData.speed * (1 + spreadCur);
    r.material.opacity = (0.35 + spreadCur * 0.4) * fadeCur;
  });

  // 心形呼吸（跟随整体淡出；烟花秀时更亮）
  const pulse = 0.85 + 0.15 * Math.sin(time * 2.1);
  heartLight.intensity = (3.6 + pulse * 1.4 + hbGlowCur * 2.4) * fadeCur;
  heartGlow.material.opacity = (0.62 + pulse * 0.3 + hbGlowCur * 0.25) * fadeCur;
  heartGlow.scale.setScalar(3.7 + pulse * 0.6 + hbGlowCur * 0.55);
  heartGroup.rotation.z = Math.sin(time * 0.5) * 0.06;
  heartGroup.scale.setScalar(1 + (pulse - 0.85) * 0.08 + hbGlowCur * 0.04);
  if (heartSparklePts) {
    const tw = 0.5 + 0.5 * Math.sin(time * 3.1);
    heartSparklePts.rotation.z = time * 0.12;
    heartSparklePts.material.opacity = (0.5 + 0.42 * tw) * fadeCur;
    heartSparklePts.material.size = 0.36 + 0.2 * tw;
  }

  updatePhotos(time, fadeCur);

  // —— 比心手势 → 礼盒打开 / 收回合上（烟花播放期间强制合上）——
  const heartTarget = (!fxLock && gesture.heart) ? 1 : 0;
  heartCur += (heartTarget - heartCur) * (1 - Math.exp(-dt * 6.5));
  updateGifts(time, dt);

  // —— 树上静态装饰 / 树后柔光 / 浮尘 ——
  const decorPresence = fadeCur * (1 - smoothstep(0.18, 0.62, spreadCur));
  // —— 散开时漂浮在星屑里的装饰道具：随散开度淡入，缓慢旋转、上下浮动 ——
  if (scatterDecorRoot) {
    const sPres = smoothstep(0.22, 0.9, spreadCur) * fadeCur;
    scatterDecorRoot.visible = sPres > 0.01;
    if (scatterDecorRoot.visible) {
      for (const m of scatterMats) {
        m.opacity = Math.min(1, sPres * (m.userData.baseOpacity ?? 1));
      }
      for (const d of scatterDecorObjects) {
        d.obj.position.set(
          d.basePos.x + Math.sin(time * 0.23 + d.phase) * 0.5,
          d.basePos.y + Math.sin(time * 0.5 + d.phase * 1.7) * 0.42,
          d.basePos.z + Math.cos(time * 0.19 + d.phase * 0.8) * 0.5
        );
        const pop = 0.82 + 0.18 * sPres + Math.sin(time * 0.7 + d.phase) * 0.04;
        d.obj.scale.setScalar(d.baseScale * pop);
        d.obj.rotation.set(
          Math.sin(time * 0.45 + d.phase) * 0.22,
          d.rotY + time * d.spinSpeed,
          Math.sin(time * 0.38 + d.phase * 1.3) * 0.16
        );
      }
    }
  }
  if (spiralFlowUniforms) {
    spiralFlowUniforms.uTime.value = time;
    spiralFlowUniforms.uOpacity.value = decorPresence;
  }
  if (decorRoot) {
    decorRoot.visible = decorPresence > 0.01;
    if (decorRoot.visible) {
      for (const m of decorMats) m.opacity = Math.min(1, decorPresence * (m.userData.baseOpacity ?? 1));
      for (const d of decorObjects) {
        d.group.position.y = d.baseY + Math.sin(time * 0.9 + d.phase) * 0.022;
        if (d.spinner) {
          if (d.spinAxis === "z") d.spinner.rotation.z += dt * d.spinSpeed;
          else d.spinner.rotation.y += dt * d.spinSpeed;
        }
      }
    }
  }
  if (treeAura) {
    treeAura.material.opacity =
      (0.2 + 0.06 * Math.sin(time * 0.8) + hbGlowCur * 0.24) * fadeCur * (1 - 0.55 * spreadCur);
  }
  if (motes) {
    const mp = motes.geometry.attributes.position;
    const arr = mp.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] += dt * moteSpeeds[i / 3] * (0.6 + 0.6 * spreadCur);
      arr[i] += Math.sin(time * 0.5 + i * 0.7) * dt * 0.06;
      if (arr[i + 1] > 9.5) arr[i + 1] = -5.5;
    }
    mp.needsUpdate = true;
    motes.material.opacity = (0.32 + 0.22 * spreadCur) * fadeCur;
  }

  // —— 1/2 指祝福文字、响指 3D 烟花秀 ——
  updateGestureStages(dt, time);

  controls.update();
  renderer.render(scene, camera);
}

/* ============================================================
   六、启动
   ============================================================ */
/** 根据当前屏幕宽高比计算的最小镜头距离（横屏桌面 19，竖屏手机自动拉远） */
function fitCameraForAspect(pushOut) {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const halfTan = Math.tan(THREE.MathUtils.degToRad(27.5));
  const fitDist = clamp(6.5 / (halfTan * Math.max(aspect, 0.2)), 19, 42);
  if (!controls || !camera) return fitDist;
  controls.maxDistance = Math.max(34, fitDist + 8);
  if (pushOut) {
    const dir = camera.position.clone().sub(controls.target);
    if (dir.length() < fitDist) {
      dir.normalize().multiplyScalar(fitDist);
      camera.position.copy(controls.target).add(dir);
      controls.update();
    }
  }
  return fitDist;
}

export function bootScene() {
  if (booted) return;
  booted = true;

  const canvas = document.getElementById("scene-canvas");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_MOBILE, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(DPR_CAP);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030a10);
  scene.fog = new THREE.FogExp2(0x030a10, 0.006);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.position.set(0, 1.2, 19);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 34;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.target.set(0, 0.4, 0);

  // 竖屏手机自适应镜头距离：拉远一些，让圣诞树、星屑银河与烟花横向都完整入画
  const fitD = fitCameraForAspect(false);
  camera.position.set(0, 0.4 + 0.8 * (fitD / 19), fitD);
  controls.update();

  clock = new THREE.Clock();

  treeRoot = new THREE.Group();
  scene.add(treeRoot);

  // 礼盒使用实体材质，需要环境光；树/星星/照片都是自发光材质，不受影响
  scene.add(new THREE.AmbientLight(0xffffff, 0.62));
  const giftKeyLight = new THREE.DirectionalLight(0xfff2dd, 1.15);
  giftKeyLight.position.set(6, 10, 8);
  scene.add(giftKeyLight);

  buildStars();
  buildCosmicDust();
  buildWord3DFx();
  buildTreeParticles();
  buildStarTrunk();
  buildGroundRings();
  buildTopHeart();
  buildSnow();
  buildFirework();
  buildGarland();
  buildTreeAura();
  buildMotes();
  buildDecorations();
  buildHanabiSystem();
  buildGiftBurst();

  // 照片由 app.js 在启动时从 /api/photos 自动加载，这里不再塞默认示例图。
  // 若调用方已提前 addPhoto（如 localStorage 恢复），则正常创建其 3D 对象。
  photos.forEach(createPhotoObject);

  // 圣诞礼盒：先放占位礼盒，再异步替换成 gifts/ 里的照片
  buildGifts([]);
  loadGiftPhotos();

  // 备用触发：按 F 键也能播放烟花秀（方便没有摄像头时演示 / 测试）
  window.addEventListener("keydown", (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if ((e.key === "f" || e.key === "F") && !hbActive && !gesture.fireworksActive) {
      gesture.fireworksPulse++;
    }
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    fitCameraForAspect(true);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    const dpr = DPR_CAP;
    if (treeUniforms) treeUniforms.uDpr.value = dpr;
    if (trunkUniforms) trunkUniforms.uDpr.value = dpr;
    if (starsUniforms) starsUniforms.uDpr.value = dpr;
    if (cosmicDustUniforms) cosmicDustUniforms.uDpr.value = dpr;
    Object.values(word3DThemes).forEach((t) => {
      t.textUniforms.uDpr.value = dpr;
      t.sparkUniforms.uDpr.value = dpr;
      t.bokehUniforms.uDpr.value = dpr;
    });
    if (fwUniforms) fwUniforms.uDpr.value = dpr;
    if (garlandUniforms) garlandUniforms.uDpr.value = dpr;
    if (hbHeads) hbHeadUniforms.uDpr.value = dpr;
    if (spiralFlowUniforms) spiralFlowUniforms.uDpr.value = dpr;
    if (giftBurstUniforms) giftBurstUniforms.uDpr.value = dpr;
  });

  animate();
  bus.emit("scene:ready");
  console.log("✅ 螺旋发光粒子场景就绪");
}

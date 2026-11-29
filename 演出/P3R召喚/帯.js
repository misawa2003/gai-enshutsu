// P3R 風の帯（目元が大きく映り、ガラスのように割れて消える）を描く部品。
// 演出.html（P3Rカットイン）と 召喚.html（P3R召喚）の両方が読みこむ。
// もらった型（素材/型/ の 枠_NN.png と 抜き_NN.png、型を取りこむ.py で作る）を1コマずつ使い、
// 帯の中に「水色の光と泡の背景 → 立ち絵 → 手前の泡と光」をその場で描いて、型で切り抜く。
// 立ち絵は加工せずに、そのまま拡大して描く（前もって動画にしないので、絵の画質が落ちない）。

const DESIGN_W = 1920, DESIGN_H = 1080;
const FPS = 24000 / 1001;          // 型のコマの速さ
const FRAMES = 45;                 // 型のコマ数
const DURATION = FRAMES / FPS;     // 約1.88秒
const DEFAULTS = { image: "素材/立ち絵.png", eye: [49.6, 10.65, 28.3], angle: 17 };
const EYE_Y = 470;                 // 目元を出す高さ（画面の上からのピクセル。帯は 200〜800 の辺り）
const ZOOM = 0.06;                 // 最後までに、さらに何割大きくするか
const SLIDE = 40;                  // 最後までに、絵を左へ何ピクセル動かすか
// 色（キャラの色：青）と泡の色（水色）
const DEEP = "rgb(4, 12, 60)", MID = "rgb(25, 95, 235)";
const LIGHT = [120, 220, 255], AQUA = [150, 240, 255];
const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

// ---------- 設定 ----------

// アドレスの後ろ（?name=…）か、OBS が足す CSS の変数（--p3r-…）から設定を1つ読む
function pickSetting(queryName, cssName, fallback) {
  const query = new URLSearchParams(location.search);
  const css = getComputedStyle(document.documentElement).getPropertyValue(cssName).trim();
  const unquoted = css.replace(/^["']|["']$/g, "").replace(/\\(.)/g, "$1");
  return query.get(queryName) || unquoted || fallback;
}

function readSettings() {
  const eye = pickSetting("eye", "--p3r-eye", "").split(/\s+/).map(Number);
  const angle = parseFloat(pickSetting("angle", "--p3r-angle", ""));
  return {
    image: pickSetting("image", "--p3r-image", DEFAULTS.image),
    eye: eye.length === 3 && eye.every(n => isFinite(n)) && eye[2] > 0 ? eye : DEFAULTS.eye,
    angle: isFinite(angle) ? angle : DEFAULTS.angle,
  };
}

// ---------- 読み込み ----------

const LOAD_TIMEOUT = 5000;  // この時間（ミリ秒）で読めない画像は、ないものとして先へ進む
function loadImage(src) {
  return new Promise(done => {
    const img = new Image();
    const timer = setTimeout(() => done(null), LOAD_TIMEOUT);
    img.onload = () => { clearTimeout(timer); done(img); };
    img.onerror = () => { clearTimeout(timer); console.error("読めない画像: " + src); done(null); };
    img.src = src;
  });
}

const pad2 = n => String(n).padStart(2, "0");
let edges = [], holes = [];
const templateReady = Promise.all([...Array(FRAMES).keys()].map(async i => {
  [edges[i], holes[i]] = await Promise.all([loadImage(`素材/型/枠_${pad2(i)}.png`), loadImage(`素材/型/抜き_${pad2(i)}.png`)]);
}));

let picture = null, pictureSrc = "";
async function prepare(s) {
  await templateReady;
  if (s.image !== pictureSrc) {
    pictureSrc = s.image;
    picture = await loadImage(s.image);
  }
}

// ---------- 泡 ----------

// 同じ並びを毎回作る乱数
function random(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// 最初の高さは、演出の間に帯（画面の 200〜800）を通るように散らす
function makeBubbles(rand, count, rmin, rmax, smin, smax) {
  return [...Array(count)].map(() => {
    const speed = smin + rand() * (smax - smin);
    return { x: rand() * DESIGN_W, y: 250 + rand() * (DESIGN_H - 250 + speed * DURATION),
             r: rmin + rand() * (rmax - rmin), speed, sway: 8 + rand() * 22, phase: rand() * 6.28 };
  });
}
const rand = random(3);
const BACK = makeBubbles(rand, 26, 10, 46, 140, 380);     // 絵のうしろの泡
const FRONT = makeBubbles(rand, 14, 14, 62, 220, 480);    // 絵の手前の泡（顔の上にも浮かぶ）
const SPARKS = makeBubbles(rand, 40, 2, 5, 300, 700);     // 小さな光のつぶ

function drawBubbles(ctx, list, t, amount) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const b of list) {
    const y = b.y - b.speed * t;
    const x = b.x + b.sway * Math.sin(t * 2.2 + b.phase);
    if (y < -b.r || y > DESIGN_H + b.r) continue;
    // 中は薄く、ふちは明るい輪。左上に光る点
    const g = ctx.createRadialGradient(x, y, 0, x, y, b.r);
    g.addColorStop(0, rgba(AQUA, 0.04 * amount));
    g.addColorStop(0.75, rgba(AQUA, 0.12 * amount));
    g.addColorStop(0.88, rgba(AQUA, 0.8 * amount));
    g.addColorStop(1, rgba(AQUA, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, b.r, 0, Math.PI * 2); ctx.fill();
    const sx = x - 0.38 * b.r, sy = y - 0.38 * b.r, sr = Math.max(1.5, 0.22 * b.r);
    const s = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    s.addColorStop(0, `rgba(255, 255, 255, ${0.95 * amount})`);
    s.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = s;
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------- 帯の中身 ----------

function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, DESIGN_H, DESIGN_W, 0);
  g.addColorStop(0, DEEP);
  g.addColorStop(1, MID);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const glow = ctx.createRadialGradient(DESIGN_W * 0.15, DESIGN_H * 0.8, 0, DESIGN_W * 0.15, DESIGN_H * 0.8, 1000);
  glow.addColorStop(0, rgba(LIGHT, 0.6));
  glow.addColorStop(1, rgba(LIGHT, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  // 水の中のようにゆらめく光の筋（斜めの帯が、ゆっくり流れる）
  for (let k = 0; k < 6; k++) {
    const pos = ((k * 420 + t * 260) % 2600) - 500;
    const width = 120 + 60 * Math.sin(k * 1.7 + t * 1.5);
    ctx.save();
    ctx.translate(pos, 0);
    ctx.rotate(-0.55);
    const band = ctx.createLinearGradient(-width, 0, width, 0);
    band.addColorStop(0, rgba(LIGHT, 0));
    band.addColorStop(0.5, rgba(LIGHT, 0.16 + 0.06 * Math.sin(t * 2 + k)));
    band.addColorStop(1, rgba(LIGHT, 0));
    ctx.fillStyle = band;
    ctx.fillRect(-width, -1500, width * 2, 4000);
    ctx.restore();
  }
  ctx.restore();
}

function drawPicture(ctx, s, p) {
  if (!picture) return;
  const [ex, ey, ew] = s.eye;
  const scale = DESIGN_W / (ew / 100 * picture.width) * (1 + ZOOM * p);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(DESIGN_W / 2 - SLIDE * p, EYE_Y);
  ctx.rotate(s.angle * Math.PI / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(picture, -ex / 100 * picture.width, -ey / 100 * picture.height);
  ctx.restore();
}

function drawLight(ctx, p) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  // 下から水色の光
  const rise = ctx.createLinearGradient(0, 600, 0, 820);
  rise.addColorStop(0, rgba(LIGHT, 0));
  rise.addColorStop(1, rgba(LIGHT, 0.5));
  ctx.fillStyle = rise;
  ctx.fillRect(0, 600, DESIGN_W, 300);
  // 横に走る光の線（右から左へ）
  const lx = DESIGN_W * (1.2 - 1.6 * p), ly = EYE_Y - 40;
  const line = ctx.createLinearGradient(lx - 800, 0, lx + 800, 0);
  line.addColorStop(0, "rgba(255, 255, 255, 0)");
  line.addColorStop(0.5, "rgba(255, 255, 255, 0.9)");
  line.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = line;
  ctx.fillRect(lx - 800, ly - 2, 1600, 4);
  ctx.restore();
}

// ---------- 帯を1コマ描く ----------

const bandInner = document.createElement("canvas").getContext("2d");

// 画面（ctx、大きさはキャンバスの大きさ）に、t 秒目の帯を重ねる。DURATION を過ぎたら何も描かない
function drawBand(ctx, t, s) {
  if (t < 0 || t >= DURATION) return;
  const w = ctx.canvas.width, h = ctx.canvas.height;
  if (bandInner.canvas.width !== w || bandInner.canvas.height !== h) {
    bandInner.canvas.width = w; bandInner.canvas.height = h;
  }
  const fit = c => c.setTransform(w / DESIGN_W, 0, 0, h / DESIGN_H, 0, 0);
  const i = Math.min(FRAMES - 1, Math.max(0, Math.floor(t * FPS)));
  const p = Math.min(1, t / DURATION);
  const inner = bandInner;
  // 帯の中身
  fit(inner);
  inner.globalCompositeOperation = "source-over";
  drawBackground(inner, t);
  drawBubbles(inner, BACK, t, 0.85);
  drawBubbles(inner, SPARKS, t, 1.0);
  drawPicture(inner, s, p);
  drawBubbles(inner, FRONT, t, 0.6);
  drawLight(inner, p);
  // 型で切り抜く
  inner.globalCompositeOperation = "destination-in";
  if (holes[i]) inner.drawImage(holes[i], 0, 0, DESIGN_W, DESIGN_H);
  else inner.clearRect(0, 0, DESIGN_W, DESIGN_H);
  inner.globalCompositeOperation = "source-over";
  // 画面へ：中身 → 帯のふち
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(inner.canvas, 0, 0);
  fit(ctx);
  if (edges[i]) ctx.drawImage(edges[i], 0, 0, DESIGN_W, DESIGN_H);
  ctx.restore();
}

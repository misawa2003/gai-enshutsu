// オレカ演出の2つのページ（カットイン・ルーレット）で使う共通の部品
// - OBS が渡す設定（CSS の変数）を読む
// - Streamer.bot の WebSocket サーバーにつないで、チャンネルポイントの引き換えを受け取り、順番に取り出す
"use strict";

// 縦長（アーケード版オレカのような 9:16）。OBS では大きさと場所を自由に変えられる
const DESIGN_W = 1080, DESIGN_H = 1920;
const DELA = '"Dela"';

// 設定は ?名前= か、CSS の変数 --oreca-名前 から読む（? が先）
function pick(name, fallback) {
  const query = new URLSearchParams(location.search);
  if (query.has(name)) return query.get(name);
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--oreca-" + name).trim();
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch (e) { return raw.replace(/^"|"$/g, ""); }
}

// 引き換えの順番待ち。Streamer.bot の「演出」の列と同じ順で取り出す
const redemptions = [];
const MAX_WAITING = 20;

function readRedemption(data) {
  if (!data) return null;
  const reward = data.reward || {};
  const user = data.user || {};
  return {
    title: String(reward.title || data.rewardName || data.title || ""),
    name: String(data.user_name || data.userName || user.name || data.user_login || user.login || ""),
    input: String(data.user_input || data.userInput || data.rawInput || ""),
  };
}

function listenRedemptions(titlesOf) {
  const url = pick("ws", "ws://127.0.0.1:8080/");
  let ws;
  const connect = () => {
    try { ws = new WebSocket(url); } catch (e) { setTimeout(connect, 5000); return; }
    ws.onopen = () => ws.send(JSON.stringify({
      request: "Subscribe", id: "oreca", events: { Twitch: ["RewardRedemption"] },
    }));
    ws.onmessage = e => {
      let msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (!msg.event || msg.event.type !== "RewardRedemption") return;
      const r = readRedemption(msg.data);
      if (!r || !titlesOf().includes(r.title)) return;
      redemptions.push(r);
      while (redemptions.length > MAX_WAITING) redemptions.shift();
    };
    ws.onclose = () => setTimeout(connect, 3000);
    ws.onerror = () => {};
  };
  connect();
}

function takeRedemption() {
  return redemptions.shift() || null;
}

// 絵を読む。3秒たっても来なければあきらめる
function loadImage(src) {
  return new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 3000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

// 自分で選んだ絵は "/C:/…" の形で来る（OBS のページは http://absolute/ の下で開かれるため）
function imageSrc(value, fallback) {
  if (!value) return fallback;
  if (/^[A-Za-z]:[\\/]/.test(value)) return "/" + value.replace(/\\/g, "/");
  return value;
}

const clamp01 = x => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = x => 1 - Math.pow(1 - clamp01(x), 3);
const easeOutBack = x => { x = clamp01(x); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

// キャンバスを画面の大きさに合わせ、1080×1920（縦長）の座標で描けるようにする
function setupCanvas(canvas, w, h) {
  w = w || window.innerWidth || DESIGN_W;
  h = h || window.innerHeight || DESIGN_H;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  g.setTransform(w / DESIGN_W, 0, 0, h / DESIGN_H, 0, 0);
  return g;
}

// 太いふちつきの文字
function strokeText(g, text, x, y, fill, strokes) {
  g.lineJoin = "round";
  for (const [color, width] of strokes) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.strokeText(text, x, y);
  }
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

// 確認用：?t=秒 で開いたとき、その時刻の絵を PNG にして DOM に書き出す（音は鳴らない）
function dumpFrame(canvas) {
  const pre = document.createElement("pre");
  pre.id = "png";
  pre.textContent = canvas.toDataURL("image/png");
  document.body.appendChild(pre);
  document.title = "ready";
}

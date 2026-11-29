# 家用の演出フォルダから、外配信に要るページと素材だけをコピーする。
# 家用のファイルは読むだけで、書き換えない。何度実行してもよい（上書きコピー）。
# 家の演出を直したら、これを実行し直すと外配信用にも反映される（そのあと 動画を変換する.ps1 も実行）。
# 実行: powershell -ExecutionPolicy Bypass -File 素材をそろえる.ps1

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$tools = Split-Path $here -Parent                 # 配信ツール フォルダ
$drive = Split-Path $here -Qualifier              # 外付けHDDのドライブ（D: など。PCによって変わる）
$out = Join-Path $here "演出"

# 親ページ（index.html）からの合図で再生するための数行。コピーしたページの最後に足す
$listener = @'
<script>
// 外配信演出：親ページ（index.html）からの合図で再生する（素材をそろえる.ps1 が足した行）
addEventListener("message", e => {
  const d = e.data;
  if (!d || d.type !== "play") return;
  if (d.redemption && typeof redemptions !== "undefined") redemptions.push(d.redemption);  // オレカ：引き換えた人とセリフ
  if (typeof play === "function") play(d.text);
  else if (typeof build === "function") { build(); scheduleClose(); }                     // 戦闘メニュー
});
</script>
'@

# パチンコ：透明つき webm の代わりに、上下に並べた mp4（動画を変換する.ps1 が作る）を WebGL で組み立てて描く
$pachinkoPatch = @'
<script>
// 外配信演出：iPhone 用に、透明つき webm を「上が色・下が透明度」の mp4 に差しかえる（素材をそろえる.ps1 が足した行）
const STACK_FILES = { giftLate: "素材/動画/依頼品_後半_stack.mp4" };
clip = function (name) {
  if (!clips[name]) {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", "");
    v.src = STACK_FILES[name] || CLIP_FILES[name];
    v.stacked = !!STACK_FILES[name];
    clips[name] = v;
  }
  return clips[name];
};
const unstack = (() => {
  let gl = null, cv = null;
  function setup() {
    cv = document.createElement("canvas");
    gl = cv.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 a; varying vec2 u; void main(){ u = vec2(a.x, 1.0 - a.y); gl_Position = vec4(a * 2.0 - 1.0, 0, 1); }"));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "precision mediump float; uniform sampler2D t; varying vec2 u; void main(){ vec3 c = texture2D(t, vec2(u.x, u.y * 0.5)).rgb; float al = texture2D(t, vec2(u.x, 0.5 + u.y * 0.5)).r; gl_FragColor = vec4(c, al); }"));
    gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  }
  return v => {
    if (!gl) setup();
    const w = v.videoWidth, h = v.videoHeight / 2;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return cv;
  };
})();
drawClip = function (name, alpha = 1, x = 0, y = 0, w = DESIGN_W, h = DESIGN_H) {
  const v = clips[name];
  if (!v || v.readyState < 2 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(v.stacked ? unstack(v) : v, x, y, w, h);
  ctx.restore();
};
</script>
'@

function Save-Text($path, $text) {
  New-Item -ItemType Directory -Force -Path (Split-Path $path -Parent) | Out-Null
  [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
}

# ページをコピーし、合図を受ける数行（と、あれば extra）を足す。replace は @(@(探す文字, 置きかえ), ...)
function Copy-Page($from, $to, $extra = "", $replace = @()) {
  $html = Get-Content -LiteralPath $from -Raw -Encoding UTF8
  foreach ($r in $replace) {
    if (-not $html.Contains($r[0])) { throw "$from に「$($r[0])」が見つかりません（家用のページが変わったかも）" }
    $html = $html.Replace($r[0], $r[1])
  }
  $html = $html -replace '</body>', ($extra + $listener + "`n</body>")
  Save-Text $to $html
}

# ファイルをコピー（名前の中の * も使える。フォルダ名なら中身ごと）
function Copy-Files($fromDir, $toDir, [string[]]$names) {
  foreach ($n in $names) {
    $items = Get-ChildItem -Path (Join-Path $fromDir $n) -ErrorAction SilentlyContinue
    if (-not $items) { throw "見つかりません: $(Join-Path $fromDir $n)" }
    foreach ($it in $items) {
      $rel = $it.FullName.Substring($fromDir.Length).TrimStart('\')
      $dst = Join-Path $toDir $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
      Copy-Item -LiteralPath $it.FullName -Destination $dst -Force -Recurse
    }
  }
}

# 家の OBS の設定で使っている、フォルダの外の絵や音（あれば）を 素材\外配信\ にコピーする
function Copy-Outside($file, $toDir, $name) {
  if (Test-Path -LiteralPath $file) {
    New-Item -ItemType Directory -Force -Path $toDir | Out-Null
    Copy-Item -LiteralPath $file -Destination (Join-Path $toDir $name) -Force
  } else { Write-Warning "見つからないので飛ばしました: $file" }
}

# ---- カットイン（フォロー・サブスク・ナイスパ・ACE CHANCE） ----
$src = Join-Path $tools "カットイン演出"; $dst = Join-Path $out "カットイン"
Copy-Page "$src\演出.html" "$dst\演出.html"
Copy-Files "$src\素材" "$dst\素材" @("DelaGothicOne-Regular.ttf", "OFL_DelaGothicOne.txt", "カットイン素材.mp4",
  "カットイン_青.wav", "カットイン_赤.wav", "表情\笑顔.png", "表情\怒り.png")

# ---- P3R召喚（レイド） ----
$src = Join-Path $tools "P3Rカットイン"; $dst = Join-Path $out "P3R召喚"
Copy-Page "$src\召喚.html" "$dst\召喚.html"
Copy-Files $src $dst @("帯.js")
Copy-Files "$src\素材" "$dst\素材" @("立ち絵.png", "型", "召喚")
Copy-Files "$src\素材\Kling" "$dst\素材\Kling" @("コマ.json", "コマ")
Copy-Outside "$drive\キャラ_P5風.png" "$dst\素材\外配信" "キャラ.png"

# ---- P3Rイベントカットイン（りょ！・HI!） 合図ファイルの見張りは外では使わないので止める ----
$src = Join-Path $tools "P3Rイベントカットイン"; $dst = Join-Path $out "P3Rイベント"
Copy-Page "$src\演出.html" "$dst\演出.html" "" @(,@('if (!query.has("t")) watchSignal();', '/* 外配信では合図ファイルを見張らない */'))
Copy-Files "$src\素材" "$dst\素材" @("型", "立ち絵.png", "効果音.wav")
Copy-Outside "$drive\キャラ_P5風_怒2_睨み.png" "$dst\素材\外配信" "キャラ.png"

# ---- オレカ（カットイン・ルーレット） Streamer.bot にはつながず、親ページから引き換えを受け取る ----
$src = Join-Path $tools "オレカ演出"; $dst = Join-Path $out "オレカ"
foreach ($p in "カットイン.html", "ルーレット.html") {
  Copy-Page "$src\$p" "$dst\$p" "" @(,@('listenRedemptions(', 'void 0 && listenRedemptions('))
}
Copy-Files $src $dst @("共通.js")
Copy-Files "$src\素材" "$dst\素材" @("DelaGothicOne-Regular.ttf", "キャラ.png", "写真.png", "立ち絵.webp")
Copy-Outside "$drive\素材\画像\アイコン\1.png" "$dst\素材\外配信" "絵1.png"
Copy-Outside "$drive\素材\画像\アイコン\yEq5YiAwAirJhwr1699605570_1699605583.png" "$dst\素材\外配信" "絵2.png"

# ---- パチンコ（大当り。家と同じ「先バレ→依頼品」） ----
$src = Join-Path $tools "パチンコ演出"; $dst = Join-Path $out "パチンコ"
Copy-Page "$src\演出.html" "$dst\演出.html" $pachinkoPatch
Copy-Files "$src\素材" "$dst\素材" @("DelaGothicOne-Regular.ttf", "MPLUSRounded1c-Black.ttf")

# ---- 論破・異議あり ----
$src = Join-Path $tools "論破演出"; $dst = Join-Path $out "論破"
Copy-Page "$src\演出.html" "$dst\演出.html"
Copy-Files "$src\素材" "$dst\素材" @("論破素材.mp4", "DelaGothicOne-Regular.ttf", "立ち絵.png", "論破.wav")
Copy-Outside "$drive\素材\効果音\配信演出用\nc103394_それは違うよ！.wav" "$dst\素材\外配信" "それは違うよ.wav"

$src = Join-Path $tools "異議あり演出"; $dst = Join-Path $out "異議あり"
Copy-Page "$src\演出.html" "$dst\演出.html"
Copy-Files "$src\素材" "$dst\素材" @("異議あり.png", "キャラ.png", "異議あり.wav")

# ---- 戦闘メニュー（チャットの !fx でだけ出す） ----
$src = Join-Path $tools "戦闘メニュー演出"; $dst = Join-Path $out "戦闘メニュー"
Copy-Page "$src\メニュー.html" "$dst\メニュー.html"
Copy-Files "$src\素材" "$dst\素材" @("DelaGothicOne-Regular.ttf")

# ---- ミーム（音） ----
$src = Join-Path $tools "ミーム演出\素材"; $dst = Join-Path $out "ミーム"
Copy-Files $src $dst @("VINEBOOM.wav", "WOW.wav", "RIZZ.wav", "CREDITS.wav")

# ---- なでなで（手のコマ） ----
Copy-Files (Join-Path $tools "なでなで演出\素材") (Join-Path $out "なでなで") @("手_*.png")

# ---- デスワイプ（どくろの絵。家の OBS で使っているもの → なければ元のどくろ） ----
$dst = Join-Path $out "デスワイプ"
Copy-Files (Join-Path $tools "デスワイプ\素材") $dst @("どくろ.png")
Copy-Outside "$env:USERPROFILE\Downloads\lazuri_skull_mark_transparent (1).png" $dst "どくろ_らずりー.png"

Write-Host "そろえました: $out"
Write-Host "続けて 動画を変換する.ps1 を実行してください（iPhone 用の動画と音を作ります）"

# 透明つきの webm（iPhone で再生できない）を、iPhone でも使える形に変換する。
#   動画：上半分に色、下半分に透明度（白いほど濃い）を並べた普通の mp4。演出/共通/動画.html の key=stack で組み立て直す
#   音　：動画の中の音を、別の m4a ファイルに取り出す（音は親ページが鳴らすため）
# 家用のファイルは読むだけ。ショート動画編集ツールの ffmpeg を借りて使う。
# 実行: powershell -ExecutionPolicy Bypass -File 動画を変換する.ps1

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$tools = Split-Path $here -Parent
$ffmpeg = Join-Path $tools "ショート動画編集ツール\tools\ffmpeg\bin\ffmpeg.exe"

function Run-Ffmpeg([string[]]$a) {
  & $ffmpeg -hide_banner -loglevel error -y @a
  if ($LASTEXITCODE -ne 0) { throw "ffmpeg に失敗: $($a -join ' ')" }
}

# 透明つき webm → 上下に並べた mp4（width=横幅、fps、len=秒（0なら全部））
function Convert-Stack($src, $dst, [int]$width, [int]$fps, [double]$len) {
  New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
  $t = @(); if ($len -gt 0) { $t = @("-t", "$len") }
  $fc = "[0:v]fps=$fps,scale=${width}:-2,format=rgba,split[c][a];" +
        "[a]alphaextract,format=yuv420p[a2];[c]format=yuv420p[c2];[c2][a2]vstack,format=yuv420p[v]"
  Run-Ffmpeg (@("-c:v", "libvpx-vp9", "-i", $src) + $t + @("-filter_complex", $fc, "-map", "[v]", "-an",
    "-c:v", "libx264", "-profile:v", "main", "-crf", "23", "-preset", "slow", "-movflags", "+faststart", $dst))
}

# 音を取り出す / 変換する（start=始まり秒、len=秒（0なら全部））
function Convert-Audio($src, $dst, [double]$start = 0, [double]$len = 0) {
  New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
  $t = @(); if ($len -gt 0) { $t = @("-t", "$len") }
  Run-Ffmpeg (@("-ss", "$start", "-i", $src) + $t + @("-vn", "-c:a", "aac", "-b:a", "160k", $dst))
}

# 不透明な動画をそのまま縮める（音なし）
function Convert-Plain($src, $dst, [int]$width) {
  New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
  Run-Ffmpeg @("-i", $src, "-vf", "scale=${width}:-2", "-an", "-c:v", "libx264", "-profile:v", "main",
    "-crf", "23", "-preset", "slow", "-movflags", "+faststart", $dst)
}

$out = Join-Path $here "演出"

# ミーム：ハート（wow 3.7秒・rizz 1.9秒で切るので、初めの4秒だけ）
Convert-Stack (Join-Path $tools "ミーム演出\素材\ハート.webm") (Join-Path $out "ミーム\ハート_stack.mp4") 1280 30 4

# ToBeContinued：矢印の動画と、その音
$s = Join-Path $tools "ToBeContinued演出\素材\ToBeContinued.webm"
Convert-Stack $s (Join-Path $out "ToBeContinued\ToBeContinued_stack.mp4") 640 30 0
Convert-Audio $s (Join-Path $out "ToBeContinued\ToBeContinued.m4a")

# ガリレオ：数式（暗い幕も入っている）と BGM
Convert-Stack (Join-Path $tools "ガリレオ演出\素材\数式.webm") (Join-Path $out "ガリレオ\数式_stack.mp4") 1280 30 0
Convert-Audio (Join-Path $tools "ガリレオ演出\素材\BGM.wav") (Join-Path $out "ガリレオ\BGM.m4a")

# WASTED：動画とその音
$s = Join-Path $tools "ゲームオーバー演出\素材\WASTED.webm"
Convert-Stack $s (Join-Path $out "WASTED\WASTED_stack.mp4") 1280 25 0
Convert-Audio $s (Join-Path $out "WASTED\WASTED.m4a")

# GAME OVER：不透明な動画（そのまま）と、その音
$s = Join-Path $tools "ゲームオーバー演出\素材\GAMEOVER.mp4"
Convert-Plain $s (Join-Path $out "GAMEOVER\GAMEOVER.mp4") 1280
Convert-Audio $s (Join-Path $out "GAMEOVER\GAMEOVER.m4a")

# デスワイプ：BGM 2曲
Convert-Audio (Join-Path $tools "デスワイプ\素材\BGM_画面全体.wav") (Join-Path $out "デスワイプ\BGM_画面全体.m4a")
Convert-Audio (Join-Path $tools "デスワイプ\素材\BGM_顔ドーン.wav") (Join-Path $out "デスワイプ\BGM_顔ドーン.m4a")

# パチンコ：先バレ→依頼品の動画（透明つき webm 43MB → 上下に並べた mp4）と、その効果音
$s = Join-Path $tools "パチンコ演出\素材"
Convert-Stack "$s\動画\依頼品_後半.webm" (Join-Path $out "パチンコ\素材\動画\依頼品_後半_stack.mp4") 1280 30 0
Convert-Audio "$s\当たり_先バレ依頼品.wav" (Join-Path $out "パチンコ\当たり.m4a")

Write-Host "変換しました: $out"

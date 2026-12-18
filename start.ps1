# 一键启动：拉起后端 → 等它就绪 → 打开页面
# 用法：
#   powershell -ExecutionPolicy Bypass -File start.ps1            （启动 + 开浏览器）
#   powershell -ExecutionPolicy Bypass -File start.ps1 -NoBrowser （只启动，开机自启用这个）
param([switch]$NoBrowser)

$ErrorActionPreference = "Continue"
$Root = $PSScriptRoot
$Node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
$Entry = Join-Path $Root 'server\server.mjs'
$Port = 8765
$PortSetting = $env:PORT
$EnvFile = Join-Path $Root '.env'
if (-not $PortSetting -and (Test-Path -LiteralPath $EnvFile)) {
  $PortLine = Select-String -LiteralPath $EnvFile -Pattern '^\s*PORT\s*=\s*["'']?(\d+)["'']?\s*$' | Select-Object -First 1
  if ($PortLine) { $PortSetting = $PortLine.Matches[0].Groups[1].Value }
}
if ($PortSetting -match '^\d{1,5}$' -and [int]$PortSetting -ge 1 -and [int]$PortSetting -le 65535) { $Port = [int]$PortSetting }
$Url = "http://127.0.0.1:$Port/"
New-Item -ItemType Directory -Path (Join-Path $Root 'data') -Force | Out-Null
$PidFile = Join-Path $Root "data\server.pid"
$OutLog = Join-Path $Root "data\server.out.log"
$ErrLog = Join-Path $Root "data\server.err.log"

function Test-Port {
  param([int]$p)
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $c.Connect("127.0.0.1", $p)
    $c.Close()
    return $true
  } catch { return $false }
}

Write-Host "[1/3] 检查端口 $Port ..." -ForegroundColor Cyan
if (Test-Port -p $Port) {
  Write-Host "      后端已经在跑，跳过启动。" -ForegroundColor Yellow
} else {
  Write-Host "[2/3] 启动后端 ..." -ForegroundColor Cyan
  if (-not $Node -or -not (Test-Path -LiteralPath $Node)) { Write-Host "找不到 node：$Node" -ForegroundColor Red; exit 1 }
  if (-not (Test-Path (Join-Path $Root "node_modules\@pixiv\three-vrm")) -or -not (Test-Path (Join-Path $Root "web\vendor\stage.js"))) {
    Write-Host "      缺少依赖，先装一次 ..." -ForegroundColor Yellow
    Push-Location $Root
    $Npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
    if (-not $Npm) { Pop-Location; throw 'npm.cmd not found on PATH' }
    & $Npm ci --no-audit --no-fund | Out-Host
    if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
    Pop-Location
  }
  $proc = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
  Set-Content -Path $PidFile -Value $proc.Id -Encoding ascii
  Write-Host "      PID $($proc.Id) 已启动，等它就绪 ..." -ForegroundColor Gray

  $ok = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    try {
      $r = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port/health" -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch {}
  }
  if (-not $ok) {
    Write-Host "      启动超时，看看日志：$ErrLog" -ForegroundColor Red
    exit 1
  }
  $h = (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port/health").Content | ConvertFrom-Json
  Write-Host "      就绪：ASR=$(if($h.asr.ready){'ok'}else{'等待'})  LLM=$($h.llm.provider)  TTS=$($h.tts.engine)" -ForegroundColor Green
}

if (-not $NoBrowser) {
  Write-Host "[3/3] 打开页面：$Url" -ForegroundColor Cyan
  Start-Process $Url
} else {
  Write-Host "[3/3] 已跳过浏览器（-NoBrowser）" -ForegroundColor Gray
}
Write-Host "完成。要停掉：双击 stop.bat" -ForegroundColor Green
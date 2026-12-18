# 打开「大肥鱼 · 实时交互」应用窗口
# 逻辑：后端没跑 → 静默拉起（start.ps1 -NoBrowser）→ 等 /health → Edge --app 独立窗口
# 桌面快捷方式指向同目录的「打开大肥鱼实时交互.vbs」，由 vbs 静默调用本脚本（不闪黑框）
$ErrorActionPreference = 'SilentlyContinue'
$Root = $PSScriptRoot
$Port = 8765
$PortSetting = $env:PORT
$EnvFile = Join-Path $Root '.env'
if (-not $PortSetting -and (Test-Path -LiteralPath $EnvFile)) {
  $PortLine = Select-String -LiteralPath $EnvFile -Pattern '^\s*PORT\s*=\s*["'']?(\d+)["'']?\s*$' | Select-Object -First 1
  if ($PortLine) { $PortSetting = $PortLine.Matches[0].Groups[1].Value }
}
if ($PortSetting -match '^\d{1,5}$' -and [int]$PortSetting -ge 1 -and [int]$PortSetting -le 65535) { $Port = [int]$PortSetting }
$Url = "http://127.0.0.1:$Port/"
$Health = "http://127.0.0.1:$Port/health"
$EdgeCandidates = @(
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)

function Get-HealthCode {
  try { return (Invoke-WebRequest -UseBasicParsing $Health -TimeoutSec 2).StatusCode } catch { return 0 }
}

# 1) 后端就绪检查（没跑就拉起来）
if ((Get-HealthCode) -ne 200) {
  Start-Process -FilePath 'powershell.exe' `
    -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + (Join-Path $Root 'start.ps1') + '"'), '-NoBrowser' `
    -WindowStyle Hidden
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if ((Get-HealthCode) -eq 200) { break }
  }
}

if ((Get-HealthCode) -ne 200) {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show(
    "后端没能在 20 秒内起来。`n`n排查：双击 $Root\start.bat 看报错，或查看 $Root\data\server.err.log",
    '大肥鱼 · 实时交互')
  return
}

# 2) 已经开着应用窗口就不再重复开
$running = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" |
  Where-Object { $_.CommandLine -like "*--app=http://127.0.0.1:$Port/*" }
if ($running) { return }

# 3) 找 Edge，用专用 profile 开独立应用窗口
$edge = $null
foreach ($p in $EdgeCandidates) { if (Test-Path $p) { $edge = $p; break } }
if (-not $edge) { Start-Process $Url; return }

$profileDir = Join-Path $Root 'data\.window-profile'
Start-Process -FilePath $edge -ArgumentList @(
  "--app=$Url",
  '--window-size=1280,900',
  '--window-position=140,70',
  ("--user-data-dir=`"$profileDir`""),
  '--no-first-run',
  '--no-default-browser-check'
)
# 停掉后端：优先用 data\server.pid，找不到就按命令行匹配
$Root = $PSScriptRoot
$PidFile = Join-Path $Root "data\server.pid"
$killed = 0
$Entry = Join-Path $Root 'server\server.mjs'
function Test-ProjectServer($Proc) {
  return $Proc -and $Proc.Name -eq 'node.exe' -and $Proc.CommandLine -and $Proc.CommandLine.IndexOf(('"' + $Entry + '"'), [StringComparison]::OrdinalIgnoreCase) -ge 0
}

if (Test-Path $PidFile) {
  $pidText = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  $serverPid = 0
  if ([int]::TryParse("$pidText".Trim(), [ref]$serverPid)) {
    try {
      $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$serverPid"
      if (-not (Test-ProjectServer $candidate)) { throw 'PID belongs to a different process' }
      Stop-Process -Id $serverPid -Force -ErrorAction Stop
      Write-Host "已停止后端 PID $serverPid" -ForegroundColor Green
      $killed++
    } catch { Write-Host "PID $serverPid 已不在运行" -ForegroundColor Gray }
  }
  Remove-Item $PidFile -ErrorAction SilentlyContinue
}

# 兜底：按命令行找 server.mjs（只杀这一个，不要 Stop-Process -Name node）
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { Test-ProjectServer $_ } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "已停止后端 PID $($_.ProcessId)" -ForegroundColor Green
    $killed++
  }

if ($killed -eq 0) { Write-Host "没有在运行的后端。" -ForegroundColor Yellow }
Write-Host "注意：ASR/TTS 的 python 子进程会随后端一起退出。" -ForegroundColor Gray
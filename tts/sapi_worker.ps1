# Persistent SAPI TTS sidecar (same newline-JSON protocol as the python worker).
# ASCII-only on purpose: Windows PowerShell 5.1 reads BOM-less files as ANSI and
# mangles non-ASCII source, which silently broke the script earlier.
param([string]$Voice = "Microsoft Huihui Desktop", [int]$Rate = 2)

$ErrorActionPreference = "Stop"
# Node speaks UTF-8 on both pipes; without this PowerShell decodes CJK as GBK.
try { [Console]::InputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
Add-Type -AssemblyName System.Speech

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$installed = @()
try {
  foreach ($v in $synth.GetInstalledVoices()) {
    if ($v.Enabled) { $installed += $v.VoiceInfo.Name }
  }
} catch {}
$target = $null
if ($Voice -and ($installed -contains $Voice)) { $target = $Voice }
if (-not $target) { $target = ($installed | Where-Object { $_ -like "*Huihui*" } | Select-Object -First 1) }
if (-not $target -and $installed.Count -gt 0) { $target = $installed[0] }
if ($target) { try { $synth.SelectVoice($target) } catch {} }
$synth.Rate = $Rate

# Render into memory instead of temp files.
$global:TtsBuf = New-Object System.IO.MemoryStream
$synth.SetOutputToWaveStream([System.IO.Stream]$global:TtsBuf)

function Emit($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 6
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

Emit @{ type = "ready"; engine = "sapi"; voice = $synth.Voice.Name; rate = $Rate; installed = ($installed -join "|") }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }

  try { $msg = $line | ConvertFrom-Json } catch { Emit @{ type = "error"; id = $null; message = "bad json" }; continue }

  if ($msg.type -eq "ping") { Emit @{ type = "pong" }; continue }
  if ($msg.type -eq "shutdown") { break }
  if ($msg.type -eq "config") {
    if ($msg.voice) { try { $synth.SelectVoice($msg.voice) } catch {} }
    if ($null -ne $msg.rate) { $synth.Rate = [int]$msg.rate }
    Emit @{ type = "config_ok"; voice = $synth.Voice.Name; rate = $synth.Rate }
    continue
  }

  $id = $msg.id
  $text = "$($msg.text)".Trim()
  if (-not $text) { Emit @{ type = "error"; id = $id; message = "empty text" }; continue }

  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $global:TtsBuf.SetLength(0)
    $global:TtsBuf.Position = 0
    $synth.Speak($text)
    $bytes = $global:TtsBuf.ToArray()
    $sw.Stop()
    Emit @{
      id = $id
      type = "audio"
      b64 = [Convert]::ToBase64String($bytes)
      bytes = $bytes.Length
      ms = $sw.ElapsedMilliseconds
      chars = $text.Length
      sampleRate = 22050
      marks = @()
    }
  } catch {
    Emit @{ id = $id; type = "error"; message = "$($_.Exception.Message)" }
  }
}

$synth.Dispose()
# ASCII-only diagnostics for SAPI under different parents
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = @()
foreach ($v in $s.GetInstalledVoices()) { if ($v.Enabled) { $voices += $v.VoiceInfo.Name } }
"installed=$($voices -join '|')"
"current_before=" + $(if ($s.Voice) { $s.Voice.Name } else { "NULL" })
try { $s.SelectVoice($voices[0]); "select_ok" } catch { "select_err=" + $_.Exception.Message }
"current_after=" + $(if ($s.Voice) { $s.Voice.Name } else { "NULL" })

# 1) to file
try {
  $s.SetOutputToWaveFile("$env:TEMP\diag_sapi.wav")
  $s.Speak("test 123 abc")
  $s.SetOutputToNull()
  $len = (Get-Item "$env:TEMP\diag_sapi.wav").Length
  "file_ok bytes=$len"
  Remove-Item "$env:TEMP\diag_sapi.wav" -ErrorAction SilentlyContinue
} catch { "file_err=" + $_.Exception.Message }

# 2) to memory stream
try {
  $ms = New-Object System.IO.MemoryStream
  $s.SetOutputToWaveStream($ms)
  $s.Speak("test 456 def")
  "mem_ok bytes=" + $ms.Length
} catch { "mem_err=" + $_.Exception.Message }

$s.Dispose()
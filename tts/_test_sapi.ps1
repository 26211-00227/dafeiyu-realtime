Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$buf = New-Object System.IO.MemoryStream
"buf_null=" + ($null -eq $buf)
"buf_type=" + $buf.GetType().FullName
try {
  $s.SetOutputToWaveStream($buf)
  "set_output_ok"
} catch {
  "err1: " + $_.Exception.Message
}
try {
  $s.Speak("你好，测试内存流合成。")
  $bytes = $buf.ToArray()
  "bytes=" + $bytes.Length
} catch {
  "err2: " + $_.Exception.Message
}
$s.Dispose()
# 注册开机自启：在"启动"文件夹里放一个快捷方式，指到 start.bat -NoBrowser
# 只启动后端服务，不自动弹浏览器
$Root = $PSScriptRoot
$Startup = [Environment]::GetFolderPath('Startup')
$Link = Join-Path $Startup "大肥鱼实时交互.lnk"

$Wsh = New-Object -ComObject WScript.Shell
$sc = $Wsh.CreateShortcut($Link)
$sc.TargetPath = Join-Path $Root "start.bat"
$sc.Arguments = "-NoBrowser"
$sc.WorkingDirectory = $Root
$sc.WindowStyle = 7          # 最小化，不闪黑框
$sc.Description = "启动大肥鱼实时语音交互后端"
$sc.Save()

Write-Host "已创建开机自启快捷方式：" -ForegroundColor Green
Write-Host "  $Link" -ForegroundColor Gray
Write-Host "下次登录会自动启动后端（后台），需要打开页面时双击 start.bat 即可。" -ForegroundColor Gray
Write-Host "取消自启：双击 uninstall-autostart.bat" -ForegroundColor Gray
# 取消开机自启：删掉"启动"文件夹里的快捷方式
$Startup = [Environment]::GetFolderPath("Startup")
$Link = Join-Path $Startup "大肥鱼实时交互.lnk"
if (Test-Path $Link) { Remove-Item $Link -Force; Write-Host "已删除自启快捷方式" -ForegroundColor Green }
else { Write-Host "没有找到自启快捷方式" -ForegroundColor Yellow }

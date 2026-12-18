Option Explicit
' 双击无窗口启动「大肥鱼 · 实时交互」：先确保后端在跑，再用 Edge 应用窗口打开页面
Dim fso, sh, base, ps1
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
ps1  = base & "\open-app.ps1"
sh.CurrentDirectory = base
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, False
@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or newer first.
  goto fail
)
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 python -m venv .venv
)
if not exist ".venv\Scripts\python.exe" (
  echo Install Python 3.12 or 3.14 first.
  goto fail
)
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto fail
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto fail
if not exist ".env" copy ".env.example" ".env" >nul
call start.bat
exit /b
:fail
echo Setup did not finish. Check the error above.
pause
exit /b 1

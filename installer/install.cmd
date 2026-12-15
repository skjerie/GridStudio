@echo off
setlocal
set "APPDIR=%LOCALAPPDATA%\MagicQ Grid Studio"

taskkill /F /IM GridStudioWin.exe >nul 2>&1
ping -n 2 127.0.0.1 >nul

if not exist "%APPDIR%" mkdir "%APPDIR%"

set "TRIES=0"
:copy_retry
set /a TRIES+=1
copy /Y "%~dp0GridStudioWin.exe" "%APPDIR%\GridStudioWin.exe" >nul 2>&1
if not errorlevel 1 goto copy_ok
if %TRIES% GEQ 5 exit /b 1
ping -n 2 127.0.0.1 >nul
goto copy_retry

:copy_ok
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$exe = Join-Path $env:LOCALAPPDATA 'MagicQ Grid Studio\GridStudioWin.exe';" ^
  "$dir = Split-Path $exe;" ^
  "$ws = New-Object -ComObject WScript.Shell;" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$programs = [Environment]::GetFolderPath('Programs');" ^
  "foreach ($base in @($desktop, $programs)) {" ^
  "  if ($base -and (Test-Path $base)) {" ^
  "    $lnk = $ws.CreateShortcut((Join-Path $base 'MagicQ Grid Studio.lnk'));" ^
  "    $lnk.TargetPath = $exe;" ^
  "    $lnk.WorkingDirectory = $dir;" ^
  "    $lnk.IconLocation = \"$exe,0\";" ^
  "    $lnk.Save();" ^
  "  }" ^
  "}"

start "" "%APPDIR%\GridStudioWin.exe"
exit /b 0

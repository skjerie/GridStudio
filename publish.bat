@echo off
setlocal
cd /d "%~dp0"
echo === 1. Building React + PixiJS UI ===
cd ui
call npm install || exit /b 1
call npm run build || exit /b 1
cd ..
echo.
echo === 2. Publishing GridStudioWin.exe ===
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o publish || exit /b 1
copy /Y publish\GridStudioWin.exe "%USERPROFILE%\Desktop\GridStudioWin.exe" >nul
echo.
echo DONE: %~dp0publish\GridStudioWin.exe
echo COPIED TO DESKTOP: %USERPROFILE%\Desktop\GridStudioWin.exe
pause

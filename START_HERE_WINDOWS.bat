@echo off
cd /d "%~dp0"
echo Installing DocuMind AI dependencies...
call npm install
if errorlevel 1 (
  echo Dependency installation failed. Check your internet connection and Node.js installation.
  pause
  exit /b 1
)
echo Starting DocuMind AI...
call npm run dev -- --host 0.0.0.0
pause

@echo off
setlocal

echo DocuMind AI - publish this folder to GitHub
echo Repository: https://github.com/Aryan-YT/DocuMind-AI

git --version >nul 2>&1
if errorlevel 1 (
  echo ERROR: Git is not installed or is not available in PATH.
  echo Install Git for Windows, reopen this folder, and run this script again.
  pause
  exit /b 1
)

if not exist ".git" (
  git init
  if errorlevel 1 goto failed
)

git branch -M main
git add .
if errorlevel 1 goto failed

git diff --cached --quiet
if not errorlevel 1 (
  echo No new staged changes were found. If this is a fresh folder, check that files were extracted correctly.
  pause
  exit /b 1
)

git commit -m "Initial commit: DocuMind AI source"
if errorlevel 1 goto failed

git remote get-url origin >nul 2>&1
if errorlevel 1 (
  git remote add origin https://github.com/Aryan-YT/DocuMind-AI.git
  if errorlevel 1 goto failed
) else (
  for /f "delims=" %%U in ('git remote get-url origin') do set "CURRENT_ORIGIN=%%U"
  if /I not "%CURRENT_ORIGIN%"=="https://github.com/Aryan-YT/DocuMind-AI.git" (
    echo ERROR: This folder already has a different origin: %CURRENT_ORIGIN%
    echo Check the remote before pushing. No remote was changed.
    pause
    exit /b 1
  )
)

git push -u origin main
if errorlevel 1 goto failed

echo.
echo SUCCESS: DocuMind AI source has been pushed to GitHub.
echo https://github.com/Aryan-YT/DocuMind-AI
pause
exit /b 0

:failed
echo.
echo Publishing did not complete. Read the Git error above and retry after resolving it.
pause
exit /b 1

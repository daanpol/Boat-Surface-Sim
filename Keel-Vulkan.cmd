@echo off
setlocal
rem Keep this optional Vulkan session separate from ordinary browser windows.
set "browser=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%browser%" set "browser=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not exist "%browser%" set "browser=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%browser%" set "browser=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%browser%" (
  echo Chrome or Edge was not found. Open Keel.html directly in a WebGL 2 browser.
  pause
  exit /b 1
)
if not exist "%~dp0Keel.html" (
  echo Extract Keel.html and Keel-Vulkan.cmd to the same folder first.
  pause
  exit /b 1
)
start "" "%browser%" --user-data-dir="%LOCALAPPDATA%\Keel\Vulkan" --no-first-run --no-default-browser-check --use-gl=angle --use-angle=vulkan "%~dp0Keel.html"

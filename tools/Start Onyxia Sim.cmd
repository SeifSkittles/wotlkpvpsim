@echo off
setlocal
cd /d "%~dp0"
echo Warmane Onyxia Simulator - WotLK 3.3.5a
echo Keep this window open while using the simulator.
echo If the browser does not open, visit http://localhost:3333/wotlk/
echo.
"%~dp0OnyxiaSim.exe" -nvc
if errorlevel 1 (
  echo.
  echo The simulator exited. Check the message above.
  pause
)
endlocal

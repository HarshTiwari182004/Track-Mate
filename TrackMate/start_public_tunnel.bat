@echo off
echo Starting public tunnel...
echo Press Ctrl+C to stop.
echo.
ssh -R 80:localhost:8000 serveo.net
pause

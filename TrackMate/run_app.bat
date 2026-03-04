@echo off
echo Starting TrackMate Local Server...
echo Access the dashboard at: http://localhost:8000
echo.
cd /d "%~dp0"
call .venv\Scripts\activate
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
pause

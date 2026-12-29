@echo off
title Iris
cd /d "%~dp0"
where py >nul 2>nul && (py -3 serve.py & goto end)
where python >nul 2>nul && (python serve.py & goto end)
echo Python 3 is needed to start the app: https://www.python.org/downloads/
:end
pause

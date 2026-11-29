@echo off
title Trace Studio - Azhan Masood
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto usepython
py -3 start.py
goto done
:usepython
python start.py
:done
if errorlevel 1 pause

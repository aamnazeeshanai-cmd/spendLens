@echo off
cd /d "%~dp0"
title SpendLens - AI expense tracker
set "PYEXE=%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe"
if exist "%PYEXE%" goto havepy
where py >nul 2>nul
if %errorlevel%==0 (set "PYEXE=py") else (set "PYEXE=python")
:havepy
echo Using Python: %PYEXE%
if not exist data\transactions.csv ( echo Generating synthetic data... & "%PYEXE%" generate_data.py )
if not exist models\model.joblib ( echo Training the model... & "%PYEXE%" train.py & "%PYEXE%" evaluate.py )
"%PYEXE%" app.py
pause

@echo off
cd /d "%~dp0"
title Atualizar Atlas IA
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Atualizar-Atlas.ps1"
echo.
pause

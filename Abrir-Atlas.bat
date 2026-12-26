@echo off
setlocal
cd /d "%~dp0"
title Atlas IA - Inicializador
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado. Instale pelo site https://nodejs.org/
  pause
  exit /b 1
)
if not exist "package.json" (
  echo Arquivo package.json nao encontrado nesta pasta.
  pause
  exit /b 1
)
echo Iniciando Atlas IA...
echo Endereco: http://127.0.0.1:4317
echo Mantenha esta janela aberta enquanto utiliza o Atlas.
echo.
start "" "http://127.0.0.1:4317"
node server.js
echo.
echo O Atlas foi encerrado ou ocorreu um erro.
pause

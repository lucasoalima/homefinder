@echo off
chcp 65001 >nul
title HomeFinder
cd /d "%~dp0"
echo.
echo  ==============================
echo    HomeFinder - iniciando...
echo  ==============================
echo.

rem Libera a porta 3000 se um servidor antigo do HomeFinder (node.exe) ficou preso nela.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":3000 .*LISTENING"') do (
  tasklist /fi "PID eq %%p" /fo csv /nh | findstr /i "node.exe" >nul && (
    echo  Encerrando servidor antigo na porta 3000 ^(PID %%p^)...
    taskkill /pid %%p /f >nul
  )
)

if not exist node_modules (
  echo  Instalando dependencias pela primeira vez...
  call npm install || goto :erro
)

rem Aplica migracoes novas do banco, se houver (rapido; nao apaga nada).
call npm run db:migrate >nul 2>&1

rem Abre o navegador assim que o servidor responder.
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:3000 | Out-Null; Start-Process 'http://localhost:3000'; break}catch{Start-Sleep 1}}"

echo  Servidor iniciando em http://localhost:3000
echo  O navegador abre sozinho quando estiver pronto.
echo  Para DESLIGAR o app, feche esta janela.
echo.
call npm run dev -- -p 3000
goto :eof

:erro
echo.
echo  Algo deu errado. Veja a mensagem acima.
pause

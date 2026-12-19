@echo off
setlocal EnableExtensions
if defined ORACLE_INNER goto :main
rem Relanca dentro de cmd /k: a janela fica aberta ate VOCE fechar (ou digitar exit).
set "ORACLE_INNER=1"
cmd /k ""%~f0""
exit /b

:main
title LoL Live Draft Oracle - Local Bridge
cd /d "%~dp0"
if errorlevel 1 goto :erro_pasta

where node >nul 2>nul
if errorlevel 1 goto :erro_node
if not exist "%~dp0lol_bridge.js" goto :erro_bridge
if not exist "%~dp0lol_live_draft_oracle_matchup_hud.html" goto :erro_html
set "FALTA="
for %%F in (01_estado_e_dados 02_conexao_bridge_e_draft 03_motor_de_recomendacao 04_plano_de_jogo 05_modais_e_selecao 06_calculo_de_atributos 07_otimizador_de_runas 08_simulador_team_fight 09_edicao_modos_analise_picks 10_precalculo) do if not exist "%~dp0js\%%F.js" set "FALTA=%%F.js"
if defined FALTA goto :erro_js

rem Porta unica para o bridge e o navegador (mude com: set ORACLE_PORT=3010)
if "%ORACLE_PORT%"=="" set "ORACLE_PORT=3007"

rem Nada roda escondido: o navegador e aberto pelo proprio bridge (a mensagem aparece aqui nesta janela).
rem Para nao abrir o navegador automaticamente: set ORACLE_OPEN_BROWSER=0 antes de rodar.
if "%ORACLE_OPEN_BROWSER%"=="" set "ORACLE_OPEN_BROWSER=1"

echo Verificando se ja existe um Oracle usando a porta %ORACLE_PORT%...
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%ORACLE_PORT% .*LISTENING"') do call :matar %%P

echo.
echo  Oracle em http://127.0.0.1:%ORACLE_PORT%
echo  Esta janela E o servidor. Ela so fecha quando VOCE fechar.
echo.
node "%~dp0lol_bridge.js"
echo.
echo [Oracle parou] Veja a mensagem acima. Esta janela continua aberta: feche quando quiser ou rode o .bat de novo.
goto :eof

:matar
rem Encerra SOMENTE um node.exe antigo do Oracle que esteja na nossa porta (mostra na tela o que faz).
tasklist /FI "PID eq %1" /FO CSV /NH 2>nul | find /I "node.exe" >nul
if errorlevel 1 goto :ocupada
echo Instancia antiga do Oracle encerrada, PID %1
taskkill /PID %1 /F >nul 2>nul
goto :eof
:ocupada
echo [AVISO] Porta %ORACLE_PORT% ocupada por outro programa, PID %1. Use outra porta: set ORACLE_PORT=3010
goto :eof

:erro_pasta
echo [ERRO] Nao consegui entrar na pasta do Oracle.
goto :fim
:erro_node
echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org e abra de novo.
goto :fim
:erro_bridge
echo [ERRO] lol_bridge.js nao encontrado em %~dp0
echo        Extraia o ZIP inteiro numa pasta antes de rodar o .bat.
goto :fim
:erro_html
echo [ERRO] lol_live_draft_oracle_matchup_hud.html nao encontrado em %~dp0
echo        Extraia o ZIP inteiro numa pasta antes de rodar o .bat.
goto :fim
:erro_js
echo [ERRO] js\%FALTA% nao encontrado. A pasta js precisa ficar ao lado do .bat.
echo        Extraia o ZIP inteiro numa pasta antes de rodar o .bat.
:fim
echo.
echo Esta janela fica aberta para voce ler o erro. Feche quando quiser.
goto :eof
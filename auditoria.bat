@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if not exist cache mkdir cache
echo [1/3] Validacao completa do motor (matchups, bot lane, builds, team fight)...
node validar_simulador.js > cache\validacao_stdout.txt 2>&1
type cache\validacao_stdout.txt
echo.
echo [2/3] Raio-X dos kits (dano bruto, recasts, N-esimo ataque, DataValues)...
node validar_simulador.js --kit Vayne Syndra Yone Singed Darius Jax Kled Aatrox Chogath Udyr DrMundo Taric Senna > cache\diagnostico_stdout.txt 2>&1
echo [3/3] Rodando duelos de teste (leva ~1 minuto)...
node precalcular_offline.js --duelos Vayne:Darius:TOP,Syndra:Yone:MID,Singed:Darius:TOP,Chogath:Kled:TOP,Kled:Darius:TOP,Darius:Garen:TOP,Darius:Jax:TOP 6 > cache\auditoria_duelos.txt 2>&1
type cache\auditoria_duelos.txt
echo.
echo PRONTO. Me mande estes 3 arquivos da pasta cache:
echo    cache\validacao_stdout.txt
echo    cache\diagnostico_stdout.txt
echo    cache\auditoria_duelos.txt
pause

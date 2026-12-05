@echo off
cd /d "%~dp0"
echo.
echo 7metro - Tokiko aurrebista / Vista previa local
echo Ireki arakatzailean / Abre en el navegador:
echo http://127.0.0.1:8765/#iritzia
echo.
echo Gelditzeko / Para detener: Ctrl+C
echo.
node server.mjs
pause

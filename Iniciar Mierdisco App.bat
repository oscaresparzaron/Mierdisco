
@echo off
title Mierdisco App
cd /d "%~dp0"

if not exist servidor.exe (
    echo ERROR: No se encuentra servidor.exe
    pause
    exit /b
)

echo Iniciando la magia...

servidor.exe

pause

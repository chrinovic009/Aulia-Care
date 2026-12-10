@echo off
rem Aulia Care : relier le serveur de cet etablissement a la console du proprietaire.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Relier-a-la-console.ps1" %*

@echo off
rem Aulia Care : configure ce poste (adresse du serveur et certificat HTTPS).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurer-poste.ps1"

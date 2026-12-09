@echo off
rem Aulia Care : installation sur le PC serveur de la clinique (mode clinique, HTTPS).
rem Double-cliquez une fois ; Windows demande les droits administrateur.
set "NOM=%~1"
if "%NOM%"=="" set "NOM=aulia-care.cms.local"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Installer-Aulia-Care-Clinique.ps1" -HostName "%NOM%"

@echo off
rem Double-cliquez une seule fois : Aulia Care démarrera ensuite tout seul
rem à chaque ouverture de session Windows (aucune commande à taper).
setlocal
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "TARGET=%~dp0AuliaCare-Demarrage.vbs"
(
  echo Set shell = CreateObject^("WScript.Shell"^)
  echo shell.Run "wscript.exe ""%TARGET%""", 0, False
) > "%STARTUP%\Aulia Care.vbs"
echo.
echo  Aulia Care demarrera automatiquement a chaque allumage du PC.
echo  Demarrage immediat en cours...
wscript.exe "%TARGET%"
echo  Journal : %LOCALAPPDATA%\AuliaCare\demarrage.log
echo.
pause

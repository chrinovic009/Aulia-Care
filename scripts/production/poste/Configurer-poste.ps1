# Aulia Care : prépare un poste de la clinique (réception, caisse, cabinet...).
# A lancer une fois par poste, depuis le dossier C:\AuliaCare-Postes copié du serveur,
# par « Configurer ce poste.cmd » (droits administrateur demandés).
# Le poste apprend l'adresse du serveur et fait confiance à son certificat HTTPS.
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    exit
}
function Fail([string]$text) { Write-Host "ECHEC : $text" -ForegroundColor Red; Read-Host 'Appuyez sur Entrée pour fermer'; exit 1 }
trap { Fail "$($_.Exception.Message)" }

$serverFile = Join-Path $PSScriptRoot 'serveur.txt'
$caFile = Join-Path $PSScriptRoot 'aulia-care-autorite.crt'
if (-not (Test-Path $caFile)) { Fail 'Fichier aulia-care-autorite.crt absent : copiez tout le dossier C:\AuliaCare-Postes du serveur.' }
$line = if (Test-Path $serverFile) { (Get-Content $serverFile | Select-Object -First 1).Trim() } else { '' }
$parts = $line -split '\s+'
$ip = if ($parts.Count -ge 2) { $parts[0] } else { Read-Host 'Adresse IP du serveur Aulia Care' }
$hostName = if ($parts.Count -ge 2) { $parts[1] } else { 'aulia-care.cms.local' }
if ($ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { Fail "Adresse IP invalide : $ip" }

$hostsPath = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
$kept = @(Get-Content $hostsPath -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch "(\s|^)$([regex]::Escape($hostName))(\s|$)" })
[System.IO.File]::WriteAllLines($hostsPath, ($kept + "$ip`t$hostName"), [System.Text.Encoding]::ASCII)
Write-Host "  $hostName -> $ip" -ForegroundColor Green

Import-Certificate -FilePath $caFile -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
Write-Host '  Certificat Aulia Care reconnu par ce poste.' -ForegroundColor Green

if (Test-NetConnection -ComputerName $hostName -Port 443 -InformationLevel Quiet -WarningAction SilentlyContinue) {
    Write-Host '  Le serveur répond.' -ForegroundColor Green
} else {
    Write-Host '  Le serveur ne répond pas encore : vérifiez qu''il est allumé et sur le même réseau.' -ForegroundColor Yellow
}
Write-Host ''
Write-Host "  Ouvrez https://$hostName dans Chrome ou Edge, connectez-vous, puis cliquez"
Write-Host '  « Installer l''application » : Aulia Care s''ouvrira ensuite dans sa propre fenêtre.'
Write-Host '  Fermez puis rouvrez le navigateur s''il était déjà ouvert.'
Start-Process "https://$hostName"
Read-Host 'Appuyez sur Entrée pour fermer'

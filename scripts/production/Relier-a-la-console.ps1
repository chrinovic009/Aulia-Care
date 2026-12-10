# Aulia Care : relier le serveur local de cet établissement à la console du propriétaire.
#
# A lancer une fois sur le PC serveur, par « Relier a la console.cmd ».
# Le serveur enverra toutes les 5 minutes un signal technique (version, CPU,
# mémoire, disque, dernière sauvegarde, état de la base) à la console centrale.
# Connexion sortante uniquement : aucun port à ouvrir, aucune donnée médicale.
# Sans Internet, l'établissement continue de travailler ; la console l'affiche hors ligne.
[CmdletBinding()]
param(
    [string]$PlatformUrl = ''
)

$ErrorActionPreference = 'Continue'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
function Ok([string]$text) { Write-Host "    $text" -ForegroundColor Green }
function Fail([string]$text) { Write-Host ''; Write-Host "ECHEC : $text" -ForegroundColor Red; Read-Host 'Appuyez sur Entrée pour fermer'; exit 1 }
trap { Fail "$($_.Exception.Message)" }

$secretsDir = Join-Path (Join-Path $env:USERPROFILE '.aulia-care') 'secrets'
$envFile = Join-Path $secretsDir '.env.prod'
if (-not (Test-Path $envFile)) { Fail "Aucune installation trouvée ($envFile). Installez d'abord Aulia Care sur ce PC." }

if (-not $PlatformUrl) { $PlatformUrl = Read-Host "Adresse de la console Aulia (ex. https://console.aulia-care.cd)" }
$PlatformUrl = $PlatformUrl.Trim().TrimEnd('/')
if ($PlatformUrl -notmatch '^https://[a-z0-9.-]+(:\d+)?(/.*)?$') { Fail 'Adresse invalide : elle doit commencer par https://' }

Write-Host "Collez la clé d'installation affichée dans la console (onglet Infrastructure). Elle ne s'affiche pas à l'écran."
$secure = Read-Host 'Clé' -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($key -notmatch '^aul_inst_[0-9a-f]{64}$') { Fail "Clé invalide : elle commence par aul_inst_ suivie de 64 caractères." }

# Remplace les anciennes valeurs, garde tout le reste du fichier intact.
$lines = @(Get-Content -LiteralPath $envFile | Where-Object { $_ -notmatch '^(AULIA_PLATFORM_URL|AULIA_INSTALLATION_KEY)=' })
$lines += "AULIA_PLATFORM_URL=$PlatformUrl"
$lines += "AULIA_INSTALLATION_KEY=$key"
[System.IO.File]::WriteAllLines($envFile, $lines, [System.Text.UTF8Encoding]::new($false))
$key = $null
Ok 'Clé enregistrée dans le dossier de secrets (jamais affichée).'

$env:AULIA_SECRETS_DIR = $secretsDir
Push-Location $root
docker compose --env-file $envFile -f (Join-Path $root 'docker-compose.prod.yml') up -d backend 2>&1 | Out-Null
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail 'Le redémarrage du serveur a échoué : relancez Aulia Care puis réessayez.' }
Ok 'Serveur redémarré. Le premier signal arrive dans la console sous une minute.'
Read-Host 'Appuyez sur Entrée pour fermer'

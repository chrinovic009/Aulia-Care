# Aulia Care : démarrage automatique à l'ouverture de la session Windows.
# Lance Docker Desktop s'il ne tourne pas, attend que Docker réponde, puis
# démarre (ou redémarre) tous les services d'Aulia Care. Aucune fenêtre ne
# s'affiche ; le journal est dans %LOCALAPPDATA%\AuliaCare\demarrage.log.
$ErrorActionPreference = 'Continue'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$logDir = Join-Path $env:LOCALAPPDATA 'AuliaCare'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'demarrage.log'
function Log([string]$message) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $message" | Out-File -Append $log -Encoding utf8 }

Log "Démarrage d'Aulia Care ($root)"

function DockerReady { docker info *> $null; return ($LASTEXITCODE -eq 0) }

if (-not (DockerReady)) {
  $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
  if (Test-Path $desktop) {
    Log 'Docker Desktop ne tourne pas : lancement.'
    Start-Process $desktop | Out-Null
  } else {
    Log "Docker Desktop introuvable ($desktop)."
  }
  # Docker Desktop peut prendre plusieurs minutes après l'allumage.
  for ($i = 0; $i -lt 120 -and -not (DockerReady); $i++) { Start-Sleep -Seconds 5 }
}

if (-not (DockerReady)) { Log 'Docker ne répond pas après 10 minutes : abandon.'; exit 1 }

Set-Location $root
# Toujours le fichier .env du projet : jamais --env-file .env.docker (mot de passe différent).
$output = docker compose up -d --remove-orphans 2>&1
$output | ForEach-Object { Log "$_" }
if ($LASTEXITCODE -ne 0) { Log "docker compose a échoué (code $LASTEXITCODE)."; exit $LASTEXITCODE }

# Attendre que l'application réponde, pour le journal.
for ($i = 0; $i -lt 60; $i++) {
  $state = docker inspect -f '{{.State.Health.Status}}' aulia-care-backend 2>$null
  if ($state -eq 'healthy') { break }
  Start-Sleep -Seconds 5
}
Log "Aulia Care est démarré (backend : $state). Application : https://localhost:5173"

# Aulia Care : installation sur le PC serveur d'une clinique (mode clinique, HTTPS).
#
# A lancer une seule fois, depuis le dossier du projet, par
# « Installer Aulia Care Clinique.cmd » (droits administrateur demandés).
# Le script :
#   1. vérifie Docker Desktop ;
#   2. crée des secrets neufs, propres à cette clinique (jamais ceux d'un autre PC) ;
#   3. crée l'autorité de certification locale et le certificat HTTPS du nom choisi ;
#   4. inscrit le nom dans le fichier hosts de ce PC et ouvre les ports 80/443 ;
#   5. construit et démarre Aulia Care en mode clinique (docker-compose.prod.yml) ;
#   6. crée, si vous le souhaitez, le premier compte plateforme ;
#   7. active le démarrage automatique et prépare le dossier à installer sur les autres postes.
# Il peut être relancé : ce qui existe déjà (secrets, certificats, données) est conservé.
[CmdletBinding()]
param(
    [string]$HostName = 'aulia-care.cms.local'
)

# 'Continue' : sous Windows PowerShell 5.1, 'Stop' ferait échouer docker et openssl dès
# qu'ils écrivent sur la sortie d'erreur (simple progression). Les erreurs réelles sont
# vérifiées une à une, et toute erreur bloquante non prévue arrête le script (trap).
$ErrorActionPreference = 'Continue'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-HostName', $HostName)
    exit
}

function Step([string]$text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Ok([string]$text) { Write-Host "    $text" -ForegroundColor Green }
function Warn([string]$text) { Write-Host "    $text" -ForegroundColor Yellow }
function Fail([string]$text) { Write-Host ''; Write-Host "ECHEC : $text" -ForegroundColor Red; Read-Host 'Appuyez sur Entrée pour fermer'; exit 1 }
trap { Fail "$($_.Exception.Message)" }

if ($HostName -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') { Fail "Nom de serveur invalide : $HostName" }

$auliaHome = Join-Path $env:USERPROFILE '.aulia-care'
$secretsDir = Join-Path $auliaHome 'secrets'
$envFile = Join-Path $secretsDir '.env.prod'
$tlsDir = Join-Path $secretsDir 'tls'
$caDir = Join-Path $auliaHome 'keys\tls-ca'
$postesDir = 'C:\AuliaCare-Postes'
$compose = @('compose', '--env-file', $envFile, '-f', (Join-Path $root 'docker-compose.prod.yml'))

Write-Host ''
Write-Host "  Installation d'Aulia Care (mode clinique) — https://$HostName" -ForegroundColor White
Write-Host "  Projet : $root"

# ---------------------------------------------------------------- 1. Docker
Step 'Docker Desktop'
function DockerReady { docker info *> $null; return ($LASTEXITCODE -eq 0) }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail 'Docker Desktop n''est pas installé (https://www.docker.com/products/docker-desktop/).' }
if (-not (DockerReady)) {
    $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (Test-Path $desktop) { Start-Process $desktop | Out-Null }
    Write-Host '    Démarrage de Docker Desktop (jusqu''à 5 minutes)...'
    for ($i = 0; $i -lt 60 -and -not (DockerReady); $i++) { Start-Sleep -Seconds 5 }
}
if (-not (DockerReady)) { Fail 'Docker ne répond pas. Ouvrez Docker Desktop, attendez qu''il soit prêt, puis relancez.' }
Ok 'Docker répond.'

# ---------------------------------------------------------------- 2. Secrets
Step 'Secrets de cette clinique'
function New-Secret([int]$Bytes = 48) {
    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($buffer); $rng.Dispose()
    return [Convert]::ToBase64String($buffer).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
New-Item -ItemType Directory -Force -Path $secretsDir, $tlsDir, $caDir -ErrorAction Stop | Out-Null
if (Test-Path $envFile) {
    Ok "Secrets existants conservés ($envFile)."
    $existingOrigin = (Get-Content $envFile | Where-Object { $_ -like 'CORS_ORIGIN=*' }) -replace '^CORS_ORIGIN=', ''
    if ($existingOrigin -and $existingOrigin -ne "https://$HostName") { Fail "Les secrets existants sont prévus pour $existingOrigin, pas pour https://$HostName." }
} else {
    $postgres = New-Secret; $redis = New-Secret
    $accessKey = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($accessKey); $rng.Dispose()
    $lines = @(
        "# Aulia Care — secrets de la clinique ($HostName), générés le $(Get-Date -Format 'yyyy-MM-dd HH:mm').",
        '# Ne jamais copier ce fichier dans le projet, sur GitHub ni sur un autre serveur.',
        'POSTGRES_USER=aulia',
        "POSTGRES_PASSWORD=$postgres",
        'POSTGRES_DB=aulia_care',
        "REDIS_PASSWORD=$redis",
        "DATABASE_URL=postgresql://aulia:$postgres@postgres:5432/aulia_care?schema=public",
        "REDIS_URL=redis://:$redis@redis:6379/0",
        "CORS_ORIGIN=https://$HostName",
        'PORT=3000',
        'MESSAGE_MEDIA_DIR=/var/lib/aulia-care/message-media',
        'IMAGING_PREVIEW_UPLOAD_DIR=/var/lib/aulia-care/imaging-previews',
        "JWT_SECRET=$(New-Secret)",
        "AULIA_ACCESS_CODE_KEY=$([Convert]::ToBase64String($accessKey))",
        "JWT_REFRESH_SECRET=$(New-Secret)",
        'JWT_ACCESS_EXPIRES_IN=15m',
        'JWT_REFRESH_EXPIRES_IN=7d',
        'AULIA_ENABLE_DIAGNOSTIC_AGENT=true',
        'AULIA_ENABLE_CONNECTED_CARE=true',
        'DIAGNOSTIC_AGENT_PORT=3100',
        'AULIA_DIAGNOSTIC_AGENT_URL=http://diagnostic-agent:3100',
        "DIAGNOSTIC_AGENT_SERVICE_SECRET=$(New-Secret)",
        'CONNECTED_CARE_PORT=3200',
        'AULIA_CORE_CONNECTED_CARE_URL=http://backend:3000/api',
        "CONNECTED_CARE_INGESTION_SECRET=$(New-Secret)",
        "CONNECTED_CARE_GATEWAY_SECRET=$(New-Secret)"
    )
    [System.IO.File]::WriteAllLines($envFile, $lines, [System.Text.UTF8Encoding]::new($false))
    # Lisible seulement par ce compte, SYSTEM et les administrateurs (SID : indépendant de la langue de Windows).
    & icacls $envFile /inheritance:r /grant:r "${env:USERNAME}:(R,W)" '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' | Out-Null
    Ok "Secrets neufs créés dans $secretsDir (aucune valeur affichée)."
}
[Environment]::SetEnvironmentVariable('AULIA_SECRETS_DIR', $secretsDir, 'User')
$env:AULIA_SECRETS_DIR = $secretsDir

# ---------------------------------------------------------------- 3. Certificat HTTPS
Step "Certificat HTTPS pour $HostName"
$openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
foreach ($candidate in @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe", "${env:ProgramFiles(x86)}\Git\usr\bin\openssl.exe")) {
    if (-not $openssl -and (Test-Path $candidate)) { $openssl = $candidate }
}
$caCrt = Join-Path $caDir 'ca.crt'; $caKey = Join-Path $caDir 'ca.key'
$fullchain = Join-Path $tlsDir 'fullchain.pem'; $privkey = Join-Path $tlsDir 'privkey.pem'
function Invoke-OpenSsl([string[]]$arguments) {
    $output = & $openssl @arguments 2>&1
    if ($LASTEXITCODE -ne 0) { Fail "openssl a échoué : $($output -join ' ')" }
}
$certMatches = $false
if ((Test-Path $fullchain) -and (Test-Path $privkey)) {
    try {
        $existing = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList $fullchain
        $certMatches = ($existing.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::DnsName, $false) -eq $HostName) -and ($existing.NotAfter -gt (Get-Date).AddDays(30))
    } catch { $certMatches = $false }
}
if ($certMatches) {
    Ok 'Certificat existant valide conservé.'
} else {
    if (-not $openssl) { Fail 'openssl est introuvable. Installez Git pour Windows (https://git-scm.com/download/win), puis relancez.' }
    $work = Join-Path $env:TEMP "aulia-tls-$(Get-Random)"
    New-Item -ItemType Directory -Force -Path $work | Out-Null
    try {
        if (-not ((Test-Path $caCrt) -and (Test-Path $caKey))) {
            $caCnf = Join-Path $work 'ca.cnf'
            @('[req]', 'distinguished_name=dn', 'x509_extensions=v3_ca', 'prompt=no', '[dn]', "CN=Aulia Care - autorite locale ($HostName)", 'O=Aulia Care', '[v3_ca]', 'basicConstraints=critical,CA:TRUE,pathlen:0', 'keyUsage=critical,keyCertSign,cRLSign', 'subjectKeyIdentifier=hash') | Set-Content -Encoding ascii $caCnf
            Invoke-OpenSsl @('req', '-x509', '-new', '-nodes', '-newkey', 'rsa:4096', '-sha256', '-days', '3650', '-keyout', $caKey, '-out', $caCrt, '-config', $caCnf)
            Ok 'Autorité de certification locale créée (valable 10 ans).'
        }
        $srvCnf = Join-Path $work 'server.cnf'
        @('[req]', 'distinguished_name=dn', 'prompt=no', '[dn]', "CN=$HostName", '[ext]', 'basicConstraints=CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment', 'extendedKeyUsage=serverAuth', "subjectAltName=DNS:$HostName", 'subjectKeyIdentifier=hash', 'authorityKeyIdentifier=keyid,issuer') | Set-Content -Encoding ascii $srvCnf
        $csr = Join-Path $work 'server.csr'; $crt = Join-Path $work 'server.crt'; $key = Join-Path $work 'server.key'
        Invoke-OpenSsl @('req', '-new', '-nodes', '-newkey', 'rsa:2048', '-keyout', $key, '-out', $csr, '-config', $srvCnf)
        Invoke-OpenSsl @('x509', '-req', '-in', $csr, '-CA', $caCrt, '-CAkey', $caKey, '-CAcreateserial', '-out', $crt, '-days', '825', '-sha256', '-extfile', $srvCnf, '-extensions', 'ext')
        Set-Content -Encoding ascii -Path $fullchain -Value ((Get-Content -Raw $crt) + (Get-Content -Raw $caCrt))
        Copy-Item -Force $key $privkey
        Ok 'Certificat du serveur créé (valable 825 jours).'
    } finally {
        Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
    }
}
Import-Certificate -FilePath $caCrt -CertStoreLocation 'Cert:\LocalMachine\Root' -ErrorAction Stop | Out-Null
Ok 'Autorité locale reconnue par ce PC.'

# ---------------------------------------------------------------- 4. Réseau
Step 'Nom du serveur et ports'
$hostsPath = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
function Set-HostsEntry([string]$address) {
    $kept = @(Get-Content $hostsPath -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch "(\s|^)$([regex]::Escape($HostName))(\s|$)" })
    [System.IO.File]::WriteAllLines($hostsPath, ($kept + "$address`t$HostName"), [System.Text.Encoding]::ASCII)
}
Set-HostsEntry '127.0.0.1'
Ok "$HostName pointe vers ce PC."
foreach ($port in 80, 443) {
    if (-not (Get-NetFirewallRule -DisplayName "Aulia Care $port" -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName "Aulia Care $port" -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private, Domain -ErrorAction Stop | Out-Null
    }
}
Ok 'Ports 80 et 443 ouverts sur le réseau local (profil privé).'
$net = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
$serverIp = if ($net) { @($net.IPv4Address)[0].IPAddress } else { $null }
if ($serverIp) {
    Ok "Adresse de ce PC sur le réseau : $serverIp"
    $category = (Get-NetConnectionProfile -InterfaceIndex $net.InterfaceIndex -ErrorAction SilentlyContinue).NetworkCategory
    if ("$category" -eq 'Public') { Warn 'Le réseau est en « Public » : les autres postes seront bloqués. Passez-le en « Privé » (Paramètres > Réseau).' }
} else {
    Warn 'Adresse réseau introuvable : vérifiez que le PC est connecté au réseau de la clinique.'
}
foreach ($port in 80, 443) {
    $busy = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName -notmatch 'docker|wslrelay|vpnkit|com.docker' }
    if ($busy) { Fail "Le port $port est déjà utilisé par $((Get-Process -Id @($busy)[0].OwningProcess).ProcessName). Arrêtez ce programme (IIS, Skype, XAMPP...) puis relancez." }
}

# ---------------------------------------------------------------- 5. Démarrage
Step 'Construction et démarrage (10 à 30 minutes la première fois, connexion Internet nécessaire)'
Set-Location $root
if (docker ps -aq --filter 'name=^aulia-care-backend$') {
    Warn 'Arrêt des conteneurs du mode développement (leurs données restent sur le disque).'
    docker compose down 2>&1 | Out-Null
}
docker @compose up -d --build --remove-orphans
if ($LASTEXITCODE -ne 0) { Fail 'docker compose a échoué : lisez les messages ci-dessus.' }
$backend = "$(docker @compose ps -q backend)".Trim()
$state = ''
for ($i = 0; $i -lt 90; $i++) {
    $state = docker inspect -f '{{.State.Health.Status}}' $backend 2>$null
    if ($state -eq 'healthy') { break }
    Start-Sleep -Seconds 5
}
if ($state -ne 'healthy') { Fail "Le serveur ne répond pas (état : $state). Journal : docker $($compose -join ' ') logs backend" }
Ok 'Aulia Care fonctionne.'

# ---------------------------------------------------------------- 6. Premier compte plateforme
Step 'Premier compte plateforme (DEV)'
$answer = Read-Host '    Créer maintenant le premier compte plateforme ? (O/N)'
if ($answer -match '^[oOyY]') {
    $email = Read-Host '    E-mail du compte'
    $username = (Read-Host '    Identifiant (minuscules, ex. aulia-admin)').Trim().ToLower()
    do {
        $p1 = Read-Host '    Mot de passe (16 caractères au moins)' -AsSecureString
        $p2 = Read-Host '    Confirmez le mot de passe' -AsSecureString
        $plain1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1))
        $plain2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2))
        $same = $plain1 -ceq $plain2 -and $plain1.Length -ge 16
        if (-not $same) { Warn 'Mots de passe différents ou trop courts : recommencez.' }
    } until ($same)
    $tokenOutput = docker exec $backend npm run --silent generate:initial-dev-bootstrap-token 2>&1
    $token = ($tokenOutput | Where-Object { $_ -match '^AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN=' }) -replace '^AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN=', ''
    $hash = ($tokenOutput | Where-Object { $_ -match '^AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN_HASH=' }) -replace '^AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN_HASH=', ''
    if (-not $token -or -not $hash) { Fail 'Impossible de générer le jeton d''approbation du compte initial.' }
    $vars = @{
        AULIA_INITIAL_DEV_BOOTSTRAP_ENABLED = 'true'; AULIA_INITIAL_DEV_BOOTSTRAP_CONFIRM = 'CREATE_INITIAL_PLATFORM_DEV'
        AULIA_INITIAL_DEV_BOOTSTRAP_EMAIL = $email; AULIA_INITIAL_DEV_BOOTSTRAP_USERNAME = $username
        AULIA_INITIAL_DEV_BOOTSTRAP_PASSWORD = $plain1; AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN = $token; AULIA_INITIAL_DEV_BOOTSTRAP_TOKEN_HASH = $hash
    }
    # Les valeurs passent par l'environnement de ce processus, jamais par la ligne de commande ni par un fichier.
    foreach ($entry in $vars.GetEnumerator()) { Set-Item -Path "Env:$($entry.Key)" -Value $entry.Value }
    $envArgs = @(); foreach ($name in $vars.Keys) { $envArgs += @('-e', $name) }
    docker exec @envArgs $backend npm run --silent bootstrap:initial-dev:production
    $created = ($LASTEXITCODE -eq 0)
    foreach ($name in $vars.Keys) { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
    $plain1 = $null; $plain2 = $null
    if ($created) { Ok "Compte plateforme « $username » créé." } else { Warn 'Compte non créé (un compte plateforme existe peut-être déjà) : voir le message ci-dessus.' }
} else {
    Warn 'Compte non créé : relancez l''installateur quand vous voudrez le créer.'
}

# ---------------------------------------------------------------- 7. Démarrage automatique et postes
Step 'Démarrage automatique et dossier des postes'
Set-Content -Encoding utf8 -Path (Join-Path $auliaHome 'mode-production.txt') -Value $HostName
$startup = [Environment]::GetFolderPath('Startup')
$vbs = Join-Path $root 'scripts\windows\AuliaCare-Demarrage.vbs'
@('Set shell = CreateObject("WScript.Shell")', "shell.Run ""wscript.exe """"$vbs"""""", 0, False") | Set-Content -Encoding ascii (Join-Path $startup 'Aulia Care.vbs')
Ok 'Aulia Care redémarrera à chaque ouverture de session de ce PC.'

New-Item -ItemType Directory -Force -Path $postesDir | Out-Null
Copy-Item -Force $caCrt (Join-Path $postesDir 'aulia-care-autorite.crt')
Copy-Item -Force (Join-Path $PSScriptRoot 'poste\Configurer ce poste.cmd') $postesDir
Copy-Item -Force (Join-Path $PSScriptRoot 'poste\Configurer-poste.ps1') $postesDir
if ($serverIp) { Set-Content -Encoding ascii -Path (Join-Path $postesDir 'serveur.txt') -Value "$serverIp $HostName" }
Ok "Dossier prêt : $postesDir (à copier sur clé USB pour les autres postes)."

Write-Host ''
Write-Host '  ============================================================' -ForegroundColor Green
Write-Host "  Aulia Care est installé : https://$HostName" -ForegroundColor Green
Write-Host '  ============================================================' -ForegroundColor Green
Write-Host ''
Write-Host "  Sur chaque autre poste : copiez $postesDir puis double-cliquez « Configurer ce poste.cmd »."
if ($serverIp) { Write-Host "  Important : réservez l'adresse $serverIp à ce PC dans le routeur (adresse fixe)." }
Write-Host "  Gardez une copie de $caDir hors de ce PC (clé USB rangée) : elle sert à renouveler le certificat."
Write-Host ''
Start-Process "https://$HostName"
Read-Host 'Appuyez sur Entrée pour fermer'

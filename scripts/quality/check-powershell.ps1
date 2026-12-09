# Vérifie la syntaxe de tous les scripts PowerShell du dépôt (sans les exécuter).
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$failed = 0
Get-ChildItem -Path (Join-Path $root 'scripts') -Recurse -Filter '*.ps1' | ForEach-Object {
  $tokens = $null; $errors = $null
  [System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$errors) | Out-Null
  foreach ($e in $errors) { Write-Host "$($_.FullName):$($e.Extent.StartLineNumber) $($e.Message)"; $failed++ }
}
if ($failed) { Write-Host "$failed erreur(s) de syntaxe PowerShell."; exit 1 }
Write-Host 'Scripts PowerShell : syntaxe correcte.'

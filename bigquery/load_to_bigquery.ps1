<#
.SYNOPSIS
  Charge toutes les tables CSV du projet Joko (dossier data\) dans un dataset BigQuery,
  en utilisant les schémas explicites de bigquery\schemas\.

.PREREQUIS
  - Google Cloud SDK installé (commande « bq ») : https://cloud.google.com/sdk/docs/install
  - Être connecté : gcloud auth login
  - Un projet Google Cloud (le « bac à sable » BigQuery gratuit suffit)

.EXEMPLE
  powershell -ExecutionPolicy Bypass -File .\bigquery\load_to_bigquery.ps1 -ProjectId mon-projet-gcp
  powershell -ExecutionPolicy Bypass -File .\bigquery\load_to_bigquery.ps1 -ProjectId mon-projet-gcp -Dataset joko -Location EU
#>
param(
    [Parameter(Mandatory = $true)][string]$ProjectId,
    [string]$Dataset = "joko",
    [string]$Location = "EU"
)

$ErrorActionPreference = "Continue"
$root      = Split-Path -Parent $PSScriptRoot
$dataDir   = Join-Path $root "data"
$schemaDir = Join-Path $PSScriptRoot "schemas"

if (-not (Get-Command bq -ErrorAction SilentlyContinue)) {
    Write-Host "La commande « bq » est introuvable. Installez le Google Cloud SDK puis relancez." -ForegroundColor Red
    exit 1
}

# 1. Créer le dataset s'il n'existe pas
bq --project_id=$ProjectId show --format=none "$($ProjectId):$Dataset" *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Création du dataset $($ProjectId):$Dataset ($Location)..." -ForegroundColor Yellow
    bq --project_id=$ProjectId --location=$Location mk --dataset `
        --description "Joko - dataset simule (projet portfolio)" "$($ProjectId):$Dataset"
    if ($LASTEXITCODE -ne 0) { Write-Host "Impossible de créer le dataset." -ForegroundColor Red; exit 1 }
}

# 2. Charger chaque CSV (la table est remplacée si elle existe déjà)
$ok = 0; $failed = @()
$files = Get-ChildItem $dataDir -Filter *.csv | Sort-Object Name
foreach ($f in $files) {
    $table  = $f.BaseName
    $schema = Join-Path $schemaDir "$table.json"
    if (-not (Test-Path $schema)) { Write-Host "Schéma manquant pour $table, ignorée." -ForegroundColor Red; $failed += $table; continue }

    Write-Host "-> $table ($([math]::Round($f.Length / 1MB, 1)) Mo)" -ForegroundColor Cyan
    bq --project_id=$ProjectId --location=$Location load `
        --replace --source_format=CSV --skip_leading_rows=1 --allow_quoted_newlines `
        "$($ProjectId):$Dataset.$table" "$($f.FullName)" "$schema"
    if ($LASTEXITCODE -eq 0) { $ok++ } else { $failed += $table }
}

Write-Host ""
Write-Host "$ok / $($files.Count) tables chargées dans $($ProjectId):$Dataset" -ForegroundColor Green
if ($failed.Count -gt 0) { Write-Host "En échec : $($failed -join ', ')" -ForegroundColor Red; exit 1 }

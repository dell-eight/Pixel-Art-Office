# Runs one social slot (Facebook + Instagram) and appends a timestamped block to the log.
# Called by the "PocketEngineer Social Poster (FB + IG)" scheduled task (see register-social-task.ps1).
$ErrorActionPreference = "Continue"
$Repo = Split-Path -Parent $PSScriptRoot
$LogDir = "C:\PocketEngineer_Outputs\social-runs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$Log = Join-Path $LogDir "runs.log"
Set-Location $Repo

("=== " + (Get-Date -Format s)) | Out-File -FilePath $Log -Append -Encoding utf8
& node (Join-Path $Repo "scripts\social-cron.mjs") --platforms ig,fb 2>&1 |
  ForEach-Object { "$_" } |
  Out-File -FilePath $Log -Append -Encoding utf8
$code = $LASTEXITCODE
("exit=" + $code) | Out-File -FilePath $Log -Append -Encoding utf8
exit $code

# Point the studio at the new Apps Script deployment (the one with the `rows` action).
# It asks for the project's SECRET (Apps Script > Project Settings > Script Properties > SECRET > copy the value),
# backs up .env to .env.bak-webhook, and rewrites PE_SHEET_WEBHOOK_URL and PE_SHEET_SECRET.
# Then it tests the new webhook with the `rows` action. Nothing is printed except the row count.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$newUrl = "https://script.google.com/macros/s/AKfycbx-decveOwd6XzSDFDD2p5hkP21JVJTB0ReXJc1-iAH32_MrfW-PU0q0f1O4OD7Zfkjfg/exec"

$secure = Read-Host "Paste the SECRET from the Apps Script Script Properties" -AsSecureString
$secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()
if ($secret.Length -lt 20) { throw "That does not look like the secret (too short)." }

# test first, so a wrong secret never replaces a working one
$body = @{ secret = $secret; action = "rows" } | ConvertTo-Json -Compress
$res = Invoke-RestMethod -Uri $newUrl -Method Post -ContentType "text/plain;charset=utf-8" -Body $body
if (-not $res.ok) { throw "The new webhook answered: $($res.error). Nothing was changed." }
Write-Host "New webhook works: $($res.rows.Count) rows."

Copy-Item $envFile "$envFile.bak-webhook" -Force
$lines = Get-Content $envFile
$lines = $lines | ForEach-Object {
  if ($_ -match '^PE_SHEET_WEBHOOK_URL=') { "PE_SHEET_WEBHOOK_URL=$newUrl" }
  elseif ($_ -match '^PE_SHEET_SECRET=') { "PE_SHEET_SECRET=$secret" }
  else { $_ }
}
Set-Content -Path $envFile -Value $lines -Encoding utf8
Write-Host "Updated .env (backup: .env.bak-webhook). Restart the dev server, then click Sync everything."

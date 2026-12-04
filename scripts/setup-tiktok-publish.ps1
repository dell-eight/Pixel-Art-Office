# Upgrade the TikTok OAuth refresh token in .env to include Official Content Posting API scopes
# (video.upload, video.publish) while keeping user.info.basic, user.info.stats, video.list.
# Reuses PE_TIKTOK_CLIENT_KEY and PE_TIKTOK_CLIENT_SECRET from .env.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"

if (-not (Test-Path $envFile)) { throw ".env not found at $envFile" }

$envMap = @{}
Get-Content $envFile | ForEach-Object {
  if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)\s*$') {
    $envMap[$matches[1]] = $matches[2].Trim('"').Trim("'")
  }
}

$key = $envMap["PE_TIKTOK_CLIENT_KEY"]
$secret = $envMap["PE_TIKTOK_CLIENT_SECRET"]
if (-not $key -or -not $secret) {
  throw "PE_TIKTOK_CLIENT_KEY or PE_TIKTOK_CLIENT_SECRET missing in .env. Run setup-tiktok-analytics.ps1 first."
}

$redirect = "https://dell-eight.github.io/pocket-engineer-callback/"
$scope = "user.info.basic,user.info.stats,video.list,video.upload,video.publish"
$state = [guid]::NewGuid().ToString("N")

$verifier = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 64 | ForEach-Object { [char]$_ })
$sha = [System.Security.Cryptography.SHA256]::Create()
$challenge = -join ($sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($verifier)) | ForEach-Object { $_.ToString("x2") })
$auth = "https://www.tiktok.com/v2/auth/authorize/?client_key=$([uri]::EscapeDataString($key))&scope=$([uri]::EscapeDataString($scope))&response_type=code&redirect_uri=$([uri]::EscapeDataString($redirect))&state=$state&code_challenge=$challenge&code_challenge_method=S256"

Write-Host "Opening TikTok in your browser. Log in as @pocketengineerstudio and press Authorize."
Write-Host "Copy the authorization code shown on the callback page and paste it below."
Start-Process $auth
$code = (Read-Host "Paste the code").Trim()
if (-not $code) { throw "No code pasted." }
$code = [uri]::UnescapeDataString($code)

$tok = Invoke-RestMethod -Uri "https://open.tiktokapis.com/v2/oauth/token/" -Method Post -ContentType "application/x-www-form-urlencoded" -Body @{
  client_key = $key
  client_secret = $secret
  code = $code
  grant_type = "authorization_code"
  redirect_uri = $redirect
  code_verifier = $verifier
}
if (-not $tok.refresh_token) {
  throw "TikTok did not return a refresh_token: $($tok.error) $($tok.error_description)"
}

$me = Invoke-RestMethod -Uri "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count" -Headers @{ Authorization = "Bearer $($tok.access_token)" }
Write-Host "Connected TikTok account: $($me.data.user.display_name) ($($me.data.user.follower_count) followers)"
Write-Host "Granted scopes: $($tok.scope)"

Copy-Item $envFile "$envFile.bak-tiktok-publish" -Force
$keep = Get-Content $envFile | Where-Object { $_ -notmatch '^PE_TIKTOK_REFRESH_TOKEN=' }
$keep += "PE_TIKTOK_REFRESH_TOKEN=$($tok.refresh_token)"
Set-Content -Path $envFile -Value $keep -Encoding utf8
Write-Host "Updated PE_TIKTOK_REFRESH_TOKEN in .env (backup: .env.bak-tiktok-publish)."

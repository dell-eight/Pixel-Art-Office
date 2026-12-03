# Connect the studio's analytics sync to TikTok (Display API). Run once; see docs/tiktok-analytics-setup.md first.
#   1. paste the Client key and Client secret of your TikTok developer app (the secret is not echoed or printed)
#   2. a browser opens on TikTok: log in with the TikTok account that posts the reels and press Authorize
#   3. the page it lands on shows a code; paste it here and the script trades it for a refresh token, tests it,
#      backs up .env to .env.bak-tiktok and writes PE_TIKTOK_CLIENT_KEY, PE_TIKTOK_CLIENT_SECRET, PE_TIKTOK_REFRESH_TOKEN
# The TikTok app must have the WEB platform on with the redirect URI exactly:
#   https://dell-eight.github.io/pocket-engineer-callback/   (a static page that only shows the code)
# Use the SANDBOX client key and secret while the app is in the sandbox (they differ from the production pair).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$redirect = "https://dell-eight.github.io/pocket-engineer-callback/"
$scope = "user.info.basic,user.info.stats,video.list"

$key = (Read-Host "Paste the Client key").Trim()
if ($key.Length -lt 8) { throw "That does not look like a client key." }
$s = Read-Host "Paste the Client secret" -AsSecureString
$secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)).Trim()
if ($secret.Length -lt 16) { throw "That does not look like a client secret (too short)." }

$state = [guid]::NewGuid().ToString("N")
# TikTok's Desktop login (the only one that accepts a localhost redirect) needs PKCE: a random verifier, and its SHA-256 as HEX (not base64) as the challenge
$verifier = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 64 | ForEach-Object { [char]$_ })
$sha = [System.Security.Cryptography.SHA256]::Create()
$challenge = -join ($sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($verifier)) | ForEach-Object { $_.ToString("x2") })
$auth = "https://www.tiktok.com/v2/auth/authorize/?client_key=$([uri]::EscapeDataString($key))&scope=$([uri]::EscapeDataString($scope))&response_type=code&redirect_uri=$([uri]::EscapeDataString($redirect))&state=$state&code_challenge=$challenge&code_challenge_method=S256"

Write-Host "Opening TikTok in your browser. Log in and press Authorize."
Write-Host "TikTok then lands on a page that shows a code. Copy it and paste it here."
Start-Process $auth
$code = (Read-Host "Paste the code").Trim()
if (-not $code) { throw "No code pasted." }
$code = [uri]::UnescapeDataString($code)

$tok = Invoke-RestMethod -Uri "https://open.tiktokapis.com/v2/oauth/token/" -Method Post -ContentType "application/x-www-form-urlencoded" -Body @{
  client_key = $key; client_secret = $secret; code = $code; grant_type = "authorization_code"; redirect_uri = $redirect; code_verifier = $verifier
}
if (-not $tok.refresh_token) { throw "TikTok did not return a refresh token: $($tok.error) $($tok.error_description)" }

# test: the account must answer
$me = Invoke-RestMethod -Uri "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count" -Headers @{ Authorization = "Bearer $($tok.access_token)" }
Write-Host "Connected TikTok account: $($me.data.user.display_name) ($($me.data.user.follower_count) followers). Granted scopes: $($tok.scope)"

Copy-Item $envFile "$envFile.bak-tiktok" -Force
$keep = Get-Content $envFile | Where-Object { $_ -notmatch '^PE_TIKTOK_(CLIENT_KEY|CLIENT_SECRET|REFRESH_TOKEN)=' }
$keep += "PE_TIKTOK_CLIENT_KEY=$key"
$keep += "PE_TIKTOK_CLIENT_SECRET=$secret"
$keep += "PE_TIKTOK_REFRESH_TOKEN=$($tok.refresh_token)"
Set-Content -Path $envFile -Value $keep -Encoding utf8
Write-Host "Updated .env (backup: .env.bak-tiktok). Restart the dev server, then press Sync platforms."

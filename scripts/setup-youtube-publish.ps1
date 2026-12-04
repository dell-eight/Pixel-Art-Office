# Upgrade the YouTube OAuth refresh token in .env to include YouTube Data API upload + thumbnail permissions
# while keeping yt-analytics.readonly intact. Reuses PE_YOUTUBE_CLIENT_ID and PE_YOUTUBE_CLIENT_SECRET from .env.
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

$clientId = $envMap["PE_YOUTUBE_CLIENT_ID"]
$secret = $envMap["PE_YOUTUBE_CLIENT_SECRET"]
if (-not $clientId -or -not $secret) {
  throw "PE_YOUTUBE_CLIENT_ID or PE_YOUTUBE_CLIENT_SECRET missing in .env. Run setup-youtube-analytics.ps1 first."
}

$scope = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/yt-analytics.readonly"
$port = 8765
$redirect = "http://127.0.0.1:$port/"

function ConvertTo-Base64Url([byte[]]$bytes) {
  [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}

$state = [guid]::NewGuid().ToString("N")
$verifier = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 64 | ForEach-Object { [char]$_ })
$challenge = ConvertTo-Base64Url ([System.Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::ASCII.GetBytes($verifier)))
$auth = "https://accounts.google.com/o/oauth2/v2/auth?client_id=$([uri]::EscapeDataString($clientId))&redirect_uri=$([uri]::EscapeDataString($redirect))&response_type=code&scope=$([uri]::EscapeDataString($scope))&access_type=offline&prompt=consent&state=$state&code_challenge=$challenge&code_challenge_method=S256"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($redirect)
$listener.Start()
try {
  Write-Host "Opening Google in your browser. Sign in with the Pocket Engineer channel account and press Allow."
  Start-Process $auth
  $pending = $listener.BeginGetContext($null, $null)
  if (-not $pending.AsyncWaitHandle.WaitOne(300000)) { throw "Timed out after 5 minutes waiting for Google." }
  $ctx = $listener.EndGetContext($pending)
  $query = $ctx.Request.QueryString
  $body = [Text.Encoding]::UTF8.GetBytes("<html><body style='font-family:sans-serif'><h3>YouTube Data API connected! You can close this tab and return to the terminal.</h3></body></html>")
  $ctx.Response.ContentType = "text/html"
  $ctx.Response.OutputStream.Write($body, 0, $body.Length)
  $ctx.Response.Close()
} finally {
  $listener.Stop()
}

if ($query["error"]) { throw "Google said: $($query['error'])" }
if ($query["state"] -ne $state) { throw "State mismatch; run the script again." }
$code = $query["code"]
if (-not $code) { throw "Google sent no authorization code." }

$tok = Invoke-RestMethod -Uri "https://oauth2.googleapis.com/token" -Method Post -ContentType "application/x-www-form-urlencoded" -Body @{
  client_id = $clientId
  client_secret = $secret
  code = $code
  grant_type = "authorization_code"
  redirect_uri = $redirect
  code_verifier = $verifier
}
if (-not $tok.refresh_token) {
  throw "Google did not return a refresh_token. Revoke access at https://myaccount.google.com/permissions and re-run."
}

$ch = Invoke-RestMethod -Uri "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true" -Headers @{ Authorization = "Bearer $($tok.access_token)" }
$title = $ch.items[0].snippet.title
$chId = $ch.items[0].id
Write-Host "Connected YouTube channel: $title ($chId)"
Write-Host "Granted scopes: $($tok.scope)"

Copy-Item $envFile "$envFile.bak-youtube-publish" -Force
$keep = Get-Content $envFile | Where-Object { $_ -notmatch '^PE_YOUTUBE_REFRESH_TOKEN=' }
$keep += "PE_YOUTUBE_REFRESH_TOKEN=$($tok.refresh_token)"
Set-Content -Path $envFile -Value $keep -Encoding utf8
Write-Host "Updated PE_YOUTUBE_REFRESH_TOKEN in .env (backup: .env.bak-youtube-publish)."

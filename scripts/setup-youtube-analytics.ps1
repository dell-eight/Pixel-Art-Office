# Connect the studio's analytics sync to the YouTube Analytics API (shares, average watch time, retention). Run once;
# see docs/youtube-analytics-setup.md first.
#   1. paste the Client ID and Client secret of your Google Cloud "Desktop app" OAuth client (the secret is not echoed or printed)
#   2. a browser opens on Google: sign in with the account that owns the Pocket Engineer channel (pick the Pocket Engineer
#      channel if Google asks which one) and press Allow
#   3. Google sends the browser back to this script on 127.0.0.1; the script trades the code for a refresh token, tests it on the
#      channel's last 28 days, backs up .env to .env.bak-youtube and writes
#      PE_YOUTUBE_CLIENT_ID, PE_YOUTUBE_CLIENT_SECRET, PE_YOUTUBE_REFRESH_TOKEN
# The OAuth consent screen must be "In production" (not "Testing"), or Google ends the refresh token after 7 days.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$scope = "https://www.googleapis.com/auth/yt-analytics.readonly"
$port = 8765
$redirect = "http://127.0.0.1:$port/"

$clientId = (Read-Host "Paste the Client ID").Trim()
if ($clientId.Length -lt 20) { throw "That does not look like a Google client ID." }
$s = Read-Host "Paste the Client secret" -AsSecureString
$secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)).Trim()
if ($secret.Length -lt 10) { throw "That does not look like a client secret (too short)." }

function ConvertTo-Base64Url([byte[]]$bytes) { [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_") }
$state = [guid]::NewGuid().ToString("N")
$verifier = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 64 | ForEach-Object { [char]$_ })
$challenge = ConvertTo-Base64Url ([System.Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::ASCII.GetBytes($verifier)))
$auth = "https://accounts.google.com/o/oauth2/v2/auth?client_id=$([uri]::EscapeDataString($clientId))&redirect_uri=$([uri]::EscapeDataString($redirect))&response_type=code&scope=$([uri]::EscapeDataString($scope))&access_type=offline&prompt=consent&state=$state&code_challenge=$challenge&code_challenge_method=S256"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($redirect)
$listener.Start()
try {
  Write-Host "Opening Google in your browser. Sign in with the account that owns the Pocket Engineer channel and press Allow."
  Start-Process $auth
  $pending = $listener.BeginGetContext($null, $null)
  if (-not $pending.AsyncWaitHandle.WaitOne(300000)) { throw "Timed out after 5 minutes waiting for Google to answer." }
  $ctx = $listener.EndGetContext($pending)
  $query = $ctx.Request.QueryString
  $body = [Text.Encoding]::UTF8.GetBytes("<html><body style='font-family:sans-serif'><h3>Connected. You can close this tab and go back to the terminal.</h3></body></html>")
  $ctx.Response.ContentType = "text/html"
  $ctx.Response.OutputStream.Write($body, 0, $body.Length)
  $ctx.Response.Close()
} finally {
  $listener.Stop()
}
if ($query["error"]) { throw "Google said: $($query['error'])" }
if ($query["state"] -ne $state) { throw "The answer did not match this request (state differs). Run the script again." }
$code = $query["code"]
if (-not $code) { throw "Google sent no code." }

$tok = Invoke-RestMethod -Uri "https://oauth2.googleapis.com/token" -Method Post -ContentType "application/x-www-form-urlencoded" -Body @{
  client_id = $clientId; client_secret = $secret; code = $code; grant_type = "authorization_code"; redirect_uri = $redirect; code_verifier = $verifier
}
if (-not $tok.refresh_token) { throw "Google did not return a refresh token. Remove the app at https://myaccount.google.com/permissions and run the script again." }

# test: the channel's last 28 days must answer
$end = (Get-Date).ToString("yyyy-MM-dd"); $start = (Get-Date).AddDays(-28).ToString("yyyy-MM-dd")
$test = Invoke-RestMethod -Uri "https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=$start&endDate=$end&metrics=views,shares" -Headers @{ Authorization = "Bearer $($tok.access_token)" }
Write-Host "Connected. Last 28 days on this channel: $($test.rows[0][0]) views, $($test.rows[0][1]) shares. Granted scope: $($tok.scope)"

Copy-Item $envFile "$envFile.bak-youtube" -Force
$keep = Get-Content $envFile | Where-Object { $_ -notmatch '^PE_YOUTUBE_(CLIENT_ID|CLIENT_SECRET|REFRESH_TOKEN)=' }
$keep += "PE_YOUTUBE_CLIENT_ID=$clientId"
$keep += "PE_YOUTUBE_CLIENT_SECRET=$secret"
$keep += "PE_YOUTUBE_REFRESH_TOKEN=$($tok.refresh_token)"
Set-Content -Path $envFile -Value $keep -Encoding utf8
Write-Host "Updated .env (backup: .env.bak-youtube). Restart the dev server, then press Sync platforms."

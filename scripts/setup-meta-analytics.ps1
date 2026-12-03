# Connect the studio's analytics sync to Facebook and Instagram.
# You paste two secrets (they are not echoed and not printed):
#   1. the Access Token from the Graph API Explorer (click "Copy Token" next to the token box)
#   2. the App Secret (developers.facebook.com > your app > App settings > Basic > App secret > Show)
# The script turns the short-lived token into a Page token that does not expire, tests it, backs up .env
# to .env.bak-meta, and writes PE_META_PAGE_ID, PE_META_PAGE_TOKEN and PE_META_IG_USER_ID.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$appId = "2547719615635507"
$pageId = "1421239844413926"
$igId = "17841454261472178"
$g = "https://graph.facebook.com/v23.0"

function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  $v = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)).Trim()
  if ($v.Length -lt 20) { throw "That does not look right (too short)." }
  return $v
}

$short = Read-Secret "Paste the Access Token from the Graph API Explorer"
$appSecret = Read-Secret "Paste the App Secret"

# short-lived user token -> long-lived user token
$u = "$g/oauth/access_token?grant_type=fb_exchange_token&client_id=$appId&client_secret=$([uri]::EscapeDataString($appSecret))&fb_exchange_token=$([uri]::EscapeDataString($short))"
$long = (Invoke-RestMethod -Uri $u -Method Get).access_token
if (-not $long) { throw "Meta did not return a long-lived token." }

# long-lived user token -> Page token (does not expire)
$page = Invoke-RestMethod -Uri "$g/${pageId}?fields=access_token&access_token=$([uri]::EscapeDataString($long))" -Method Get
$pageToken = $page.access_token
if (-not $pageToken) { throw "Meta did not return a Page token. Is this account an admin of the Page?" }

# test: the Page and the linked Instagram account must both answer
$p = Invoke-RestMethod -Uri "$g/${pageId}?fields=name,instagram_business_account&access_token=$([uri]::EscapeDataString($pageToken))" -Method Get
if ($p.instagram_business_account.id -ne $igId) { Write-Warning "The Page's Instagram id is $($p.instagram_business_account.id), not $igId. Check before continuing." }
Write-Host "Connected: $($p.name) (Instagram $($p.instagram_business_account.id))."

Copy-Item $envFile "$envFile.bak-meta" -Force
$keep = Get-Content $envFile | Where-Object { $_ -notmatch '^PE_META_(PAGE_ID|PAGE_TOKEN|IG_USER_ID)=' }
$keep += "PE_META_PAGE_ID=$pageId"
$keep += "PE_META_PAGE_TOKEN=$pageToken"
$keep += "PE_META_IG_USER_ID=$igId"
Set-Content -Path $envFile -Value $keep -Encoding utf8
Write-Host "Updated .env (backup: .env.bak-meta). Restart the dev server, then click Sync everything."

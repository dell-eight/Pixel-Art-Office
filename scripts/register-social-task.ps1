# Registers the Windows scheduled task "PocketEngineer Social Poster (FB + IG)".
# Runs scripts/run-social-slot.ps1 (which runs social-cron.mjs --platforms ig,fb) at 9:00 AM, 2:00 PM and 7:00 PM
# (this PC's local time, which must be Asia/Manila / UTC+8) as the current user. It posts the row for that slot to
# Facebook and Instagram through the official Graph API and flips the sheet cells to "Posted".
#
# Only works while this PC is on. If the PC was off or asleep at a slot, Windows runs the task as soon as it is
# available (StartWhenAvailable) and social-cron.mjs still accepts a slot up to 90 minutes late.
# It runs once per slot on purpose (no repeat): if Facebook is rate-limiting the Page (error 368), retrying would
# only extend the block. Rows already marked Scheduled / Posted / Skip are never touched.
#
# Output: C:\PocketEngineer_Outputs\social-runs\runs.log
#
#   powershell -ExecutionPolicy Bypass -File scripts\register-social-task.ps1            register or update
#   powershell -ExecutionPolicy Bypass -File scripts\register-social-task.ps1 -Remove    remove it

param([switch]$Remove)

$TaskName = "PocketEngineer Social Poster (FB + IG)"
$Repo = Split-Path -Parent $PSScriptRoot

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed '$TaskName'."
  return
}

$null = Get-Command node -ErrorAction Stop
$Runner = Join-Path $Repo "scripts\run-social-slot.ps1"
$Log = "C:\PocketEngineer_Outputs\social-runs\runs.log"

$Action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Runner`"" -WorkingDirectory $Repo
$Triggers = @("09:00", "14:00", "19:00") | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Triggers -Settings $Settings -Principal $Principal `
  -Description "Posts the Ready row for each 9 AM / 2 PM / 7 PM slot to Facebook and Instagram and updates the sheet." -Force | Out-Null

Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
Write-Host "Next run:" (Get-ScheduledTaskInfo -TaskName $TaskName).NextRunTime
Write-Host "Log: $Log"

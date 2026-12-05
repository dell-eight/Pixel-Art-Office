# Registers the Windows scheduled task "PocketEngineer Analytics Snapshot".
# Runs scripts/snapshot-analytics.mjs every 6 hours (00:30, 06:30, 12:30, 18:30 local time) as the current user.
# If the PC was off or asleep at a run time, Windows runs it as soon as it can (StartWhenAvailable).
# Output: C:\PocketEngineer_Outputs\analytics\snapshots\ (YYYY-MM.jsonl + runs.log). Read-only on every platform.
#
#   powershell -ExecutionPolicy Bypass -File scripts\register-analytics-task.ps1            register or update
#   powershell -ExecutionPolicy Bypass -File scripts\register-analytics-task.ps1 -Remove    remove it

param([switch]$Remove)

$TaskName = "PocketEngineer Analytics Snapshot"
$Repo = Split-Path -Parent $PSScriptRoot

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed '$TaskName'."
  return
}

$Node = (Get-Command node -ErrorAction Stop).Source
$Script = Join-Path $Repo "scripts\snapshot-analytics.mjs"

$Action = New-ScheduledTaskAction -Execute $Node -Argument "`"$Script`"" -WorkingDirectory $Repo
$Triggers = @("00:30", "06:30", "12:30", "18:30") | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Triggers -Settings $Settings -Principal $Principal `
  -Description "Read-only Pocket Engineer analytics snapshot (FB, IG, YouTube) for 48 h / 7 d comparisons." -Force | Out-Null

Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
Write-Host "Next run:" (Get-ScheduledTaskInfo -TaskName $TaskName).NextRunTime

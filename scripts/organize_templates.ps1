$base = "C:\Pixel-Art-Office-Data\models\templates"
$toiletDir = Join-Path $base "toilet_siphon"
$espressoDir = Join-Path $base "espresso_machine"

New-Item -ItemType Directory -Force -Path $toiletDir | Out-Null
New-Item -ItemType Directory -Force -Path $espressoDir | Out-Null

Get-ChildItem -Path $base -File -Filter "toilet_siphon*" | ForEach-Object {
    Move-Item $_.FullName -Destination $toiletDir -Force
    Write-Host "Moved $($_.Name) to toilet_siphon"
}

Get-ChildItem -Path $base -File -Filter "espresso_machine*" | ForEach-Object {
    Move-Item $_.FullName -Destination $espressoDir -Force
    Write-Host "Moved $($_.Name) to espresso_machine"
}

if (Test-Path (Join-Path $base "espresso_frames")) {
    Move-Item (Join-Path $base "espresso_frames") -Destination $espressoDir -Force
    Write-Host "Moved espresso_frames to espresso_machine"
}

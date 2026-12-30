# Run ONCE in an elevated (Administrator) PowerShell, from the app folder, on the always-on PC/VM.
#   powershell -ExecutionPolicy Bypass -File .\install-service.ps1
# Registers a startup task that keeps `node server.js` running (restarts on failure) and opens the firewall port.
param([int]$Port = 8080, [string]$TaskName = 'IDCUBE Signature Manager')
$ErrorActionPreference = 'Stop'
$dir  = $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path "$dir\.env"))        { throw ".env missing - copy .env.example to .env and fill it in first." }
if (-not (Select-String -Path "$dir\.env" -Pattern '^HOST=' -Quiet)) { Add-Content "$dir\.env" "`nHOST=0.0.0.0" }
$action    = New-ScheduledTaskAction -Execute $node -Argument 'server.js' -WorkingDirectory $dir
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if (-not (Get-NetFirewallRule -DisplayName $TaskName -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $TaskName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null }
Start-ScheduledTask -TaskName $TaskName
Start-Sleep 3
Write-Host "Installed. Open http://$($env:COMPUTERNAME):$Port from the network (log in with ADMIN_PASSWORD)."

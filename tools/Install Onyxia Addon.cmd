@echo off
setlocal
set "ONYXIA_ADDON_SOURCE=%~dp0addon\OnyxiaPvE"
echo Onyxia PvE - addon installer for the original WoW 3.3.5a client
echo Choose the folder containing WoW.exe. Your WTF settings are preserved.
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; try { Add-Type -AssemblyName System.Windows.Forms; $pick=New-Object System.Windows.Forms.FolderBrowserDialog; $pick.Description='Choose your original WoW 3.3.5a folder containing WoW.exe'; if($pick.ShowDialog() -ne 'OK'){exit 0}; $game=(Resolve-Path -LiteralPath $pick.SelectedPath).Path; if(-not (Test-Path -LiteralPath (Join-Path $game 'WoW.exe') -PathType Leaf)){throw 'Choose the WoW root folder, not Interface or AddOns.'}; if(-not (Test-Path -LiteralPath (Join-Path $env:ONYXIA_ADDON_SOURCE 'OnyxiaPvE.toc'))){throw 'Extract the entire simulator ZIP before running this installer.'}; $target=Join-Path $game 'Interface\AddOns\OnyxiaPvE'; if(Test-Path -LiteralPath $target){$backup=$target+'-backup-'+(Get-Date -Format 'yyyyMMdd-HHmmss'); Copy-Item -LiteralPath $target -Destination $backup -Recurse}; New-Item -ItemType Directory -Path $target -Force | Out-Null; Get-ChildItem -LiteralPath $env:ONYXIA_ADDON_SOURCE -File | Copy-Item -Destination $target -Force; [System.Windows.Forms.MessageBox]::Show('Installed. Restart WoW, enable Onyxia PvE in AddOns, then type /opve. Original simulator: Poli93 and WoWSims.','Onyxia PvE') | Out-Null } catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'Installation failed') | Out-Null; exit 1 }"
if errorlevel 1 pause
endlocal

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$release = Join-Path $repo 'release'
$stage = Join-Path $release 'OnyxiaPvE-Windows'
New-Item -ItemType Directory -Path $stage -Force | Out-Null
foreach ($file in @('OnyxiaSim.exe', 'Start Onyxia Sim.cmd', 'LICENSE', 'START_HERE.md')) {
    Copy-Item -LiteralPath (Join-Path $release $file) -Destination (Join-Path $stage $file) -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Install Onyxia Addon.cmd') -Destination $stage -Force
Copy-Item -LiteralPath (Join-Path $repo 'docs\ONYXIA_ADVISOR.md') -Destination (Join-Path $stage 'GEAR_ADVICE.md') -Force
New-Item -ItemType Directory -Path (Join-Path $stage 'docs') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $repo 'docs\ONYXIA_ADVISOR.md') -Destination (Join-Path $stage 'docs\ONYXIA_ADVISOR.md') -Force
$addonTarget = Join-Path $stage 'addon\OnyxiaPvE'
New-Item -ItemType Directory -Path $addonTarget -Force | Out-Null
Get-ChildItem -LiteralPath (Join-Path $repo 'addon\OnyxiaPvE') -File | Copy-Item -Destination $addonTarget -Force
@'
ONYXIA PVE - WARMANE WOW 3.3.5a

1. Extract this ENTIRE ZIP to a normal folder. Do not run inside the ZIP.
2. Double-click Start Onyxia Sim.cmd. Keep its window open.
3. Double-click Install Onyxia Addon.cmd and select your folder containing WoW.exe.
4. Restart WoW. Enable Onyxia PvE in the AddOns menu. In game type /opve.
5. In game choose Export Character (Ctrl+C). In the simulator choose your class,
   Import > Onyxia PvE Addon, then paste and import.
6. Review raid buffs, consumables, rotation and encounter, then Addon Gear Advice.
7. Choose gear upgrades, enchants or gems, pick a slot/phase, then Compare upgrades.
8. Copy Advice JSON, then in game /opve import. Read exact changes with /opve advice.
   For other gear combinations use Simulate > Export > Onyxia PvE Addon Result.

Healers: choose Holy Paladin, Restoration Druid/Shaman or Healing Priest. Review
Healing Encounter damage and co-healers before running. HPS reports include
overhealing, mana and raid-survival diagnostics. Healer modules remain alpha.

The addon tracks real PvE damage and checks your character. Full DPS/HPS simulations
run in the companion web app, not inside the WoW client.

Manual addon install if preferred: copy addon\OnyxiaPvE into
World of Warcraft\Interface\AddOns\ so OnyxiaPvE.toc is inside that folder.

Original simulator/backport: Poli93 - https://github.com/Poli93/wotlkpvpsim
Original simulation framework: WoWSims - https://github.com/wowsims/wotlk
Addon integration: https://github.com/SeifSkittles/wotlkpvpsim
MIT license included. See START_HERE.md for capabilities and limits.
'@ | Set-Content -LiteralPath (Join-Path $stage 'READ ME FIRST.txt') -Encoding UTF8
Compress-Archive -LiteralPath $stage -DestinationPath (Join-Path $release 'OnyxiaPvE-Windows.zip') -Force
Write-Output (Join-Path $release 'OnyxiaPvE-Windows.zip')

# Onyxia PvE 1.1.0

Targets the original **World of Warcraft 3.3.5a, build 12340, Interface 30300** used by Warmane. This is a native Lua addon, not a Retail/Classic addon renamed for Wrath.

## Install

Close WoW. Extract the ZIP so the manifest is at:

    World of Warcraft/Interface/AddOns/OnyxiaPvE/OnyxiaPvE.toc

Avoid a double folder such as `OnyxiaPvE/OnyxiaPvE/`. Enable **Onyxia PvE** in the character-selection AddOns menu. Log in and type **/opve**.

## Character to simulator

1. Open Skills and expand profession headers if they are collapsed. The addon reports a warning if it cannot see both professions.
2. Type `/opve export` or press **Export Character**. Copy the selected JSON with Ctrl+C.
3. Open the matching class/spec in the web simulator. Choose **Import > Onyxia PvE Addon**, paste, and import.
4. Review buffs, consumables, rotation and encounter settings. The explicit PvE preset is a fixed 300-second level 83 raid boss, with 10,643 armor before debuffs. Your active spec, gear, gems, enchants, glyphs and eligible profession bonuses come from the addon; the export does not infer a raid's actual buff composition.
5. Run **Simulate**. Change one choice at a time or compare complete sets.
6. Choose **Export > Onyxia PvE Addon Result** after a completed run. The web app refuses a stale result after settings change.
7. Type `/opve import` in game and paste the result. The **Sim Results** tab saves up to ten results per character and identifies equipment that differs from your current set.

The saved result describes the exported web setup. Matching equipment does not prove that talents, buffs, consumables, encounter or rotation match your current play. Actual character/class and realm are checked when importing.

## In-game features

- Character checks: current Expertise, Armor Penetration, rating-derived hit, missing recorded enchants, profession skill thresholds and incomplete profile warnings.
- **Combat**: effective personal and owned-pet PvE damage, elapsed-segment DPS, top damage sources and miss/dodge/parry counts. Player-controlled opponents are excluded. Combat time includes downtime, so it differs from full-uptime simulated DPS.
- Draggable panel, local SavedVariables, escape-to-close and copy/paste profile/result dialogs.
- `/opve`, `/opve export`, `/opve import`, `/opve reset`, `/opve help`.

## Engine boundary

The original simulator uses Go and browser WebAssembly. WoW 3.3.5a cannot execute that engine or make arbitrary HTTP requests. **Full predicted DPS/gem/gear simulations run in the web app.** The addon captures profiles, records observed damage, provides bounded stat checks and displays returned simulations. It does not invent simulated results, rank every item by a fixed stat weight, automate attacks, or run pasted code. No network connection is made by the addon. JSON is parsed as data with size and nesting limits.

Original simulator: **Poli93**. Simulation framework: **WoWSims team**. See CREDITS.md and LICENSE.

Compatibility checks use primary Blizzard 3.3.5 FrameXML and automated Lua 5.1 tests. A live Warmane client check remains necessary; automated tests do not establish server-mechanic accuracy.

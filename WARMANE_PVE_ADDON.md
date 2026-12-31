# Warmane Onyxia PvE addon edition — 1.4.0

Original simulator/backport: **[Poli93](https://github.com/Poli93/wotlkpvpsim)**. Original simulation framework: **[WoWSims team](https://github.com/wowsims/wotlk)**. The original MIT copyright/license is retained. The addon and web integration are maintained in the SeifSkittles fork; permission reported by the fork owner is not presented as an official endorsement.

## Install and use

1. Extract `OnyxiaPvE-1.4.0.zip` into the original 3.3.5a client's `Interface/AddOns/`. The resulting file must be `Interface/AddOns/OnyxiaPvE/OnyxiaPvE.toc`, without a duplicated enclosing folder.
2. Enable **Onyxia PvE** on the character selection screen. Log in and type `/opve`.
3. Use **Export Character**, copy with Ctrl+C, and open the correct class/spec in the web simulator. The Windows companion is started with `Start Onyxia Sim.cmd` from the extracted full Windows package.
4. Choose **Import > Onyxia PvE Addon**, paste and import. The active gear, talents, glyphs and eligible profession bonuses are imported. The explicit PvE encounter uses 300 seconds, a level 83 raid boss, 10,643 armor before debuffs, and no health-based early finish. Review raid buffs, consumables, rotation, and boss settings yourself; the addon does not discover your raid's buff composition.
5. Press **Addon Gear Advice**, select gear upgrades or enchants for a slot, or gem strategies. Choose a content phase and optional item-name/item-level filters, then **Compare upgrades**. Larger pools use 1,000-iteration screening followed by independent full reruns of the top eight. Every exported setup receives at least 10,000 actual simulation iterations. Review the differences and uncertainty, then press **Copy Advice JSON**.
6. Back in game, use **Import Result** or `/opve import`, then `/opve advice`. The **Advice / Sims** tab lists exact slot/socket changes and marks advice stale after a build change. Transfers use copy/paste. See the [complete advice guide](docs/ONYXIA_ADVISOR.md) for what is tested and its limits.

Gear candidates preserve compatible gems/enchants and leave new empty sockets unfilled; weapons retain the equipped type/hand category. Enchant candidates respect modeled item/class/profession restrictions. Source notes come from the database, and availability/recipe requirements need checking on Warmane. Each alternative is compared separately to equipped gear; gains are not additive. Use **Simulate** or batch tools for combined changes. Close results are inconclusive; rerun before spending gold.

If profession headers are collapsed in the Skills pane, expand them and export again. A visible warning explains incomplete profession data. The importer refuses missing/unknown talents, glyphs or equipment it cannot reproduce instead of silently substituting a different setup. Pick the right class/spec before importing; the addon exports the active talent group.

## Healing integration

Holy Paladin, Restoration Druid, Restoration Shaman and Healing Priest use the existing healing engines throughout the addon workflow. Choose the correct healer page, import `/opve export`, then review the **Healing Encounter** incoming damage, friendly targets and co-healers. Imports preserve a configured healing encounter and initialize a mixed model when one is absent. Run **Simulate** or **Addon Gear Advice** and copy the completed HPS result back through `/opve import`.

Healing comparisons use effective HPS, with overheal, mana and raid-survival diagnostics. Healer gem options include appropriate Intellect, Spirit and MP5 alternatives. Higher HPS alone does not establish an upgrade: incoming damage and co-healers cap demand, and survival matters. These healer modules remain alpha; live Warmane calibration is outstanding. See the [healing workflow and limits](docs/ONYXIA_ADVISOR.md#healing-simulations).

## What runs where

| In-game addon, original Lua 5.1 client | Web/native companion |
|---|---|
| Equipment, enchant, gem, active talent, glyph and profession capture | Existing Go/WebAssembly DPS and healing simulations |
| Current Expertise, ArP and rating-derived hit checks | Raid buffs/debuffs, consumables, rotation and encounter configuration |
| Recorded personal and owned-pet PvE damage with miss/dodge/parry counts | Gem and gear comparisons under the same assumptions |
| Local result history and equipment-change notices | Completed-result export; stale setup checks before export |

WoW 3.3.5a cannot execute the project's Go/WebAssembly engine or arbitrary HTTP requests. This release is a working native addon plus a simulator bridge, **not an in-game port of the entire simulation engine**. It does not fabricate predicted DPS, execute pasted Lua, automate attacks, or modify your character. Transfers are manual copy/paste. Simulated DPS and recorded damage use different conditions; neither a tooltip stat cap nor item level establishes the value of an upgrade.

## PvE orientation

The home page, class-page credit banner and instructions now lead with PvE and the addon workflow. The new **Warmane PvE · 3.3.5a** encounter preset is explicit; simply opening a saved setup does not overwrite its custom encounter. Importing an addon character deliberately switches to that raid-boss baseline and places the character behind the target. Previous PvP controls remain opt-in for existing users.

The addon uses original 3.3.5a event payloads, `Interface: 30300`, legacy frames/backdrops and old talent/glyph/skill APIs. It does not depend on Retail/Classic-only APIs such as `C_Timer`, `GetSpecialization`, `CombatLogGetCurrentEventInfo` or `BackdropTemplate`.

## Build and verification

Run with Node 20+ and Go 1.23.4+:

    npm ci
    npm run build

Outputs: the desktop companion in `release/`, a ready-to-install addon ZIP in `release/OnyxiaPvE-1.4.0.zip`, and the same ZIP served from the web app. `npm run build:addon` packages only the addon without Go or npm dependencies. Addon ZIPs contain one top-level `OnyxiaPvE` folder, the complete manifest/source, license, credits and installation guide.

    npm run test:addon
    npm run test:ui
    npm test

Addon tests execute the actual Lua through a pinned Lua 5.1-compatible Go runtime, with original-client APIs mocked. They check profile capture, JSON bounds, original glyph/combat event layouts, result validation, equipment mismatch detection and UI initialization. The web tests check parsing, native-slot/talent/glyph/profession mappings, result identity/staleness and the PvE encounter conversion. The full build checks TypeScript and creates the matching web/WASM/native assets.

These are automated compatibility and correctness checks. **A live Warmane client test has not been performed.** In-game UI behavior and server-specific combat accuracy still require testing with the real client and combat logs.

## Primary compatibility references

- [Original 3.3.5 FrameXML manifest](https://github.com/wowgaming/3.3.5-interface-files/blob/main/FrameXML.toc)
- [Legacy talent implementation](https://github.com/wowgaming/3.3.5-interface-files/blob/main/TalentFrameBase.lua)
- [Legacy glyph implementation](https://github.com/wowgaming/3.3.5-interface-files/blob/main/Blizzard_GlyphUI/Blizzard_GlyphUI.lua)
- [Legacy combat-log implementation](https://github.com/wowgaming/3.3.5-interface-files/blob/main/Blizzard_CombatLog/Blizzard_CombatLog.lua)
- [Legacy character statistics](https://github.com/wowgaming/3.3.5-interface-files/blob/main/PaperDollFrame.lua)

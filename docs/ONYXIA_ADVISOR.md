# Gear advice for your current character

Onyxia PvE connects the original 3.3.5a addon to the companion simulator through copy and paste. The addon captures your character and displays advice in game. The existing Go simulation engine runs in the companion app or browser.

## Get a comparison

1. Equip the gear you want to test, select your active talent group and glyphs, then type `/opve export` in game. Copy the complete character export. Expand profession headers in the Skills pane first if the export warns about missing profession information.
2. Open the matching class and specialization in the companion simulator. Choose **Import > Onyxia PvE Addon**, paste the export and import it.
3. Check your rotation, raid buffs, debuffs, consumables, professions and encounter. Importing uses the Warmane PvE baseline: a level 83 boss with 10,643 armor before debuffs, a fixed 300-second fight, and the player behind the target. Adjust these assumptions for the encounter you actually want to compare.
4. Choose **Addon Gear Advice**, then select **Gear upgrades**, **Enchants**, or **Gem strategies**. For gear/enchants choose an equipment slot. Set the maximum content phase and optionally filter by item/enchant name. The gear minimum item level defaults to 200; lower it to investigate older items with useful effects. Press **Compare upgrades**.
5. Up to 120 compatible alternatives can be compared. With more than eight matches, each is screened at 1,000 iterations; the eight highest screening means receive independent full reruns. The baseline and every exported alternative receive at least 10,000 iterations, up to 100,000 if selected in the simulator. Screening is noisy and can miss the best alternative. Narrow the name, phase or item-level filters if too many items match. **Stop** cancels the comparison.
6. Review the comparison, then choose **Copy Advice JSON**. In game, type `/opve import`, paste it and save the result. Type `/opve advice` to read the precise gear, enchant and socket changes, with database source notes where available.

Export your character again after changing gear, enchants, gems, talents, glyphs or professions. Advice records the exact exported build, including race. The addon marks advice stale when that build differs from your current character. Re-import the profile and run a fresh comparison to update it. Changing simulator settings after a run also requires a fresh comparison before exporting advice.

## What is compared

**Gear upgrades:** compatible database items for the selected slot, phase and faction. Current gems and enchants transfer where compatible; new empty sockets remain empty. Compare the exact returned setup before buying gems. Weapon comparisons keep the current weapon family and hand category to preserve the rotation and weapon partner. Items that change another slot or violate modeled profession, unique, socket or meta requirements are excluded.

**Enchants:** compatible database enchants for the selected equipped item, class, phase and eligible professions. Missing enchants can be compared too. The UI and addon identify the replacement enchant; recipe, reputation, detailed item requirements and Warmane availability should be checked in game.

**Gem strategies:** ordinary single-stat damage alternatives for DPS; healing specs also compare appropriate Intellect, Spirit and MP5 strategies. Special, unique, profession-only, hybrid, hit and expertise gems are preserved. Strategies leaving a meta inactive are excluded.

Each alternative is a separate change to the original equipped baseline. **DPS gains are not additive.** This does not search your bags, talent builds, every gear combination or every possible gem layout. Database source/phase information does not establish what is currently obtainable on Warmane. A result with no improvements does not establish that no upgrade exists. Use ordinary **Simulate** or the batch tools to test combined changes and different weapon configurations.

The simulator refuses an advisor baseline it cannot reproduce faithfully. Resolve missing database entries, invalid sockets or inactive meta gems, then export again rather than relying on a silently altered character.

## Read the numbers

Baseline and candidate DPS or effective HPS are actual completed simulation averages, not estimates obtained by adding stat weights. Different random seeds are used for each setup. The comparison shows the matching metric difference, percentage change and an approximate 95% margin calculated from the two runs' standard deviations and iteration counts. A difference within that margin is inconclusive.

## Healing simulations

Choose **Holy Paladin**, **Restoration Druid**, **Restoration Shaman**, or **Healing Priest** (Discipline/Holy talents) before importing. Healer imports retain the selected incoming-damage model and healing team. If none exists, the simulator initializes its phase-appropriate mixed healing encounter. Review **Healing Encounter**, the friendly roster, tank/raid damage, co-healers, rotation, buffs and fight duration before simulating. Disabled custom damage models require configuration before HPS results can be exported.

Run **Simulate** for a single setup, or **Addon Gear Advice** for gear, enchant or gem comparisons. Healers are scored by **effective HPS**, with raw healing/overheal where available, average modeled raid deaths, ending missing health per second, total raid time below 35% health, player time out of mana and player modeled deaths where available. Copy the completed result/advice into `/opve import`; `/opve advice` shows HPS and survival diagnostics in game. Existing DPS imports and saved results remain compatible.

Incoming damage and co-healers limit effective healing demand. Similar HPS can mean both setups already cover the damage. Higher HPS with more deaths or poor mana sustain is not automatically an upgrade. Survival counters are **would-die events**: the model counts lethal damage while keeping targets active, so repeated fatal events are possible. Compare different damage patterns and fight lengths; the adviser keeps the same model for every alternative and reports its assumptions. The healer modules remain alpha and have not been calibrated against live Warmane logs. These are modeled outcomes, not a guarantee of encounter performance. The addon's Combat tab continues to record observed PvE **damage**, separately from returned healing simulations.

The margin describes random sampling noise in the model. It does not cover server differences, an incorrect rotation, missing raid buffs or multiple-candidate selection. Treat close choices as tied, increase iterations and repeat before spending gold. The listed socket changes form one complete tested strategy; individual changes do not each carry the strategy's full DPS gain.

## In-game use and accuracy

The transfer is manual. There is no live network connection from the addon, and it cannot run this project's Go/WebAssembly engine inside the WoW 3.3.5a client. It does not purchase gems, change equipment, cast spells or execute imported text.

The addon also records personal and owned-pet PvE damage. Recorded combat DPS is a separate measurement from predicted DPS: movement, downtime, targets, fight duration, buffs and player execution can differ. The engine targets Wrath mechanics; a Warmane-specific interaction needs validation against server combat logs before it can be claimed exact.

Original simulator/backport: [Poli93](https://github.com/Poli93/wotlkpvpsim). Original simulation framework: [WoWSims](https://github.com/wowsims/wotlk). Addon integration and advisor: [SeifSkittles fork](https://github.com/SeifSkittles/wotlkpvpsim). The existing MIT license and credits are retained.

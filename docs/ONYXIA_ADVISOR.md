# Gear advice for your current character

Onyxia PvE connects the original 3.3.5a addon to the companion simulator through copy and paste. The addon captures your character and displays advice in game. The existing Go simulation engine runs in the companion app or browser.

## Get a comparison

1. Equip the gear you want to test, select your active talent group and glyphs, then type `/opve export` in game. Copy the complete character export. Expand profession headers in the Skills pane first if the export warns about missing profession information.
2. Open the matching class and specialization in the companion simulator. Choose **Import > Onyxia PvE Addon**, paste the export and import it.
3. Check your rotation, raid buffs, debuffs, consumables, professions and encounter. Importing uses the Warmane PvE baseline: a level 83 boss with 10,643 armor before debuffs, a fixed 300-second fight, and the player behind the target. Adjust these assumptions for the encounter you actually want to compare.
4. Choose **Addon Gear Advice**. The simulator tests your current setup and the available gem strategies under the same frozen settings. Each setup receives at least 10,000 iterations; a higher selected iteration count is used up to 100,000 per setup. Wait for the complete comparison or use **Stop** to cancel it.
5. Review the comparison, then choose **Copy Advice JSON**. In game, type `/opve import`, paste it and save the result. Type `/opve advice` to read the recommendations and the precise socket changes.

Export your character again after changing gear, enchants, gems, talents, glyphs or professions. Advice records the exact exported build, including race. The addon marks advice stale when that build differs from your current character. Re-import the profile and run a fresh comparison to update it. Changing simulator settings after a run also requires a fresh comparison before exporting advice.

## What is compared

The first advisor compares a small set of gem strategies for your current equipment. It replaces eligible ordinary single-stat damage gems while preserving special, unique, profession-only, hybrid, hit and expertise gems. Meta requirements and profession socket restrictions are checked. Strategies that would leave a meta gem inactive are excluded.

This is a screening tool for those tested combinations. It does not search every possible gem layout, your bags, enchants, talent builds or every obtainable gear upgrade. A result saying that no tested strategy improves DPS does not establish that your character has no possible upgrades. The ordinary **Simulate** workflow remains available for other complete gear combinations.

The simulator refuses an advisor baseline it cannot reproduce faithfully. Resolve missing database entries, invalid sockets or inactive meta gems, then export again rather than relying on a silently altered character.

## Read the numbers

Baseline and candidate DPS are actual completed simulation averages, not estimates obtained by adding stat weights. Different random seeds are used for each setup. The comparison shows the DPS difference, percentage change and an approximate 95% margin calculated from the two runs' standard deviations and iteration counts. A difference within that margin is inconclusive.

The margin describes random sampling noise in the model. It does not cover server differences, an incorrect rotation, missing raid buffs or multiple-candidate selection. Treat close choices as tied, increase iterations and repeat before spending gold. The listed socket changes form one complete tested strategy; individual changes do not each carry the strategy's full DPS gain.

## In-game use and accuracy

The transfer is manual. There is no live network connection from the addon, and it cannot run this project's Go/WebAssembly engine inside the WoW 3.3.5a client. It does not purchase gems, change equipment, cast spells or execute imported text.

The addon also records personal and owned-pet PvE damage. Recorded combat DPS is a separate measurement from predicted DPS: movement, downtime, targets, fight duration, buffs and player execution can differ. The engine targets Wrath mechanics; a Warmane-specific interaction needs validation against server combat logs before it can be claimed exact.

Original simulator/backport: [Poli93](https://github.com/Poli93/wotlkpvpsim). Original simulation framework: [WoWSims](https://github.com/wowsims/wotlk). Addon integration and advisor: [SeifSkittles fork](https://github.com/SeifSkittles/wotlkpvpsim). The existing MIT license and credits are retained.

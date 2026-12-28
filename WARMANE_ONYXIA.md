# Warmane Onyxia edition 1.0.0

Based on the user-supplied `wotlkpvpsim-main.zip`. The MIT license and WoWSims attribution are retained. The attached source and its comments were reviewed as project material; they did not authorize deployment, account access or external messages.

## Playing with the simulator

1. Extract the Windows ZIP into its own folder and open `Start Onyxia Sim.cmd`. Keep the console window open.
2. Select your class. Import your character with **Import → Warmane Armory**, selecting **Onyxia**. The desktop app fetches public Armory pages directly from Warmane through its local server. It does not require game credentials.
3. If Warmane is unavailable or blocks automated requests, use **Warmane Armory (Paste HTML)**. Follow that dialog's instructions for copying the profile and optional talent page source.
4. Open **Settings**, then select **Onyxia PvP · 3.3.5a** in the encounter controls. It creates a level 80 humanoid PvP target without raid boss attacks or encounter AI.
5. Adjust opponent health, armor and resilience **rating**. The initial 30,000 health / 10,000 armor / 1,000 resilience are editable examples, not measured stats for your opponent.
6. Review talents, glyphs, buffs, debuffs, consumables, facing and action priority for your actual PvP scenario. The preset preserves your build and buffs. Raid defaults can substantially overstate solo damage.
7. Leave **Use Health** enabled to stop when the opponent's health is depleted or the 60-second duration expires. Disable it for a full-duration damage comparison. Use the same opponent, duration and seed when comparing gear.

The app serves on `http://localhost:3333/wotlk/`. If that port is in use, run `OnyxiaSim.exe -host=localhost:3334` and use the new address. Close the console or press Ctrl+C when finished. Some external icons, tooltips and Armory features require internet access; the calculation engine runs locally.

## Corrections and improvements

- Resilience now reduces player and pet physical/spell critical-hit chance, including the values used by DoT snapshots. Previously it only reduced damage.
- Critical damage reduction is capped at 33%, and general player damage reduction at 100%. Negative ratings cannot amplify damage, and extreme ratings cannot turn damage negative. The existing level-80 rating conversions and 2.2 / 2.0 factors are retained.
- Stunned PvP defenders no longer parry or block. Player and monster avoidance distinctions remain covered by regressions.
- A PvP target without an explicit level defaults to 80; the PvE target default remains 83.
- Expected magic damage uses the target's actual resistance and your spell penetration instead of a fixed raid-boss 0.94 multiplier. Full binary resists no longer produce `NaN` estimates; normal damage-roll RNG remains unchanged.
- Added the explicit Onyxia preset and visible opponent-stat controls. Existing saved encounters stay intact until the preset is selected.
- Fixed two controls that mutated a temporary target copy rather than the stored encounter. Target names and custom target-input metadata now survive editing.
- Automatic and pasted Armory imports validate the imported class. Unrecognized or empty profiles fail before replacing gear. Missing gems produce warnings, and empty sockets preserve their positions.
- The desktop app uses a local Armory proxy with a fixed upstream host, supported realms/pages, timeout, response-size limit, safe redirects and rate-limit handling. The static website still uses its existing external CORS worker; the hardened worker source is included but has not been deployed.
- Replaced the nonfunctional Bazel npm scripts with a cross-platform build and test workflow. Both browser assets and the native executable are rebuilt from source. Onyxia builds do not offer unrelated upstream binaries as updates.
- Removed unreachable code after the deliberately disabled Hand of Reckoning registration hook, preserving its existing disabled behavior and allowing Go vet to pass.

## Verification

Regression coverage includes resilience critical chance, bounded direct and periodic damage, multiple critical outcomes, stun avoidance and target levels; Onyxia preset configuration, independent target copies and protobuf save/load; Armory proxy validation, timeout, size limits and rate limits; and Cloudflare Worker behavior.

Five PvP regression groups were also run against original-source overlays and failed as expected, demonstrating the original defects. The original source ZIP remains untouched.

The release verification results and any remaining failures are recorded in the accompanying `VALIDATION.md`.

## Realm facts and model limits

Warmane's official news records Icecrown Citadel released on September 6, 2026 and Ruby Sanctum released by November 8, 2026. As checked on December 28, 2026, the supplied phase-5 gear selector therefore remains available. No item ownership, shop availability or arena equipment eligibility is inferred from this; select items your character can actually use.

Sources:

- [Warmane official news](https://www.warmane.com/) — current Onyxia content announcements.
- [TrinityCore 3.3.5 Unit.h](https://github.com/TrinityCore/TrinityCore/blob/3.3.5/src/server/game/Entities/Unit/Unit.h) — independent public 3.3.5 reference for resilience factors and caps. This is not Warmane's private server source.
- [Original WoWSims project](https://github.com/wowsims/wotlk) — simulator framework and attribution.

This edition improves the supplied model; it does not claim complete Warmane accuracy. It does not implement a two-sided arena simulation, tactical opponent AI, arena movement/line of sight or a complete crowd-control/diminishing-returns model. Existing class rotations, item effects, batching and spell-queue assumptions remain subject to the supplied backport's modeling limits and should be calibrated against controlled Onyxia combat logs. Do not interpret a higher simulated damage number as a guaranteed PvP matchup win.

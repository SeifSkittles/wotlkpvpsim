# Onyxia edition validation

## Healing addon integration 1.4.0 — December 31, 2026

Verified on Windows x64 with Go 1.23.4 and Node 22.14.0:

- 57 frontend/bridge/adviser/proxy regression tests passed, including all four healer imports, HPS rather than DPS ranking, legacy DPS, frozen custom damage/co-healers, and bounded addon assumptions.
- Actual Lua 5.1 addon tests passed, including HPS results/advice for all four healer classes, zero-HPS baselines, malformed metrics, exact gear changes, saved DPS compatibility and ZIP/source parity.
- `go test -tags=with_db ./sim/core/... ./sim/web ./sim` passed. The new four-spec healing integration runs real agents, gear and APLs with a 25-player healing team and checks effective/raw healing, incoming damage and finite survival/mana diagnostics.
- TypeScript checks and the complete production UI, WebAssembly and Windows companion build passed.
- Original licensing and alpha healer status are retained. The survival model counts would-die events while keeping targets active; it does not simulate permanent raid-member removal. Tank-only death probabilities are omitted from fresh healer exports.

No live Warmane healing-log calibration or live client interaction was performed. These checks verify integration and modeled outputs, not server-mechanic accuracy.

## Earlier engine validation

Verified on Windows x64 using Go 1.23.4 and Node 22.14.0 on December 28, 2026.

| Check | Result |
| --- | --- |
| Full TypeScript type check | Passed |
| ESLint on edited encounter/frontend files | Passed |
| Frontend model and protobuf regression tests | 6 passed |
| Cloudflare Armory worker tests | 5 passed |
| Go core and stats package tests | Passed, including 7 new PvP and 4 expected-damage test groups |
| Go native web/server tests | Passed, including Armory proxy regression groups and the existing 5,000-iteration HTTP simulation test |
| Go top-level simulation integration tests | Passed |
| Onyxia preset end-to-end integration | Fury Warrior and Fire Mage passed, 20 iterations per scenario |
| Compile every Go simulation package | Passed with `go test -tags=with_db ./sim/... -run '^$'` |
| Go vet across simulation packages | Passed |
| Selected legacy PvE snapshots | 12 passed unchanged: CharacterStats and Burst for Arcane Mage, Assassination Rogue, Fury Warrior, Shadow Priest, Affliction Warlock and Feral APL |
| Original-source regression demonstrations | Original files failed the new resilience/stun/level and expected-resistance tests; corrected files passed |
| Manual browser simulation | Native app completed 100 Rogue iterations using the Onyxia preset: finite damage, 6.70-second health-limited fight |
| Final production build | All class pages, WebAssembly engine and Windows executable rebuilt successfully |
| Final executable smoke check | Version 1.0.0, 24 pages and 124 local asset references passed; native worker mapping and Armory route passed; final UI content and WebAssembly header verified |

`npm test` runs the 11 frontend/worker tests and all tests in `sim/core/...`, `sim/web` and `sim`. The new Go end-to-end test also compares fixed 60-second runs at zero versus 1,000 resilience using the same seed. Both the Warrior and Mage produced less damage with resilience.

The legacy class/item snapshot files are retained unchanged. The exhaustive all-item suite has not been run; `npm run test:all` is available. Race-detector execution was unavailable in this Windows environment because CGO/a C compiler was not configured; normal concurrency tests are included in the passing core/integration suite.

The static website's external CORS worker source is tested locally but has not been deployed. The native app uses the tested local proxy. Live Warmane Armory availability and anti-bot responses can still prevent automatic imports; the pasted-HTML fallback is included.

No live Onyxia combat-log calibration or complete arena/matchup validation was performed. Opponent stats are editable examples; game-specific modeling limits are documented in `WARMANE_ONYXIA.md`.
# PvE addon edition 1.1.0 — 29 December 2026

- `npm test`: passed 17 frontend/Armory/bridge regressions, Lua 5.1 addon tests, Go core/stats/web/integration suites.
- `npm run test:addon`: passed actual Lua manifest loading, copy/paste UI workflow, profile capture, JSON bounds/Unicode, original combat-log layout, pet/overkill/PvP filtering, result validation/history and installation ZIP checks. GopherLua v1.1.1 is pinned in the separate addon test module.
- `npm run build`: passed TypeScript and production class-page/WASM/native builds. Addon ZIPs contain one top-level folder and the original license/credits. `npm run type-check` was also rerun after final bridge changes.
- Windows friend package includes the simulator, launcher, optional folder-picker addon installer, addon source, license and a short installation guide. The installer preserves WTF settings and backs up an existing addon folder.
- A native server smoke check verifies the home page, class page, packaged addon route and simulated PvE response. The public release workflow repeats tests/build before publishing downloads.
- Live Warmane client/gameplay validation has **not** been performed. Mocked Lua 5.1 tests validate legacy API use; they do not prove every UI behavior or server mechanic in a live client. The full Go/WASM simulation engine runs in the companion, not in WoW.

---

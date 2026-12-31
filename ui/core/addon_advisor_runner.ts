import { ADDON_WOW_SLOTS, addonBuildMatches, AddonAdviceResult, addonRequestMatches, addonResultScore, makeAddonResult, ParsedAddonCharacter } from './addon_bridge';
import { buildAddonGemCandidates } from './addon_advisor';
import { buildAddonUpgradeCandidates } from './addon_upgrade_candidates';
import { Player } from './player';
import { RaidSimRequest, RaidSimResult } from './proto/api';
import { Consumes, Debuffs, HealingEncounter_Preset, HealingEncounter_RaidSize, IndividualBuffs, ItemSlot, PartyBuffs, RaidBuffs, SimDatabase, Spec } from './proto/common';
import { Gear } from './proto_utils/gear';
import { Sim } from './sim';
import { SimCancelledError } from './worker_pool';

export function addonAdviceSettingsMatch(sim: Sim, request: RaidSimRequest): boolean {
	return addonRequestMatches(request, sim.getModifiedRaidProto(), sim.encounter.toProto(), {
		disableHostileBatching: !sim.getHostileBatching(), batchPeriodMs: sim.getBatchPeriodMs(), batchDriftMs: sim.getBatchDriftMs(),
		disableSpellQueueWindow: !sim.getSpellQueueWindow(), spellQueueWindowMs: sim.getSpellQueueWindowMs(), pingMs: sim.getPingMs(),
	});
}

export interface AddonAdviceOptions { kind: 'gear' | 'enchant' | 'gems'; slot: ItemSlot; minItemLevel: number; nameFilter: string; phase: number; }
interface AdviceCandidate { label: string; gear: Gear; kind?: 'gear' | 'enchant' | 'gems'; source?: string; }

export function addonHealingModelAssumptions(request: RaidSimRequest, result: RaidSimResult): string[] {
	const encounter = request.raid?.healingEncounter;
	if (!encounter) return [];
	const active = encounter.events.filter(event => !event.disabled), healers = request.raid!.coHealers;
	return [
		'Ranked by effective HPS (overheal excluded), including effective absorbs. This is a comparison under one damage pattern and healer team, not universal best gear. Review raid deaths, unhealed damage, time below 35% health, mana and overheal before choosing.',
		`Fixed healing encounter summary: ${JSON.stringify({
			preset: HealingEncounter_Preset[encounter.preset], raidSize: encounter.raidSize === HealingEncounter_RaidSize.RaidSize10 ? 10 : 25,
			phase: encounter.phase, friendlyUnits: result.healingEncounterMetrics?.units.length || 'not reported by result',
			activeEvents: active.length, disabledEvents: encounter.events.length - active.length,
			damageMultiplier: encounter.damageMultiplier || 1, tankHealth: encounter.tankHealth, dpsHealth: encounter.dpsHealth,
			rangedSpacing: encounter.rangedSpacing || 8, pets: !encounter.noPets,
		})}. Full custom events and co-healer loadouts are retained in the saved simulator setup; every comparison uses the full frozen request.`,
		`Fixed co-healer roster: ${healers.length} co-healers; ${JSON.stringify(healers.slice(0, 4).map(healer => ({ name: healer.name.replace(/[\x00-\x1f"\\]/g, ' ').slice(0, 32), class: healer.class, spec: healer.spec.oneofKind, talents: healer.talentsString.replace(/[^0-9-]/g, '').slice(0, 70) })))}${healers.length > 4 ? '; only first four shown; full roster retained in the saved setup' : ''}. Names and talents are abbreviated; full loadouts, rotations and buffs stay fixed.`,
	];
}

export function addonCandidateRequest(request: RaidSimRequest, candidate: AdviceCandidate, raidIndex: number, iterations: number, seed: bigint): RaidSimRequest {
	const trial = RaidSimRequest.clone(request), trialPlayer = trial.raid!.parties[Math.floor(raidIndex / 5)].players[raidIndex % 5];
	trialPlayer.equipment = candidate.gear.asSpec();
	const db = candidate.gear.toDatabase(), previous = trialPlayer.database || SimDatabase.create();
	trialPlayer.database = SimDatabase.create({ items: [...previous.items, ...db.items], enchants: [...previous.enchants, ...db.enchants], gems: [...previous.gems, ...db.gems] });
	trial.simOptions!.iterations = iterations; trial.simOptions!.randomSeed = seed;
	return trial;
}

// Every run uses a clone of the same request. The live character and its gems never change.
export async function runAddonAdvice(sim: Sim, player: Player<Spec>, imported: ParsedAddonCharacter, signal: AbortSignal,
	onProgress: (label: string) => void, options?: AddonAdviceOptions): Promise<{ request: RaidSimRequest; payload: AddonAdviceResult }> {
	await sim.waitForInit();
	if (signal.aborted) throw new SimCancelledError();
	const request = sim.makeRaidSimRequest(false);
	const raidIndex = player.getRaidIndex(), pi = Math.floor(raidIndex / 5), mi = raidIndex % 5;
	const basePlayer = request.raid?.parties[pi]?.players[mi];
	if (!basePlayer || !addonBuildMatches(imported, basePlayer)) {
		throw new Error('Import a fresh Onyxia PvE character export first. Gear, talents, glyphs, race or professions differ, or the simulator disabled an inactive meta/extra socket.');
	}
	if (basePlayer.pvpMode || !request.encounter?.targets.length || request.encounter.targets.some(t => t.pvpMode)) throw new Error('Addon Gear Advice requires a PvE encounter and player.');
	if (basePlayer.enableItemSwap || basePlayer.enableRelicSwap || basePlayer.metaGemWeave?.enabled || basePlayer.bonusStats?.stats.some(Boolean) || basePlayer.bonusStats?.pseudoStats.some(Boolean)) {
		throw new Error('Disable item/relic swaps, meta weaving and bonus stats before comparing the equipped addon character.');
	}
	const kind = options?.kind || 'gems';
	if (options && (!['gear', 'enchant', 'gems'].includes(kind) || !Number.isInteger(options.slot) || options.slot < 0 || options.slot > 16
		|| !Number.isInteger(options.minItemLevel) || options.minItemLevel < 0 || options.minItemLevel > 300
		|| !Number.isInteger(options.phase) || options.phase < 1 || options.phase > 5 || options.nameFilter.length > 100)) throw new Error('Invalid advisor filters.');
	let candidates: AdviceCandidate[] = kind === 'gems'
		? buildAddonGemCandidates(player.getGear(), player.spec, sim.db.getGems(), player.isBlacksmithing(), options?.phase || sim.getPhase())
		: buildAddonUpgradeCandidates(player.getGear(), player.spec, options!.slot, kind, sim.db, imported.professions, options!.phase, player.getFaction());
	if (kind === 'gear') candidates = candidates.filter(c => c.gear.getEquippedItem(options!.slot)!.item.ilvl >= options!.minItemLevel);
	if (options?.nameFilter.trim()) candidates = candidates.filter(c => c.label.toLowerCase().includes(options.nameFilter.trim().toLowerCase()));
	if (player.getGear().getFailedProfessionRequirements(imported.professions).length) throw new Error('Some equipped gems, enchants or items require a profession bonus not present in the export. Resolve the profession warning before running advice.');
	if (!candidates.length) throw new Error('No compatible alternatives match these filters. Try another slot, phase or item-name filter. Gems mode preserves special, hybrid, hit, Expertise and profession gems.');
	if (candidates.length > 120) throw new Error(`${candidates.length} alternatives match. Narrow the name, phase or minimum item level to 120 or fewer before comparing.`);
	const iterations = Math.max(10000, Math.min(100000, sim.getIterations()));
	request.simOptions!.iterations = iterations;
	request.simOptions!.debugFirstIteration = false;
	request.simOptions!.randomSeed = BigInt(1 + Date.now() % 1000000000);
	const poolCount = candidates.length;
	const baseResult = await sim.runFrozenRaidSim(request, signal, (done, total) => onProgress(`Current gear: ${done}/${total}`));
	if (signal.aborted) throw new SimCancelledError();
	const baseline = makeAddonResult(request, baseResult, imported.identity, raidIndex);
	const metric = baseline.result.metric || 'dps';
	const score = (result: typeof baseline.result) => {
		if ((result.metric || 'dps') !== metric) throw new Error('Comparison metric changed between simulations. Run advice again.');
		return addonResultScore(result);
	};
	// Screening only selects which alternatives receive full independent reruns.
	// Its noisy averages are never exported as upgrade recommendations.
	if (candidates.length > 8) {
		const ranked: { candidate: AdviceCandidate; score: number }[] = [];
		for (let index = 0; index < candidates.length; index++) {
			if (signal.aborted) throw new SimCancelledError();
			const trial = addonCandidateRequest(request, candidates[index], raidIndex, 1000, request.simOptions!.randomSeed + BigInt(100000 + index * 7919));
			const result = await sim.runFrozenRaidSim(trial, signal, (done, total) => onProgress(`Screening ${index + 1}/${poolCount}: ${done}/${total}`));
			const output = makeAddonResult(trial, result, imported.identity, raidIndex);
			ranked.push({ candidate: candidates[index], score: score(output.result) });
		}
		candidates = ranked.sort((a, b) => b.score - a.score).slice(0, 8).map(r => r.candidate);
	}
	const payload: AddonAdviceResult = { ...baseline, advice: {
		version: kind === 'gems' ? 1 : 2, profileKey: imported.profileKey, scope: kind === 'gems' ? 'gems' : 'upgrades', comparisons: [], assumptions: [
			`Mode: ${kind}; ${poolCount} compatible alternatives matched${options ? `; WoW slot ${ADDON_WOW_SLOTS[options.slot]}, phase <= ${options.phase}, minimum ilvl ${kind === 'gear' ? options.minItemLevel : 'not applicable'}, name filter '${options.nameFilter || 'none'}'` : ''}. Costs, ownership and Warmane availability are not verified.`,
			poolCount > 8 ? 'All matching alternatives screened at 1,000 iterations; eight highest screening means rerun independently at full iterations. Screening is noisy and can miss the best alternative.' : 'Every matching alternative received a full simulation. This is a limited single-change comparison, not a global gear optimizer.',
			'Compare each alternative to the equipped baseline separately. Listed gains are not additive. Gear comparisons transfer compatible existing gems/enchants; empty new sockets remain empty.',
			`${iterations} iterations per setup; independent seeds, approximate 95% difference margins. Multiple comparisons can overstate a winner; rerun close choices before buying.`,
			'Talents, glyphs, rotation, buffs, debuffs, consumables, target and timing are fixed to the reviewed web setup. They are not detected from your current raid.',
			...(metric === 'hps' ? addonHealingModelAssumptions(request, baseResult) : []),
			...imported.warnings.slice(0, 5),
			`Position: ${basePlayer.inFrontOfTarget ? 'in front' : 'behind'}; distance ${basePlayer.distanceFromTarget}; duration ${request.encounter.duration}s; variation ${request.encounter.durationVariation}s.`,
			...[
				['Raid buffs', RaidBuffs.toJsonString(request.raid!.buffs || RaidBuffs.create())],
				['Party buffs', PartyBuffs.toJsonString(request.raid!.parties[pi].buffs || PartyBuffs.create())],
				['Personal buffs', IndividualBuffs.toJsonString(basePlayer.buffs || IndividualBuffs.create())],
				['Debuffs', Debuffs.toJsonString(request.raid!.debuffs || Debuffs.create())],
				['Consumables', Consumes.toJsonString(basePlayer.consumes || Consumes.create())],
			].map(([label, json]) => `${label}: ${json}`),
		],
	} };
	for (let index = 0; index < candidates.length; index++) {
		if (signal.aborted) throw new SimCancelledError();
		const candidate = candidates[index], trial = addonCandidateRequest(request, candidate, raidIndex, iterations, request.simOptions!.randomSeed + BigInt((index + 1) * 7919));
		const result = await sim.runFrozenRaidSim(trial, signal, (done, total) => onProgress(`${candidate.label} ${index + 1}/${candidates.length}: ${done}/${total}`));
		const output = makeAddonResult(trial, result, imported.identity, raidIndex);
		score(output.result);
		payload.advice.comparisons.push({ label: candidate.label, ...(kind !== 'gems' ? { kind, source: candidate.source } : {}), metric,
			...(metric === 'hps' ? { hps: output.result.hps, healing: output.result.healing } : { dps: output.result.dps }),
			stdev: output.result.stdev, iterations: output.result.iterations, equipment: output.equipment });
	}
	if (signal.aborted) throw new SimCancelledError();
	if (!addonAdviceSettingsMatch(sim, request)) throw new Error('Settings changed while comparing. Run Addon Gear Advice again for the current setup.');
	payload.advice.comparisons.sort((a, b) => addonResultScore(b) - addonResultScore(a));
	return { request, payload };
}

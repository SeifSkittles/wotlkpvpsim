import { addonBuildMatches, AddonAdviceResult, addonRequestMatches, makeAddonResult, ParsedAddonCharacter } from './addon_bridge';
import { buildAddonGemCandidates } from './addon_advisor';
import { Player } from './player';
import { RaidSimRequest } from './proto/api';
import { Consumes, Debuffs, IndividualBuffs, PartyBuffs, RaidBuffs, SimDatabase, Spec } from './proto/common';
import { Sim } from './sim';
import { SimCancelledError } from './worker_pool';

export function addonAdviceSettingsMatch(sim: Sim, request: RaidSimRequest): boolean {
	return addonRequestMatches(request, sim.getModifiedRaidProto(), sim.encounter.toProto(), {
		disableHostileBatching: !sim.getHostileBatching(), batchPeriodMs: sim.getBatchPeriodMs(), batchDriftMs: sim.getBatchDriftMs(),
		disableSpellQueueWindow: !sim.getSpellQueueWindow(), spellQueueWindowMs: sim.getSpellQueueWindowMs(), pingMs: sim.getPingMs(),
	});
}

// Every run uses a clone of the same request. The live character and its gems never change.
export async function runAddonAdvice(sim: Sim, player: Player<Spec>, imported: ParsedAddonCharacter, signal: AbortSignal,
	onProgress: (label: string) => void): Promise<{ request: RaidSimRequest; payload: AddonAdviceResult }> {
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
	const candidates = buildAddonGemCandidates(player.getGear(), player.spec, sim.db.getGems(), player.isBlacksmithing(), sim.getPhase());
	if (player.getGear().getFailedProfessionRequirements(imported.professions).length) throw new Error('Some equipped gems, enchants or items require a profession bonus not present in the export. Resolve the profession warning before running advice.');
	if (!candidates.length) throw new Error('No safe gem alternatives found. This advisor compares existing ordinary pure damage-stat gems; it preserves meta, hybrid, hit, Expertise and profession gems. Use the gear/batch tools for other upgrades.');
	const iterations = Math.max(10000, Math.min(100000, sim.getIterations()));
	request.simOptions!.iterations = iterations;
	request.simOptions!.debugFirstIteration = false;
	request.simOptions!.randomSeed = BigInt(1 + Date.now() % 1000000000);
	const baseResult = await sim.runFrozenRaidSim(request, signal, (done, total) => onProgress(`Current gear 1/${candidates.length + 1}: ${done}/${total}`));
	if (signal.aborted) throw new SimCancelledError();
	const payload: AddonAdviceResult = { ...makeAddonResult(request, baseResult, imported.identity, raidIndex), advice: {
		version: 1, profileKey: imported.profileKey, scope: 'gems', comparisons: [], assumptions: [
			'Limited gem-strategy screening, not an exhaustive gear optimizer. Costs and item availability are not modeled.',
			`${iterations} iterations per setup; independent seeds, approximate 95% difference margins. Multiple comparisons can overstate a winner; rerun close choices before buying.`,
			'Talents, glyphs, rotation, buffs, debuffs, consumables, target and timing are fixed to the reviewed web setup. They are not detected from your current raid.',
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
		const candidate = candidates[index], trial = RaidSimRequest.clone(request);
		const trialPlayer = trial.raid!.parties[pi].players[mi];
		trialPlayer.equipment = candidate.gear.asSpec();
		const db = candidate.gear.toDatabase(), previous = trialPlayer.database || SimDatabase.create();
		// Keep item-swap/custom definitions and add all candidate gems for fresh workers.
		trialPlayer.database = SimDatabase.create({ items: [...previous.items, ...db.items], enchants: [...previous.enchants, ...db.enchants], gems: [...previous.gems, ...db.gems] });
		trial.simOptions!.randomSeed = request.simOptions!.randomSeed + BigInt((index + 1) * 7919);
		const result = await sim.runFrozenRaidSim(trial, signal, (done, total) => onProgress(`${candidate.label} ${index + 2}/${candidates.length + 1}: ${done}/${total}`));
		const output = makeAddonResult(trial, result, imported.identity, raidIndex);
		payload.advice.comparisons.push({ label: candidate.label, dps: output.result.dps, stdev: output.result.stdev, iterations: output.result.iterations, equipment: output.equipment });
	}
	if (signal.aborted) throw new SimCancelledError();
	if (!addonAdviceSettingsMatch(sim, request)) throw new Error('Settings changed while comparing. Run Addon Gear Advice again for the current setup.');
	payload.advice.comparisons.sort((a, b) => b.dps - a.dps);
	return { request, payload };
}

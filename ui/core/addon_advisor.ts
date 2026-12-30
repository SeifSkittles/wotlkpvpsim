import { GemColor, Profession, Spec, Stat } from './proto/common';
import { UIGem } from './proto/ui';
import { Gear, MAX_JC_GEMS } from './proto_utils/gear';

export interface AddonGemCandidate {
	label: string;
	gear: Gear;
}

// These are ordinary level-80 epic cuts, not stat weights. Each resulting full
// gear set must be simulated before its DPS or suitability can be reported.
const cuts = {
	strength: 40111, agility: 40112, spellPower: 40113,
	attackPower: 40114, armorPenetration: 40117, haste: 40128,
};
type Cut = keyof typeof cuts;
const strategyCuts: Partial<Record<Spec, Cut[]>> = {
	[Spec.SpecRogue]: ['agility', 'attackPower', 'armorPenetration', 'haste'],
	[Spec.SpecHunter]: ['agility', 'attackPower', 'armorPenetration'],
	[Spec.SpecFeralDruid]: ['agility', 'strength', 'armorPenetration'],
	[Spec.SpecWarrior]: ['strength', 'agility', 'armorPenetration', 'haste'],
	[Spec.SpecDeathknight]: ['strength', 'armorPenetration', 'haste'],
	[Spec.SpecRetributionPaladin]: ['strength', 'attackPower', 'haste'],
	[Spec.SpecEnhancementShaman]: ['attackPower', 'agility', 'haste'],
	[Spec.SpecBalanceDruid]: ['spellPower', 'haste'],
	[Spec.SpecElementalShaman]: ['spellPower', 'haste'],
	[Spec.SpecMage]: ['spellPower', 'haste'],
	[Spec.SpecShadowPriest]: ['spellPower', 'haste'],
	[Spec.SpecSmitePriest]: ['spellPower', 'haste'],
	[Spec.SpecWarlock]: ['spellPower', 'haste'],
};

const logicalDpsStats: ReadonlyArray<ReadonlyArray<Stat>> = [
	[Stat.StatStrength], [Stat.StatAgility], [Stat.StatSpellPower],
	// The database records both melee and ranged AP, and both haste ratings.
	[Stat.StatAttackPower, Stat.StatRangedAttackPower],
	[Stat.StatArmorPenetration], [Stat.StatMeleeHaste, Stat.StatSpellHaste],
];

function ordinaryDpsGem(gem: UIGem): boolean {
	if (gem.unique || gem.requiredProfession !== Profession.ProfessionUnknown
		|| ![GemColor.GemColorRed, GemColor.GemColorYellow].includes(gem.color)) return false;
	const stats = gem.stats.flatMap((amount, stat) => amount !== 0 ? [stat] : []);
	return stats.length > 0 && gem.stats.every(amount => Number.isFinite(amount) && amount >= 0)
		&& logicalDpsStats.some(group => stats.every(stat => group.includes(stat)));
}

/**
 * Limited, reproducible gem strategies for the player's equipped gear. This is
 * deliberately not a global gear optimizer: hybrid, hit, expertise, profession,
 * unique and meta gems (and empty sockets) stay untouched. Socket bonuses and
 * stat caps are evaluated by the subsequent full simulation, not guessed here.
 */
export function buildAddonGemCandidates(
	gear: Gear, spec: Spec, gems: readonly UIGem[], isBlacksmith: boolean, phase = 5,
): AddonGemCandidate[] {
	const strategies = strategyCuts[spec] || [];
	if (!strategies.length || gear.getJCGems(isBlacksmith).length > MAX_JC_GEMS) return [];
	// Do not return advice based on a meta that the web engine would silently
	// deactivate. The player should fix or explicitly investigate that setup first.
	try { if (gear.hasInactiveMetaGem(isBlacksmith)) return []; } catch { return []; }
	const eligible = gear.getItemSlots().flatMap(slot => {
		const item = gear.getEquippedItem(slot);
		return (item?.curGems(isBlacksmith) || []).flatMap((gem, socket) =>
			gem && ordinaryDpsGem(gem) && item!.curSocketColors(isBlacksmith)[socket] !== GemColor.GemColorMeta
				? [{ slot, socket }] : []);
	});
	if (!eligible.length) return [];
	const candidates: AddonGemCandidate[] = [];
	for (const strategy of strategies) {
		const gem = gems.find(g => g.id === cuts[strategy]);
		if (!gem || gem.phase > phase || !ordinaryDpsGem(gem)) continue;
		let candidate = gear;
		for (const { slot, socket } of eligible) candidate = candidate.withGem(slot, socket, gem);
		try { if (candidate.hasInactiveMetaGem(isBlacksmith)) continue; } catch { continue; }
		if (candidate.equals(gear) || candidates.some(other => other.gear.equals(candidate))) continue;
		candidates.push({ label: `${gem.name}: replace eligible DPS gems`, gear: candidate });
	}
	return candidates;
}

/** Approximate 95% margin for a difference between two independent sample means. */
export function addonComparisonMargin95(
	baseline: { stdev: number; iterations: number }, candidate: { stdev: number; iterations: number },
): number {
	for (const sample of [baseline, candidate]) {
		if (!Number.isFinite(sample.stdev) || sample.stdev < 0 || !Number.isInteger(sample.iterations) || sample.iterations < 2) {
			throw new Error('A completed simulation with at least two iterations is required.');
		}
	}
	return 1.96 * Math.sqrt(baseline.stdev ** 2 / baseline.iterations + candidate.stdev ** 2 / candidate.iterations);
}

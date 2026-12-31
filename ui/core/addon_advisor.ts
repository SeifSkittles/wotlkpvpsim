import { GemColor, Profession, Spec, Stat } from './proto/common';
import { UIGem } from './proto/ui';
import { Gear, MAX_JC_GEMS } from './proto_utils/gear';
import { isHealingSpec } from './proto_utils/utils';

export interface AddonGemCandidate {
	label: string;
	gear: Gear;
}

// These are ordinary level-80 epic cuts, not stat weights. Each resulting full
// gear set must be simulated before its performance or suitability can be reported.
const cuts = {
	strength: 40111, agility: 40112, spellPower: 40113,
	attackPower: 40114, armorPenetration: 40117, haste: 40128,
	intellect: 40123, spirit: 40120, mp5: 40121,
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
	[Spec.SpecHolyPaladin]: ['intellect', 'spellPower', 'haste', 'mp5'],
	[Spec.SpecRestorationDruid]: ['spellPower', 'haste', 'intellect', 'spirit', 'mp5'],
	[Spec.SpecRestorationShaman]: ['spellPower', 'haste', 'intellect', 'mp5'],
	[Spec.SpecHealingPriest]: ['spellPower', 'haste', 'intellect', 'spirit', 'mp5'],
};

const logicalDpsStats: ReadonlyArray<ReadonlyArray<Stat>> = [
	[Stat.StatStrength], [Stat.StatAgility], [Stat.StatSpellPower],
	// The database records both melee and ranged AP, and both haste ratings.
	[Stat.StatAttackPower, Stat.StatRangedAttackPower],
	[Stat.StatArmorPenetration], [Stat.StatMeleeHaste, Stat.StatSpellHaste],
];
const logicalHealingStats: ReadonlyArray<ReadonlyArray<Stat>> = [
	[Stat.StatSpellPower], [Stat.StatMeleeHaste, Stat.StatSpellHaste],
	[Stat.StatIntellect], [Stat.StatSpirit], [Stat.StatMP5],
];

function ordinaryStrategyGem(gem: UIGem, healing: boolean): boolean {
	if (gem.unique || gem.requiredProfession !== Profession.ProfessionUnknown
		|| !(healing ? [GemColor.GemColorRed, GemColor.GemColorYellow, GemColor.GemColorBlue]
			: [GemColor.GemColorRed, GemColor.GemColorYellow]).includes(gem.color)) return false;
	const stats = gem.stats.flatMap((amount, stat) => amount !== 0 ? [stat] : []);
	return stats.length > 0 && gem.stats.every(amount => Number.isFinite(amount) && amount >= 0)
		&& (healing ? logicalHealingStats : logicalDpsStats).some(group => stats.every(stat => group.includes(stat)));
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
	const healing = isHealingSpec(spec);
	if (!strategies.length || gear.getJCGems(isBlacksmith).length > MAX_JC_GEMS) return [];
	// Do not return advice based on a meta that the web engine would silently
	// deactivate. The player should fix or explicitly investigate that setup first.
	try { if (gear.hasInactiveMetaGem(isBlacksmith)) return []; } catch { return []; }
	const eligible = gear.getItemSlots().flatMap(slot => {
		const item = gear.getEquippedItem(slot);
		return (item?.curGems(isBlacksmith) || []).flatMap((gem, socket) =>
			gem && ordinaryStrategyGem(gem, healing) && item!.curSocketColors(isBlacksmith)[socket] !== GemColor.GemColorMeta
				? [{ slot, socket }] : []);
	});
	if (!eligible.length) return [];
	const candidates: AddonGemCandidate[] = [];
	for (const strategy of strategies) {
		const gem = gems.find(g => g.id === cuts[strategy]);
		if (!gem || gem.phase > phase || !ordinaryStrategyGem(gem, healing)) continue;
		let candidate = gear;
		for (const { slot, socket } of eligible) candidate = candidate.withGem(slot, socket, gem);
		try { if (candidate.hasInactiveMetaGem(isBlacksmith)) continue; } catch { continue; }
		if (candidate.equals(gear) || candidates.some(other => other.gear.equals(candidate))) continue;
		candidates.push({ label: `${gem.name}: replace eligible ${healing ? 'healing' : 'DPS'} gems`, gear: candidate });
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

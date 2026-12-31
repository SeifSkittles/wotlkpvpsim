import { Player, Raid, RaidSimRequest, RaidSimResult, SimOptions } from './proto/api';
import { Class, Encounter, EquipmentSpec, Glyphs, HealingEncounter, ItemSpec, Profession, Race, Spec, Stat } from './proto/common';
import { defaultHealingEncounter } from './healing_encounter_presets';
import { getTalentTreePoints, isHealingSpec, playerToSpec, specNames } from './proto_utils/utils';
import { classGlyphsConfig, classTalentsConfig } from './talents/factory';

export const ADDON_WOW_SLOTS = [1, 2, 3, 15, 5, 9, 10, 6, 7, 8, 11, 12, 13, 14, 16, 17, 18] as const;
export interface AddonIdentity { name: string; realm: string; class: string; }
export interface AddonEquipment { slot: number; id: number; enchant: number; gems: number[]; }
export type AddonMetric = 'dps' | 'hps';
export interface AddonScore { metric?: AddonMetric; dps?: number; hps?: number; }
export interface AddonHealingDiagnostics {
	rawHps?: number; overhealPercent?: number; raidDeaths: number; unhealedPerSecond: number;
	secondsBelow35: number; secondsOom: number; playerDeaths?: number;
	// Legacy external results may carry a tank-model death probability. Fresh healer
	// results use the encounter's would-die event count instead.
	playerDeathChance?: number;
}
export interface AddonResultMetrics extends AddonScore {
	metric: AddonMetric; stdev: number; iterations: number; duration: number;
	targetLevel: number; targetArmor: number; targets: number; healing?: AddonHealingDiagnostics;
}
export interface AddonAdviceComparison extends AddonScore { label: string; kind?: 'gear' | 'enchant' | 'gems'; source?: string; stdev: number; iterations: number; equipment: AddonEquipment[]; healing?: AddonHealingDiagnostics; }
export type AddonAdviceResult = ReturnType<typeof makeAddonResult> & { advice: {
	version: number; profileKey: string; scope: string; assumptions: string[]; comparisons: AddonAdviceComparison[];
} };
export interface ParsedAddonCharacter {
	profileKey: string;
	identity: AddonIdentity;
	charClass: Class;
	race: Race;
	equipment: EquipmentSpec;
	talentsString: string;
	glyphs: Glyphs;
	professions: Profession[];
	warnings: string[];
}

// Old addon results have no metric and carry DPS. A healer score is always explicit;
// missing HPS must never fall back to incidental damage from the same healer.
export function addonResultScore(value: AddonScore): number {
	const metric = value.metric ?? 'dps';
	if (metric !== 'dps' && metric !== 'hps') throw new Error('Unsupported addon result metric.');
	const score = value[metric];
	if (typeof score !== 'number' || !Number.isFinite(score) || score < 0) throw new Error(`Missing or invalid ${metric.toUpperCase()} result.`);
	return score;
}

// Talent trees identify the healer role, while the simulator page selects the agent.
// Catch a Holy export opened on Retribution (and the reverse) before changing settings.
export function assertAddonSpecCompatible(imported: Pick<ParsedAddonCharacter, 'charClass' | 'talentsString'>, spec: Spec): void {
	// The dedicated Smite agent intentionally uses a Holy/Discipline talent tree
	// for damage; the explicitly selected Smite page remains a DPS comparison.
	if (spec === Spec.SpecSmitePriest && imported.charClass === Class.ClassPriest) return;
	const points = getTalentTreePoints(imported.talentsString);
	const highest = Math.max(...points), trees = points.flatMap((p, i) => p === highest ? [i] : []);
	if (!highest || trees.length !== 1) {
		if (isHealingSpec(spec)) throw new Error('The active talent trees do not identify a healing build. Export the active healer talents again. Current settings were kept.');
		return;
	}
	const tree = trees[0];
	const healingSpec = imported.charClass === Class.ClassPaladin && tree === 0 ? Spec.SpecHolyPaladin
		: imported.charClass === Class.ClassDruid && tree === 2 ? Spec.SpecRestorationDruid
		: imported.charClass === Class.ClassShaman && tree === 2 ? Spec.SpecRestorationShaman
		: imported.charClass === Class.ClassPriest && tree < 2 ? Spec.SpecHealingPriest : undefined;
	if (healingSpec !== undefined && spec !== healingSpec) throw new Error(`These active talents are a healing build. Open the ${specNames[healingSpec]} simulator before importing. Current settings were kept.`);
	if (healingSpec === undefined && isHealingSpec(spec)) throw new Error('These active talents are not a healing build. Activate your healer talents in game and export again, or open the matching DPS/tank simulator. Current settings were kept.');
}

export function addonHealingEncounterForImport(spec: Spec, current: HealingEncounter | undefined, phase: number): HealingEncounter | undefined {
	if (!isHealingSpec(spec)) return current;
	return current ? HealingEncounter.clone(current) : defaultHealingEncounter(phase);
}

// Arrays give Lua 5.1 and JavaScript an identical, order-independent build identity.
// This is an exact snapshot, not an authentication token.
export function addonProfileKey(profile: any): string {
	const equipment = ADDON_WOW_SLOTS.map(slot => {
		const item = profile.equipment.find((i: any) => i.slot === slot);
		return [slot, item?.id || 0, item?.enchant || 0, ...[0, 1, 2, 3].map(i => item?.gems?.[i] || 0)];
	});
	const talents = profile.talents.trees.map((tree: any) => tree.talents.map((t: any) => [t.tier, t.column, t.rank])
		.sort((a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1]));
	const glyphs = profile.glyphs.map((g: any) => [g.socket, g.type, g.spellId]).sort((a: number[], b: number[]) => a[0] - b[0]);
	const professions = profile.professions.map((p: any) => [p.id, p.rank, p.maxRank]).sort((a: number[], b: number[]) => a[0] - b[0]);
	const c = profile.character;
	return JSON.stringify(['opve-build-v1', c.name, c.realm, c.class, c.race, c.level, equipment, talents, glyphs, professions]);
}

export function addonBuildMatches(imported: ParsedAddonCharacter, player: Player): boolean {
	const gear = player.equipment;
	return player.name === imported.identity.name && player.class === imported.charClass && player.race === imported.race
		&& player.talentsString === imported.talentsString && Glyphs.equals(player.glyphs || Glyphs.create(), imported.glyphs)
		&& JSON.stringify([player.profession1, player.profession2].filter(p => p !== Profession.ProfessionUnknown).sort()) === JSON.stringify([...imported.professions].sort())
		&& !!gear && addonEquipment(imported.equipment).every((item, i) => item.id === (gear.items[i]?.id || 0)
			&& item.enchant === (gear.items[i]?.enchant || 0) && [0, 1, 2, 3].every(g => (item.gems[g] || 0) === (gear.items[i]?.gems[g] || 0)));
}

const classes: Record<string, Class> = {
	DRUID: Class.ClassDruid, HUNTER: Class.ClassHunter, MAGE: Class.ClassMage, PALADIN: Class.ClassPaladin,
	PRIEST: Class.ClassPriest, ROGUE: Class.ClassRogue, SHAMAN: Class.ClassShaman, WARLOCK: Class.ClassWarlock,
	WARRIOR: Class.ClassWarrior, DEATHKNIGHT: Class.ClassDeathknight,
};
const races: Record<string, Race> = {
	BloodElf: Race.RaceBloodElf, Draenei: Race.RaceDraenei, Dwarf: Race.RaceDwarf, Gnome: Race.RaceGnome,
	Human: Race.RaceHuman, NightElf: Race.RaceNightElf, Orc: Race.RaceOrc, Tauren: Race.RaceTauren,
	Troll: Race.RaceTroll, Scourge: Race.RaceUndead, Undead: Race.RaceUndead,
};
const professions: Record<number, { profession: Profession; minRank: number }> = {
	171: { profession: Profession.Alchemy, minRank: 400 },
	164: { profession: Profession.Blacksmithing, minRank: 400 },
	333: { profession: Profession.Enchanting, minRank: 400 },
	202: { profession: Profession.Engineering, minRank: 400 },
	182: { profession: Profession.Herbalism, minRank: 450 },
	773: { profession: Profession.Inscription, minRank: 400 },
	755: { profession: Profession.Jewelcrafting, minRank: 350 },
	165: { profession: Profession.Leatherworking, minRank: 400 },
	186: { profession: Profession.Mining, minRank: 450 },
	393: { profession: Profession.Skinning, minRank: 450 },
	197: { profession: Profession.Tailoring, minRank: 400 },
};

function record(value: unknown, label: string): Record<string, any> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Missing or invalid ${label}.`);
	return value as Record<string, any>;
}
function list(value: unknown, label: string, max: number): any[] {
	if (!Array.isArray(value) || value.length > max) throw new Error(`Invalid ${label}.`);
	return value;
}
function int(value: unknown, label: string, min = 0, max = 2147483647): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid ${label}.`);
	return value;
}
function text(value: unknown, label: string, max = 100): string {
	if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\x00-\x1f]/.test(value)) throw new Error(`Invalid ${label}.`);
	return value;
}

// Positions in the legacy client are 1-based. The simulator stores each talent
// in left-to-right, top-to-bottom order, not the API's talent index order.
export function parseAddonCharacter(data: string, glyphSpellToItemId: (spellId: number) => number): ParsedAddonCharacter {
	if (data.length > 256000) throw new Error('Addon profile is too large. Export it again with /onyxiapve.');
	const profile = record(JSON.parse(data), 'addon profile');
	if (profile.format !== 'onyxia-pve-character' || profile.version !== 1) throw new Error('Expected an Onyxia PvE character export, version 1.');
	if (record(profile.client, 'client').interface !== 30300) throw new Error('This importer requires a WoW 3.3.5a / Interface 30300 character export.');
	const character = record(profile.character, 'character');
	if (character.level !== 80) throw new Error('This simulator requires a level 80 character.');
	const classToken = text(character.class, 'class');
	const charClass = Object.prototype.hasOwnProperty.call(classes, classToken) ? classes[classToken] : undefined;
	if (!charClass) throw new Error('Unsupported character class.');
	const raceToken = text(character.race, 'race');
	const race = Object.prototype.hasOwnProperty.call(races, raceToken) ? races[raceToken] : undefined;
	if (!race) throw new Error('Unsupported character race.');
	const identity = { name: text(character.name, 'character name'), realm: text(character.realm, 'realm'), class: classToken };
	const warnings = list(profile.warnings ?? [], 'warnings', 100).map(w => text(w, 'warning', 1000));
	const items = ADDON_WOW_SLOTS.map(() => ItemSpec.create());
	const seenSlots = new Set<number>();
	for (const raw of list(profile.equipment, 'equipment', 17)) {
		const item = record(raw, 'equipment item');
		const slot = int(item.slot, 'equipment slot', 1, 19);
		const index = (ADDON_WOW_SLOTS as readonly number[]).indexOf(slot);
		if (index < 0 || seenSlots.has(slot)) throw new Error('Unknown or duplicate equipment slot.');
		seenSlots.add(slot);
		items[index] = ItemSpec.create({
			id: int(item.id, 'item ID'), enchant: int(item.enchant ?? 0, 'enchant ID'),
			gems: list(item.gems ?? [], 'gems', 4).map(gem => int(gem, 'gem ID')),
		});
	}
	if (seenSlots.size !== ADDON_WOW_SLOTS.length) throw new Error('All 17 equipment slots, including empty slots, are required. Export the complete character again.');
	if (!items.some(item => item.id)) throw new Error('No equipped items found.');
	const talentProfile = record(profile.talents, 'talents');
	int(talentProfile.activeGroup, 'active talent group', 1, 2);
	const trees = list(talentProfile.trees, 'talent trees', 3);
	if (trees.length !== 3) throw new Error('All three active talent trees are required.');
	let totalPoints = 0;
	const talentsString = classTalentsConfig[charClass].map((config, treeIndex) => {
		const tree = record(trees[treeIndex], 'talent tree');
		const provided = list(tree.talents, 'talents in tree', 40);
		if (provided.length !== config.talents.length) throw new Error(`Incomplete talent tree ${treeIndex + 1}; export again after opening Talents in game.`);
		const ranks = new Map<string, number>();
		for (const raw of provided) {
			const talent = record(raw, 'talent');
			const row = int(talent.tier, 'talent tier', 1, 11) - 1;
			const col = int(talent.column, 'talent column', 1, 4) - 1;
			const key = `${row}:${col}`;
			const known = config.talents.find(t => t.location.rowIdx === row && t.location.colIdx === col);
			if (!known || ranks.has(key)) throw new Error('Unknown or duplicate talent position.');
			ranks.set(key, int(talent.rank, 'talent rank', 0, known.maxPoints));
		}
		const sum = [...ranks.values()].reduce((a, b) => a + b, 0);
		if (sum !== int(tree.points, 'talent tree points', 0, 71)) throw new Error('Talent ranks do not match the tree point total.');
		totalPoints += sum;
		return config.talents.map(t => String(ranks.get(`${t.location.rowIdx}:${t.location.colIdx}`))).join('').replace(/0+$/, '');
	}).join('-');
	if (totalPoints > 71) throw new Error('More than 71 talent points were exported.');
	if (totalPoints < 71) warnings.push(`${71 - totalPoints} talent points are unspent.`);
	const major: number[] = [], minor: number[] = [];
	const glyphSockets = new Set<number>();
	for (const raw of list(profile.glyphs, 'glyphs', 6)) {
		const glyph = record(raw, 'glyph');
		const socket = int(glyph.socket, 'glyph socket', 1, 6);
		if (glyphSockets.has(socket)) throw new Error('Duplicate glyph socket.');
		glyphSockets.add(socket);
		const type = int(glyph.type, 'glyph type', 1, 2);
		const spellId = int(glyph.spellId, 'glyph spell ID');
		if (!spellId) continue;
		const itemId = glyphSpellToItemId(spellId);
		const known = type === 1 ? classGlyphsConfig[charClass].majorGlyphs : classGlyphsConfig[charClass].minorGlyphs;
		if (!itemId || !known[itemId]) throw new Error(`Unknown glyph spell ${spellId}; it was not silently omitted. Check the client export.`);
		const dest = type === 1 ? major : minor;
		if (dest.length >= 3 || dest.includes(itemId)) throw new Error('Too many or duplicate glyphs of one type.');
		dest.push(itemId);
	}
	const selectedProfessions: Profession[] = [];
	const seenProfessions = new Set<number>();
	for (const raw of list(profile.professions, 'professions', 2)) {
		const profession = record(raw, 'profession');
		const id = int(profession.id, 'profession skill ID', 1);
		const known = professions[id];
		if (!known || seenProfessions.has(id)) throw new Error('Unknown or duplicate profession skill ID.');
		seenProfessions.add(id);
		const rank = int(profession.rank, 'profession rank', 0, 450);
		const maxRank = int(profession.maxRank, 'maximum profession rank', 1, 450);
		if (rank > maxRank) throw new Error('Profession rank exceeds its maximum.');
		if (rank >= known.minRank) selectedProfessions.push(known.profession);
		else warnings.push(`${text(profession.name, 'profession name')} ${rank}: the simulator's endgame profession bonus is disabled.`);
	}
	return { profileKey: addonProfileKey(profile), identity, charClass, race, equipment: EquipmentSpec.create({ items }), talentsString,
		glyphs: Glyphs.create({ major1: major[0], major2: major[1], major3: major[2], minor1: minor[0], minor2: minor[1], minor3: minor[2] }),
		professions: selectedProfessions, warnings };
}

export function addonEquipment(equipment: EquipmentSpec): AddonEquipment[] {
	return ADDON_WOW_SLOTS.map((slot, i) => ({ slot, id: equipment.items[i]?.id || 0, enchant: equipment.items[i]?.enchant || 0, gems: [...(equipment.items[i]?.gems || [])] }));
}

export function assertAddonEquipmentAvailable(requested: EquipmentSpec, found: EquipmentSpec): void {
	requested.items.forEach((item, i) => {
		const actual = found.items[i];
		if (item.id !== (actual?.id || 0) || item.enchant !== (actual?.enchant || 0) || item.gems.some((gem, j) => gem !== (actual?.gems[j] || 0))) {
			throw new Error(`The simulator database cannot reproduce item/enchant/gems in WoW slot ${ADDON_WOW_SLOTS[i]}. Current settings were kept.`);
		}
	});
}

export function addonRequestMatches(request: RaidSimRequest, raid: Raid, encounter: Encounter, options: Partial<SimOptions>): boolean {
	return !!request.raid && !!request.encounter && !!request.simOptions && Raid.equals(request.raid, raid) && Encounter.equals(request.encounter, encounter)
		&& ['disableHostileBatching', 'batchPeriodMs', 'batchDriftMs', 'disableSpellQueueWindow', 'spellQueueWindowMs', 'pingMs'].every(key =>
			request.simOptions![key as keyof SimOptions] === options[key as keyof SimOptions]);
}

export function makeAddonResult(request: RaidSimRequest, result: RaidSimResult, identity: AddonIdentity, raidIndex: number) {
	if (!Number.isInteger(raidIndex) || raidIndex < 0 || raidIndex >= 40) throw new Error('Invalid selected player index.');
	const partyIndex = Math.floor(raidIndex / 5), playerIndex = raidIndex % 5;
	const player = request.raid?.parties[partyIndex]?.players[playerIndex];
	const healing = !!player?.spec.oneofKind && isHealingSpec(playerToSpec(player));
	const metric: AddonMetric = healing ? 'hps' : 'dps';
	const unitMetrics = result.raidMetrics?.parties[partyIndex]?.players[playerIndex];
	const metrics = unitMetrics?.[metric];
	const encounter = request.encounter;
	const iterations = request.simOptions?.iterations || 0;
	if (!player?.equipment || !encounter?.targets.length || !metrics || result.errorResult || !iterations || result.iterationsDone !== iterations) throw new Error('Run a complete simulation before exporting an addon result.');
	if (player.name !== identity.name || classes[identity.class] !== player.class) throw new Error('The completed simulation belongs to a different character. Import and simulate this character again.');
	if (encounter.targets.some(t => t.pvpMode)) throw new Error('Addon result export requires a PvE encounter.');
	encounter.targets.forEach(target => {
		int(target.level, 'target level', 1, 83);
		const armor = target.stats[Stat.StatArmor] || 0;
		if (!Number.isFinite(armor) || armor < 0) throw new Error('Invalid target armor.');
	});
	if (![metrics.avg, metrics.stdev, result.avgIterationDuration].every(Number.isFinite) || metrics.avg < 0 || metrics.stdev < 0 || result.avgIterationDuration <= 0) throw new Error(`Simulation did not return valid ${metric.toUpperCase()} metrics.`);
	const exportedMetrics: AddonResultMetrics = {
		metric, [metric]: metrics.avg, stdev: metrics.stdev, iterations, duration: result.avgIterationDuration,
		targetLevel: encounter.targets[0].level, targetArmor: encounter.targets[0].stats[Stat.StatArmor] || 0, targets: encounter.targets.length,
	};
	if (healing) {
		const healingEncounter = request.raid?.healingEncounter, raidHealing = result.healingEncounterMetrics;
		if (!healingEncounter?.events.some(e => !e.disabled && Number.isFinite(e.amount) && e.amount > 0)
			|| !raidHealing?.damageTaken || !Number.isFinite(raidHealing.damageTaken.avg) || raidHealing.damageTaken.avg <= 0) {
			throw new Error('Healing results require an active raid damage encounter. Configure incoming damage on the Encounter tab and run the complete simulation again.');
		}
		if (!raidHealing.deaths) throw new Error('Simulation did not return valid healing diagnostics.');
		const diagnostics: AddonHealingDiagnostics = {
			raidDeaths: raidHealing.deaths.avg, unhealedPerSecond: raidHealing.unhealedPerSecond,
			secondsBelow35: raidHealing.secondsBelow35, secondsOom: unitMetrics!.secondsOomAvg,
		};
		// HealingEncounterUnitMetrics.unitIndex is the raid index, whereas
		// UnitMetrics.unitIndex includes enemy units. Pets can share their owner's
		// raid index, so also match the healer role.
		const selectedHealer = raidHealing.units.find(unit => unit.unitIndex === raidIndex && unit.role === 'Healer');
		if (selectedHealer) diagnostics.playerDeaths = selectedHealer.deaths;
		if (!Object.values(diagnostics).every(n => Number.isFinite(n) && n >= 0)) throw new Error('Simulation did not return valid healing diagnostics.');
		if (unitMetrics?.rawHps) {
			const rawHps = unitMetrics.rawHps.avg;
			if (!Number.isFinite(rawHps) || rawHps < metrics.avg) throw new Error('Simulation did not return valid raw healing metrics.');
			diagnostics.rawHps = rawHps;
			diagnostics.overhealPercent = rawHps > 0 ? 100 * (rawHps - metrics.avg) / rawHps : 0;
		}
		exportedMetrics.healing = diagnostics;
	}
	return {
		format: 'onyxia-pve-result', version: 1, exportedAt: Math.floor(Date.now() / 1000), character: identity,
		result: exportedMetrics,
		equipment: addonEquipment(player.equipment),
		notes: [healing ? 'Modeled effective healing and absorbs per second, not measured combat-log HPS. Overhealing is excluded from effective HPS.' : 'Modeled PvE DPS, not measured combat-log DPS.',
			...(healing ? ['Healing rankings depend on incoming damage, assignments and the co-healer team. Review raid deaths, unhealed damage, overhealing and mana alongside HPS. Deaths count modeled would-die events; units continue at one health.'] : []),
			'Gear, talents, rotation, buffs, debuffs and consumables are those used in this completed web simulation.', 'Original simulator/backport: Poli93. Simulation framework: the WoWSims team.'],
		source: { project: 'Poli93/wotlkpvpsim', url: 'https://github.com/Poli93/wotlkpvpsim' },
	};
}

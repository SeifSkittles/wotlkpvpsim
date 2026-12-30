import { Faction, HandType, ItemSlot, ItemType, Profession, Spec } from './proto/common';
import { UIItem, UIItem_FactionRestriction } from './proto/ui';
import type { Database } from './proto_utils/database';
import { EquippedItem } from './proto_utils/equipped_item';
import { Gear, MAX_JC_GEMS } from './proto_utils/gear';
import { slotNames } from './proto_utils/names';
import { canEquipEnchant, canEquipItem, enchantAppliesToItem, getEligibleItemSlots, validWeaponCombo } from './proto_utils/utils';

export interface AddonUpgradeCandidate {
	label: string;
	gear: Gear;
	kind: 'gear' | 'enchant';
	source?: string;
}

function factionAllows(item: UIItem, faction: Faction): boolean {
	return item.factionRestriction === UIItem_FactionRestriction.UNSPECIFIED
		|| item.factionRestriction === UIItem_FactionRestriction.BOTH
		|| item.factionRestriction === UIItem_FactionRestriction.ALLIANCE_ONLY && faction === Faction.Alliance
		|| item.factionRestriction === UIItem_FactionRestriction.HORDE_ONLY && faction === Faction.Horde;
}

function safeText(value: string, maximum: number): string {
	return value.replace(/[\x00-\x1f]/g, ' ').slice(0, maximum);
}

function acquisition(item: UIItem, db: Database): string {
	const sources = item.sources.slice(0, 2).flatMap(entry => {
		const source = entry.source;
		if (source.oneofKind === 'drop') {
			const drop = source.drop;
			return [`Drop: ${db.getNpc(drop.npcId)?.name || drop.otherName || `NPC ${drop.npcId}`} / ${db.getZone(drop.zoneId)?.name || `zone ${drop.zoneId}`}${drop.category ? ` / ${drop.category}` : ''}`];
		}
		if (source.oneofKind === 'crafted') return [`Crafted recipe spell ${source.crafted.spellId}`];
		if (source.oneofKind === 'quest') return [`Quest: ${source.quest.name || source.quest.id}`];
		if (source.oneofKind === 'soldBy') return [`Vendor: ${source.soldBy.npcName || `NPC ${source.soldBy.npcId}`}`];
		if (source.oneofKind === 'rep') return [`Reputation faction ${source.rep.repFactionId}, rank ${source.rep.repLevel}`];
		return [];
	});
	return `${sources.length ? safeText(sources.join('; '), 350) + '. ' : ''}Simulator database; check Warmane availability. Existing gems/enchant transferred where compatible; new empty sockets are not filled.`;
}

function oneSlotOnly(before: Gear, after: Gear, slot: ItemSlot): boolean {
	return before.getItemSlots().every(other => {
		if (other === slot) return true;
		const left = before.getEquippedItem(other), right = after.getEquippedItem(other);
		return left ? !!right && left.equals(right) : right === null;
	});
}

function safeGear(gear: Gear, professions: Profession[]): boolean {
	const blacksmith = professions.includes(Profession.Blacksmithing);
	if (gear.getFailedProfessionRequirements(professions).length || gear.getJCGems(blacksmith).length > MAX_JC_GEMS) return false;
	const uniqueItems = new Set<number>(), uniqueGems = new Set<number>();
	const itemNames = new Map<string, number>(), uniqueNames = new Set<string>();
	for (const item of gear.asArray()) {
		if (item?.item.unique) { if (uniqueItems.has(item.id)) return false; uniqueItems.add(item.id); }
		const name = item?.item.name.trim().toLocaleLowerCase('en-US');
		if (name) {
			itemNames.set(name, (itemNames.get(name) || 0) + 1);
			if (item!.item.unique) uniqueNames.add(name);
		}
	}
	// The database lacks explicit unique-equip group IDs. Normal/heroic
	// versions often have different item IDs but share a unique item name.
	// Conservatively avoid suggesting those pairs rather than equipping both.
	if ([...uniqueNames].some(name => itemNames.get(name)! > 1)) return false;
	for (const gem of gear.getAllGems(blacksmith)) {
		if (gem.unique) { if (uniqueGems.has(gem.id)) return false; uniqueGems.add(gem.id); }
	}
	// The engine ignores unavailable profession sockets. Do not compare a set
	// whose serialized gems would differ from the actual simulated equipment.
	if (gear.asArray().some(item => item && item.gems.slice(item.numSockets(blacksmith)).some(gem => gem !== null))) return false;
	try { return !gear.hasInactiveMetaGem(blacksmith); } catch { return false; }
}

/**
 * Returns all compatible alternatives for one slot, without ranking them or
 * estimating DPS. The caller screens actual complete simulation requests.
 */
export function buildAddonUpgradeCandidates(
	gear: Gear, spec: Spec, slot: ItemSlot, kind: 'gear' | 'enchant', db: Database,
	professions: Profession[], phase: number, faction: Faction,
): AddonUpgradeCandidate[] {
	if (!gear.getItemSlots().includes(slot) || !Number.isInteger(phase) || phase < 1 || phase > 5 || !safeGear(gear, professions)) return [];
	const current = gear.getEquippedItem(slot), label = slotNames.get(slot) || `Slot ${slot}`;
	const candidates: AddonUpgradeCandidate[] = [], seen = new Set<number>();
	const dualTwoHand = spec === Spec.SpecWarrior
		&& gear.getEquippedItem(ItemSlot.ItemSlotMainHand)?.item.handType === HandType.HandTypeTwoHand
		&& gear.getEquippedItem(ItemSlot.ItemSlotOffHand)?.item.handType === HandType.HandTypeTwoHand;
	const add = (next: EquippedItem, candidateLabel: string, source: string) => {
		const result = gear.withEquippedItem(slot, next, dualTwoHand);
		if (!oneSlotOnly(gear, result, slot) || result.equals(gear) || !safeGear(result, professions)
			|| !validWeaponCombo(result.getEquippedItem(ItemSlot.ItemSlotMainHand)?.item, result.getEquippedItem(ItemSlot.ItemSlotOffHand)?.item, dualTwoHand)) return;
		candidates.push({ label: safeText(candidateLabel, 200), gear: result, kind, source });
	};
	if (kind === 'enchant') {
		if (!current) return [];
		for (const enchant of db.getEnchants(slot)) {
			if (enchant.effectId <= 0 || enchant.effectId === current.enchant?.effectId || seen.has(enchant.effectId)
				|| enchant.phase > phase || !canEquipEnchant(enchant, spec) || !enchantAppliesToItem(enchant, current.item)
				|| enchant.requiredProfession !== Profession.ProfessionUnknown && !professions.includes(enchant.requiredProfession)) continue;
			seen.add(enchant.effectId);
			add(current.withEnchant(enchant), `${label}: ${enchant.name}`, 'Enchant from simulator database; check recipe, reputation, profession and Warmane availability.');
		}
		return candidates;
	}
	for (const item of db.getItems(slot)) {
		if (item.id <= 0 || item.id === current?.id || seen.has(item.id) || item.phase > phase || !factionAllows(item, faction)
			|| !getEligibleItemSlots(item).includes(slot) || !canEquipItem(item, spec, slot)
			|| item.requiredProfession !== Profession.ProfessionUnknown && !professions.includes(item.requiredProfession)) continue;
		// Keep the equipped weapon family and hand configuration, so these
		// comparisons do not silently need another rotation or weapon partner.
		if ([ItemType.ItemTypeWeapon, ItemType.ItemTypeRanged].includes(item.type)
			&& (!current || item.weaponType !== current.item.weaponType || item.handType !== current.item.handType
				|| item.rangedWeaponType !== current.item.rangedWeaponType)) continue;
		seen.add(item.id);
		add(current ? current.withItem(item) : new EquippedItem(item), `${label}: ${item.name} (ilvl ${item.ilvl})`, acquisition(item, db));
	}
	return candidates;
}

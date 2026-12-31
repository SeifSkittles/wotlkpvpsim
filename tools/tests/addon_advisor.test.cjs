const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
	stdin: { contents: `
		export * from './ui/core/addon_advisor.ts';
		export { Gear } from './ui/core/proto_utils/gear.ts';
		export { EquippedItem } from './ui/core/proto_utils/equipped_item.ts';
		export { GemColor, ItemSlot, ItemType, Profession, Spec, Stat } from './ui/core/proto/common.ts';
		export { UIGem, UIItem } from './ui/core/proto/ui.ts';
	`, resolveDir: root, loader: 'ts' },
	bundle: true, platform: 'node', format: 'cjs', tsconfig: path.join(__dirname, 'tsconfig.json'), external: ['bootstrap'], write: false,
});
const bundledModule = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, {
	module: bundledModule, exports: bundledModule.exports, require: name => name === 'bootstrap' ? {} : require(name),
	console, URL, TextEncoder, TextDecoder, window: { location: new URL('http://localhost:3333/wotlk/rogue/') },
});
const api = bundledModule.exports;
const rawDb = JSON.parse(fs.readFileSync(path.join(root, 'assets/database/db.json'), 'utf8'));
const gems = rawDb.gems.map(g => api.UIGem.fromJson(g));
const gem = id => gems.find(g => g.id === id);
const plain = value => JSON.parse(JSON.stringify(value));
const ids = gear => plain(gear.asSpec()).items.map(i => i.gems);
const item = (id, type, sockets, gemIds) => new api.EquippedItem(api.UIItem.create({
	id, type, gemSockets: sockets,
}), null, gemIds.map(id => id ? gem(id) : null));
const make = gear => new api.Gear(gear);
const red = api.GemColor.GemColorRed;
const yellow = api.GemColor.GemColorYellow;

test('ordinary gem strategies preserve meta, hybrids, hit/expertise, unique/JC gems and holes without mutating gear', () => {
	const gear = make({
		[api.ItemSlot.ItemSlotHead]: item(100, api.ItemType.ItemTypeHead, [api.GemColor.GemColorMeta, red], [41398, 49110]),
		[api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, yellow, red], [40112, 40153, 40118]),
		[api.ItemSlot.ItemSlotLegs]: item(102, api.ItemType.ItemTypeLegs, [red, yellow, red], [42143, 40125, 0]),
		[api.ItemSlot.ItemSlotFeet]: item(103, api.ItemType.ItemTypeFeet, [red, yellow], [40114, 40128]),
	});
	assert.equal(gear.hasActiveMetaGem(false), true);
	const before = ids(gear);
	const candidates = api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, false, 5);
	assert.equal(candidates.length, 4);
	for (const candidate of candidates) {
		const actual = ids(candidate.gear);
		assert.deepEqual(actual[api.ItemSlot.ItemSlotHead], before[api.ItemSlot.ItemSlotHead]);
		assert.equal(actual[api.ItemSlot.ItemSlotChest][1], 40153);
		assert.equal(actual[api.ItemSlot.ItemSlotChest][2], 40118);
		assert.deepEqual(actual[api.ItemSlot.ItemSlotLegs], before[api.ItemSlot.ItemSlotLegs]);
		assert.equal(candidate.gear.hasActiveMetaGem(false), true);
		assert.equal(candidate.gear.getJCGems(false).length, 1);
		assert.equal(candidate.gear.getEquippedItem(api.ItemSlot.ItemSlotFeet).id, 103);
	}
	assert.deepEqual(ids(gear), before);
	const arp = candidates.find(c => /Fractured/.test(c.label));
	assert.equal(ids(arp.gear)[api.ItemSlot.ItemSlotChest][0], 40117);
	assert.deepEqual(ids(arp.gear)[api.ItemSlot.ItemSlotFeet], [40117, 40117]);
});

test('inactive or unsupported meta, no eligible gems and unsupported specs do not produce advice', () => {
	const inactive = make({ [api.ItemSlot.ItemSlotHead]: item(100, api.ItemType.ItemTypeHead, [api.GemColor.GemColorMeta, red], [41398, 40112]) });
	assert.equal(api.buildAddonGemCandidates(inactive, api.Spec.SpecRogue, gems, false).length, 0);
	const unsupportedMeta = new api.EquippedItem(api.UIItem.create({ id: 100, type: api.ItemType.ItemTypeHead, gemSockets: [api.GemColor.GemColorMeta, red] }), null,
		[api.UIGem.create({ id: 999999, color: api.GemColor.GemColorMeta }), gem(40112)]);
	assert.equal(api.buildAddonGemCandidates(make({ 0: unsupportedMeta }), api.Spec.SpecRogue, gems, false).length, 0);
	const noEligible = make({ [api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, yellow], [40118, 40125]) });
	assert.equal(api.buildAddonGemCandidates(noEligible, api.Spec.SpecRogue, gems, false).length, 0);
	const gear = make({ [api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red], [40112]) });
	for (const spec of [api.Spec.SpecProtectionWarrior, api.Spec.SpecFeralTankDruid, api.Spec.SpecRestorationDruid, api.Spec.SpecHolyPaladin]) {
		assert.equal(api.buildAddonGemCandidates(gear, spec, gems, false).length, 0);
	}
});

test('each healer compares throughput and appropriate regeneration cuts using actual gem stats', () => {
	const blue = api.GemColor.GemColorBlue;
	const gear = make({ [api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, yellow, blue], [40113, 40123, 40120]) });
	const before = ids(gear);
	const cases = [
		[api.Spec.SpecHolyPaladin, [40113, 40128, 40123, 40121]],
		[api.Spec.SpecRestorationDruid, [40113, 40128, 40123, 40120, 40121]],
		[api.Spec.SpecRestorationShaman, [40113, 40128, 40123, 40121]],
		[api.Spec.SpecHealingPriest, [40113, 40128, 40123, 40120, 40121]],
	];
	assert.equal(gem(40123).stats[api.Stat.StatIntellect], 20);
	assert.equal(gem(40120).stats[api.Stat.StatSpirit], 20);
	assert.equal(gem(40121).stats[api.Stat.StatMP5], 10);
	for (const [spec, expected] of cases) {
		const candidates = api.buildAddonGemCandidates(gear, spec, gems, false, 3);
		assert.deepEqual(Array.from(candidates, c => ids(c.gear)[api.ItemSlot.ItemSlotChest][0]).sort((a,b) => a-b), expected.sort((a,b) => a-b));
		for (const candidate of candidates) {
			const changed = ids(candidate.gear)[api.ItemSlot.ItemSlotChest];
			assert.ok(changed.every(id => id === changed[0]));
			assert.match(candidate.label, /eligible healing gems/);
		}
		assert.equal(api.buildAddonGemCandidates(gear, spec, gems, false, 2).length, 0, 'epic cuts obey the selected content phase');
	}
	assert.deepEqual(ids(gear), before);
});

test('healer strategies preserve hybrids, profession gems, empty sockets and meta requirements', () => {
	const gear = make({
		[api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, yellow, api.GemColor.GemColorBlue], [40113, 40123, 40121]),
		[api.ItemSlot.ItemSlotLegs]: item(102, api.ItemType.ItemTypeLegs, [red, yellow, red], [49110, 42148, 0]),
	});
	const candidates = api.buildAddonGemCandidates(gear, api.Spec.SpecHealingPriest, gems, false);
	assert.ok(candidates.length > 0);
	for (const candidate of candidates) assert.deepEqual(ids(candidate.gear)[api.ItemSlot.ItemSlotLegs], [49110, 42148, 0]);
	const redMeta = make({
		[api.ItemSlot.ItemSlotHead]: item(100, api.ItemType.ItemTypeHead, [api.GemColor.GemColorMeta], [41333]),
		[api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, red, red], [40113, 40113, 40113]),
	});
	assert.equal(redMeta.hasActiveMetaGem(false), true);
	assert.equal(api.buildAddonGemCandidates(redMeta, api.Spec.SpecHolyPaladin, gems, false).length, 0,
		'other cuts would deactivate the meta and identical spell-power gear is not advice');
});

test('candidate strategies cannot deactivate a color-dependent meta', () => {
	// This meta needs three red gems; changing the three ordinary reds to haste is invalid.
	const gear = make({
		[api.ItemSlot.ItemSlotHead]: item(100, api.ItemType.ItemTypeHead, [api.GemColor.GemColorMeta], [41333]),
		[api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red, red, red], [40112, 40112, 40112]),
	});
	assert.equal(gear.hasActiveMetaGem(false), true);
	const candidates = api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, false);
	assert.ok(candidates.length > 0);
	assert.ok(candidates.every(c => c.gear.hasActiveMetaGem(false)));
	assert.ok(candidates.every(c => !/Quick/.test(c.label)));
});

test('does not alter unavailable blacksmith sockets or introduce profession-limited gems', () => {
	const gear = make({ [api.ItemSlot.ItemSlotWrist]: item(104, api.ItemType.ItemTypeWrist, [red], [40112, 40112]) });
	const noBS = api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, false);
	assert.ok(noBS.length > 0);
	for (const candidate of noBS) assert.equal(ids(candidate.gear)[api.ItemSlot.ItemSlotWrist][1], 40112);
	const bs = api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, true);
	assert.ok(bs.some(c => ids(c.gear)[api.ItemSlot.ItemSlotWrist][1] === 40117));
	const tooManyJC = make({
		[api.ItemSlot.ItemSlotChest]: item(105, api.ItemType.ItemTypeChest, [red, red, red], [42143, 42143, 42143]),
		[api.ItemSlot.ItemSlotFeet]: item(106, api.ItemType.ItemTypeFeet, [red, red], [42143, 40112]),
	});
	assert.equal(api.buildAddonGemCandidates(tooManyJC, api.Spec.SpecRogue, gems, false).length, 0);
});

test('phase, database availability, current setups and specialization restrict candidates', () => {
	const gear = make({ [api.ItemSlot.ItemSlotChest]: item(101, api.ItemType.ItemTypeChest, [red], [40112]) });
	assert.equal(api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, false, 2).length, 0);
	assert.equal(api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, [], false).length, 0);
	const rogue = api.buildAddonGemCandidates(gear, api.Spec.SpecRogue, gems, false);
	assert.equal(rogue.length, 3);
	assert.ok(rogue.every(c => !c.gear.equals(gear)));
	const caster = api.buildAddonGemCandidates(gear, api.Spec.SpecBalanceDruid, gems, false);
	assert.equal(caster.length, 2);
	assert.ok(caster.every(c => /Runed|Quick/.test(c.label)));
	const feral = api.buildAddonGemCandidates(gear, api.Spec.SpecFeralDruid, gems, false);
	assert.ok(feral.every(c => /Bold|Fractured/.test(c.label)));
});

test('independent Monte Carlo margin uses sample standard deviations and rejects invalid samples', () => {
	const baseline = { stdev: 100, iterations: 10000 }, candidate = { stdev: 200, iterations: 10000 };
	assert.equal(api.addonComparisonMargin95(baseline, candidate), 1.96 * Math.sqrt(5));
	assert.equal(api.addonComparisonMargin95({ ...baseline, iterations: 40000 }, { ...candidate, iterations: 40000 }), 1.96 * Math.sqrt(5) / 2);
	for (const sample of [{ stdev: Infinity, iterations: 100 }, { stdev: -1, iterations: 100 }, { stdev: 1, iterations: 1 }, { stdev: 1, iterations: 2.5 }]) {
		assert.throws(() => api.addonComparisonMargin95(sample, candidate));
	}
});

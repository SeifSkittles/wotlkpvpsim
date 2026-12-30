const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
	stdin: { contents: `
		export * from './ui/core/addon_bridge.ts';
		export { classTalentsConfig } from './ui/core/talents/factory.ts';
		export { Encounter as EncounterModel } from './ui/core/encounter.ts';
		export { Class, Encounter, EquipmentSpec, ItemSpec, Stat, Profession } from './ui/core/proto/common.ts';
		export { Raid, Player, Party, RaidSimRequest, RaidSimResult, RaidMetrics, PartyMetrics, UnitMetrics, DistributionMetrics, SimOptions } from './ui/core/proto/api.ts';
		export { TypedEvent } from './ui/core/typed_event.ts';
	`, resolveDir: root, loader: 'ts' },
	bundle: true, platform: 'node', format: 'cjs', jsx: 'transform', tsconfig: path.join(__dirname, 'tsconfig.json'), external: ['bootstrap'], write: false,
});
const bundledModule = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, {
	module: bundledModule, exports: bundledModule.exports, require: name => name === 'bootstrap' ? {} : require(name),
	console, URL, TextEncoder, TextDecoder, window: { location: new URL('http://localhost:3333/wotlk/rogue/') },
});
const api = bundledModule.exports;
const plain = value => JSON.parse(JSON.stringify(value));
const glyphMap = spell => ({ 56801: 42969, 56821: 42972, 63252: 45762 }[spell] || 0);

function profile() {
	const strings = ['00532000514', '0252051000035015223100501251', ''];
	return {
		format: 'onyxia-pve-character', version: 1, client: { version: '3.3.5', build: '12340', interface: 30300 },
		character: { name: 'Shadowscall', realm: 'Onyxia', level: 80, class: 'ROGUE', race: 'Orc', faction: 'Horde' },
		equipment: [
			{ slot: 1, id: 47688, enchant: 3817, gems: [41398, 49110, 0, 0] },
			{ slot: 15, id: 47257, enchant: 3605, gems: [] },
			{ slot: 16, id: 51916, enchant: 3789, gems: [40112, 0, 0, 0] },
			{ slot: 17, id: 47266, enchant: 3789, gems: [] },
		].concat(api.ADDON_WOW_SLOTS.filter(slot => ![1, 15, 16, 17].includes(slot)).map(slot => ({ slot, id: 0, enchant: 0, gems: [] }))),
		talents: { activeGroup: 1, trees: api.classTalentsConfig[api.Class.ClassRogue].map((tree, ti) => ({
			name: tree.name, points: [...strings[ti]].reduce((sum, n) => sum + Number(n), 0),
			// Deliberately reverse API order; coordinates, not indexes, carry identity.
			talents: tree.talents.map((t, i) => ({ tier: t.location.rowIdx + 1, column: t.location.colIdx + 1, rank: Number(strings[ti][i] || 0) })).reverse(),
		})) },
		glyphs: [{ socket: 1, type: 1, spellId: 56801 }, { socket: 3, type: 1, spellId: 63252 }, { socket: 5, type: 1, spellId: 56821 }],
		professions: [{ id: 202, name: 'Ingenieurskunst', rank: 409, maxRank: 450 }, { id: 755, name: 'Juwelenschleifen', rank: 72, maxRank: 150 }],
		warnings: [],
	};
}
const parse = p => api.parseAddonCharacter(JSON.stringify(p), glyphMap);

test('legacy character export maps API slots, talent coordinates, glyph spells and localized professions', () => {
	const parsed = parse(profile());
	assert.equal(parsed.charClass, api.Class.ClassRogue);
	assert.equal(parsed.equipment.items.length, 17);
	assert.equal(parsed.equipment.items[3].id, 47257);
	assert.equal(parsed.equipment.items[14].id, 51916);
	assert.equal(parsed.equipment.items[15].id, 47266);
	assert.equal(parsed.talentsString, '00532000514-0252051000035015223100501251-');
	assert.deepEqual(plain(parsed.glyphs), { major1: 42969, major2: 45762, major3: 42972, minor1: 0, minor2: 0, minor3: 0 });
	assert.deepEqual(plain(parsed.professions), [api.Profession.Engineering]);
	assert.match(parsed.warnings.join(' '), /72.*disabled/);
});

test('rejects incompatible, truncated and ambiguous data rather than importing a guessed build', () => {
	for (const mutate of [
		p => p.client.interface = 30400,
		p => p.character.level = 79,
		p => p.equipment.push(p.equipment[0]),
		p => p.talents.trees[0].talents.pop(),
		p => p.talents.trees[0].points = 1,
		p => p.glyphs[0].spellId = 999999,
		p => p.professions[0].id = 99999,
		p => p.equipment[0].gems[0] = -1,
	]) {
		const p = profile(); mutate(p); assert.throws(() => parse(p));
	}
	assert.throws(() => api.parseAddonCharacter('x'.repeat(256001), glyphMap), /too large/);
});

test('unknown database equipment, enchants and gem holes cannot disappear silently', () => {
	const wanted = parse(profile()).equipment;
	const found = api.EquipmentSpec.clone(wanted);
	assert.doesNotThrow(() => api.assertAddonEquipmentAvailable(wanted, found));
	found.items[14].gems[0] = 0;
	assert.throws(() => api.assertAddonEquipmentAvailable(wanted, found), /slot 16/);
});

test('PvE preset resets a stale health-limited PvP target without changing model defaults on construction', () => {
	const encounter = new api.EncounterModel({});
	assert.equal(encounter.getDuration(), 180);
	encounter.applyOnyxiaPvpPreset(api.TypedEvent.nextEventID());
	encounter.applyWarmanePvePreset(api.TypedEvent.nextEventID());
	assert.equal(encounter.getDuration(), 300);
	assert.equal(encounter.getDurationVariation(), 0);
	assert.equal(encounter.getUseHealth(), false);
	assert.equal(encounter.hasHealthLimit(), false);
	assert.equal(encounter.targets.length, 1);
	const target = encounter.primaryTarget;
	assert.equal(target.level, 83);
	assert.equal(target.pvpMode, false);
	assert.equal(target.stats[api.Stat.StatArmor], 10643);
	assert.equal(target.stats[api.Stat.StatResilience], 0);
	assert.equal(target.stats[api.Stat.StatHealth], 0);
	assert.equal(target.tankIndex, -1);
	assert.equal(target.swingSpeed, 0);
	assert.equal(target.minBaseDamage, 0);
});

function simulation() {
	const parsed = parse(profile());
	const raid = api.Raid.create({ parties: [api.Party.create({ players: [api.Player.create({ name: 'Shadowscall', class: api.Class.ClassRogue, equipment: parsed.equipment, talentsString: parsed.talentsString })] })] });
	const encounter = api.Encounter.create({ duration: 300, targets: [api.EncounterModel.warmanePveTargetProto()] });
	const options = api.SimOptions.create({ iterations: 10000, randomSeed: 20261229n, pingMs: 50 });
	const request = api.RaidSimRequest.create({ raid, encounter, simOptions: options });
	const dps = api.DistributionMetrics.create({ avg: 9877.6, stdev: 229 });
	const result = api.RaidSimResult.create({ iterationsDone: 10000, avgIterationDuration: 300, raidMetrics: api.RaidMetrics.create({ parties: [api.PartyMetrics.create({ players: [api.UnitMetrics.create({ dps })] })] }) });
	return { request, result, parsed };
}

test('completed result export contains actual DPS, iteration count, equipment and attribution', () => {
	const { request, result, parsed } = simulation();
	const output = api.makeAddonResult(request, result, parsed.identity, 0);
	assert.equal(output.format, 'onyxia-pve-result');
	assert.equal(output.result.dps, 9877.6);
	assert.equal(output.result.iterations, 10000);
	assert.equal(output.result.duration, 300);
	assert.equal(output.equipment.find(i => i.slot === 16).id, 51916);
	assert.equal(output.source.project, 'Poli93/wotlkpvpsim');
	assert.equal(output.character.realm, 'Onyxia');
});

test('result export refuses incomplete or PvP runs and detects settings changed since the run', () => {
	const { request, result, parsed } = simulation();
	assert.equal(api.addonRequestMatches(request, request.raid, request.encounter, request.simOptions), true);
	const changed = api.Raid.clone(request.raid);
	changed.parties[0].players[0].equipment.items[14].gems[0] = 40117;
	assert.equal(api.addonRequestMatches(request, changed, request.encounter, request.simOptions), false);
	assert.equal(api.addonRequestMatches(request, request.raid, request.encounter, { ...request.simOptions, pingMs: 200 }), false);
	result.iterationsDone = 100;
	assert.throws(() => api.makeAddonResult(request, result, parsed.identity, 0), /complete simulation/);
	result.iterationsDone = 10000;
	request.encounter.targets[0].pvpMode = true;
	assert.throws(() => api.makeAddonResult(request, result, parsed.identity, 0), /PvE/);
});

test('portable build keys are stable across API order and invalidate every captured build component', () => {
	const p = profile(), key = parse(p).profileKey;
	const reordered = structuredClone(p);
	reordered.equipment.reverse(); reordered.professions.reverse(); reordered.glyphs.reverse();
	reordered.talents.trees.forEach(t => t.talents.reverse());
	assert.equal(parse(reordered).profileKey, key);
	assert.equal(key, api.addonProfileKey(p));
	for (const mutate of [p => p.character.race = 'Troll', p => p.equipment[0].gems[1] = 40112,
		p => p.talents.trees[0].talents[0].rank++, p => p.glyphs[0].spellId++, p => p.professions[0].rank++]) {
		const changed = structuredClone(p); mutate(changed); assert.notEqual(api.addonProfileKey(changed), key);
	}
	const fixture = JSON.parse(require('node:fs').readFileSync(path.join(root, 'addon/tests/fixtures/rogue-profile.json'), 'utf8'));
	assert.equal(api.addonProfileKey(fixture), require('node:fs').readFileSync(path.join(root, 'addon/tests/fixtures/rogue-profile-key.txt'), 'utf8').trim());
});

test('build matching binds full imported gear, race, glyphs, talents and eligible profession bonuses', () => {
	const imported = parse(profile());
	const player = api.Player.create({ name: imported.identity.name, class: imported.charClass, race: imported.race,
		equipment: imported.equipment, talentsString: imported.talentsString, glyphs: imported.glyphs, profession1: imported.professions[0] });
	assert.equal(api.addonBuildMatches(imported, player), true);
	for (const mutate of [p => p.race++, p => p.glyphs.major1++, p => p.talentsString += '1', p => p.profession2 = api.Profession.Jewelcrafting, p => p.equipment.items[0].gems[0]++]) {
		const changed = api.Player.clone(player); mutate(changed); assert.equal(api.addonBuildMatches(imported, changed), false);
	}
});

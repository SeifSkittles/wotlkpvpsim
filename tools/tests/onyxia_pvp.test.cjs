const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

// Test the real frontend model and generated protobuf serializers. The model's
// metadata dependency also imports URL helpers; no DOM or workers are needed.
const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
	stdin: {
		contents: `
			export { Encounter } from './ui/core/encounter.ts';
			export { Encounter as EncounterProto, Target, PresetEncounter, PresetTarget, MobType, Stat } from './ui/core/proto/common.ts';
			export { TypedEvent } from './ui/core/typed_event.ts';
		`,
		resolveDir: root,
		loader: 'ts',
	},
	bundle: true,
	platform: 'node',
	format: 'cjs',
	jsx: 'transform',
	tsconfig: path.join(__dirname, 'tsconfig.json'),
	external: ['bootstrap'],
	write: false,
});
const bundledModule = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, {
	module: bundledModule,
	exports: bundledModule.exports,
	require: name => name === 'bootstrap' ? {} : require(name),
	console,
	URL,
	TextEncoder,
	TextDecoder,
	window: { location: new URL('http://localhost:3333/wotlk/rogue/') },
});
const { Encounter, EncounterProto, Target, PresetEncounter, PresetTarget, MobType, Stat, TypedEvent } = bundledModule.exports;

test('Onyxia remains an explicit choice and does not replace existing settings', () => {
	const encounter = new Encounter({});
	assert.equal(encounter.primaryTarget.level, 83);
	assert.equal(encounter.primaryTarget.pvpMode, false);
	assert.equal(encounter.getDuration(), 180);
	encounter.targets[0].stats[Stat.StatArmor] = 17000;
	encounter.setDuration(TypedEvent.nextEventID(), 125);
	assert.equal(encounter.primaryTarget.stats[Stat.StatArmor], 17000);
	assert.equal(encounter.getDuration(), 125);
});

test('Onyxia preset creates a player opponent with no inherited raid boss attacks', () => {
	const encounter = new Encounter({});
	encounter.targets.push(Encounter.defaultTargetProto());
	encounter.applyOnyxiaPvpPreset(TypedEvent.nextEventID());
	assert.equal(encounter.targets.length, 1);
	const target = encounter.primaryTarget;
	assert.equal(target.level, 80);
	assert.equal(target.mobType, MobType.MobTypeHumanoid);
	assert.equal(target.pvpMode, true);
	assert.equal(target.id, 0);
	assert.equal(target.tankIndex, -1);
	assert.equal(target.swingSpeed, 0);
	assert.equal(target.minBaseDamage, 0);
	assert.equal(target.suppressDodge, false);
	assert.equal(target.parryHaste, false);
	assert.equal(target.stats[Stat.StatHealth], 30000);
	assert.equal(target.stats[Stat.StatArmor], 10000);
	assert.equal(target.stats[Stat.StatResilience], 1000);
	assert.equal(encounter.getDuration(), 60);
	assert.equal(encounter.getDurationVariation(), 0);
	assert.equal(encounter.getUseHealth(), true);
	assert.equal(encounter.hasHealthLimit(), true);
});

test('opponent values remain independent between presets and defensive target copies', () => {
	const first = Encounter.onyxiaPvpTargetProto();
	const second = Encounter.onyxiaPvpTargetProto();
	first.stats[Stat.StatArmor] = 22222;
	assert.equal(second.stats[Stat.StatArmor], 10000);
	const encounter = new Encounter({});
	encounter.applyOnyxiaPvpPreset(TypedEvent.nextEventID());
	const copy = encounter.primaryTarget;
	copy.stats[Stat.StatResilience] = 0;
	assert.equal(encounter.primaryTarget.stats[Stat.StatResilience], 1000);
});

test('edited opponent and duration survive a protobuf save and reload', () => {
	const encounter = new Encounter({});
	encounter.applyOnyxiaPvpPreset(TypedEvent.nextEventID());
	encounter.targets[0].stats[Stat.StatHealth] = 42000;
	encounter.targets[0].stats[Stat.StatArmor] = 18000;
	encounter.targets[0].stats[Stat.StatResilience] = 1234;
	encounter.setDuration(TypedEvent.nextEventID(), 45);
	encounter.setUseHealth(TypedEvent.nextEventID(), false);
	const saved = EncounterProto.fromBinary(EncounterProto.toBinary(encounter.toProto()));
	const restored = new Encounter({});
	restored.fromProto(TypedEvent.nextEventID(), saved);
	assert.equal(restored.primaryTarget.stats[Stat.StatHealth], 42000);
	assert.equal(restored.primaryTarget.stats[Stat.StatArmor], 18000);
	assert.equal(restored.primaryTarget.stats[Stat.StatResilience], 1234);
	assert.equal(restored.primaryTarget.pvpMode, true);
	assert.equal(restored.primaryTarget.name, 'Onyxia PvP opponent (example)');
	assert.equal(restored.getDuration(), 45);
	assert.equal(restored.getUseHealth(), false);
	assert.equal(restored.hasHealthLimit(), false);
});

test('Onyxia preset clears a previous timed boss restoration state', () => {
	const encounter = new Encounter({});
	encounter.setDuration(TypedEvent.nextEventID(), 123);
	encounter.applyPreset(TypedEvent.nextEventID(), PresetEncounter.create({
		duration: 900,
		noExecutePhase: true,
		targets: [PresetTarget.create({ target: Target.create({ level: 83 }) })],
	}));
	encounter.applyOnyxiaPvpPreset(TypedEvent.nextEventID());
	encounter.applyPreset(TypedEvent.nextEventID(), PresetEncounter.create({
		targets: [PresetTarget.create({ target: Encounter.defaultTargetProto() })],
	}));
	assert.equal(encounter.getDuration(), 60);
	assert.equal(encounter.getExecuteProportion20(), 0.2);
	assert.equal(encounter.getExecuteProportion25(), 0.25);
	assert.equal(encounter.getExecuteProportion35(), 0.35);
});

test('preset notifications observe one complete encounter update', () => {
	const encounter = new Encounter({});
	let events = 0;
	encounter.changeEmitter.on(() => {
		events++;
		assert.equal(encounter.primaryTarget.pvpMode, true);
		assert.equal(encounter.getDuration(), 60);
		assert.equal(encounter.getUseHealth(), true);
	});
	encounter.applyOnyxiaPvpPreset(TypedEvent.nextEventID());
	assert.equal(events, 1);
});

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
	stdin: { contents: `export { addonAdvicePresentation } from './ui/core/components/addon_advisor_action.ts';`, resolveDir: root, loader: 'ts' },
	bundle: true, platform: 'node', format: 'cjs', tsconfig: path.join(__dirname, 'tsconfig.json'), external: ['bootstrap'], write: false,
});
const mod = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, {
	module: mod, exports: mod.exports, require: name => name === 'bootstrap' ? {} : require(name),
	console, URL, TextEncoder, TextDecoder, window: { location: new URL('http://localhost:3333/wotlk/holy_paladin/') },
});
const { addonAdvicePresentation } = mod.exports;
const plain = value => JSON.parse(JSON.stringify(value));
const diagnostics = { rawHps: 200, overhealPercent: 50, raidDeaths: 0.25, unhealedPerSecond: 12, secondsBelow35: 3, secondsOom: 2, playerDeaths: 0.05 };
const fixture = metric => ({
	character: { name: 'Healer Fixture' },
	result: { ...(metric ? { metric } : {}), [metric || 'dps']: 100, stdev: 10, iterations: 10000, ...(metric === 'hps' ? { healing: diagnostics, dps: 99999 } : {}) },
	advice: { comparisons: [
		{ ...(metric ? { metric } : {}), label: 'Higher', [metric || 'dps']: 120, stdev: 10, iterations: 10000, ...(metric === 'hps' ? { healing: { ...diagnostics, secondsOom: 4 }, dps: 1 } : {}) },
		{ ...(metric ? { metric } : {}), label: 'Lower', [metric || 'dps']: 80, stdev: 10, iterations: 10000 },
	] },
});

test('healing advice presents HPS, encounter caveats and per-candidate survival/mana instead of damage', () => {
	const display = addonAdvicePresentation(fixture('hps'));
	assert.match(display.baseline, /current gear 100\.0 HPS/);
	assert.doesNotMatch(display.baseline, /DPS|99999/);
	assert.match(display.caution, /selected damage pattern and healer team/);
	assert.match(display.caution, /higher HPS score alone does not establish better gear/);
	assert.match(display.healingSummary, /Raid would-die events 0\.25.*OOM 2\.0s.*overheal 50\.0%/);
	assert.match(display.healingSummary, /player would-die events 0\.05/);
	assert.deepEqual(plain(display.columns), ['Alternative', 'HPS', 'Change ± margin', 'Result', 'Healing diagnostics (mean)']);
	assert.equal(display.rows[0].cells[1], '120.0');
	assert.equal(display.rows[0].cells[3], 'Higher modeled HPS; review survival');
	assert.match(display.rows[0].cells[4], /OOM 4\.0s/);
	assert.equal(display.rows[1].cells[3], 'Likely lower HPS');
	assert.match(display.rows[1].cells[4], /diagnostics unavailable/);
});

test('explicit and legacy DPS advice retain DPS labels and comparison behavior', () => {
	for (const metric of [undefined, 'dps']) {
		const display = addonAdvicePresentation(fixture(metric));
		assert.match(display.baseline, /100\.0 DPS/);
		assert.equal(display.caution, undefined);
		assert.equal(display.healingSummary, undefined);
		assert.deepEqual(plain(display.columns), ['Alternative', 'DPS', 'Change ± margin', 'Result']);
		assert.equal(display.rows[0].cells[3], 'Possible improvement');
		assert.equal(display.rows[1].cells[3], 'Likely lower DPS');
	}
});

test('healing presentation rejects wrong or missing metric fields and never displays NaN percentages', () => {
	const wrong = fixture('hps'); wrong.advice.comparisons[0].metric = 'dps';
	assert.throws(() => addonAdvicePresentation(wrong), /different comparison metrics/);
	const missing = fixture('hps'); delete missing.advice.comparisons[0].hps;
	assert.throws(() => addonAdvicePresentation(missing), /HPS/);
	const zero = fixture('hps'); zero.result.hps = 0;
	const display = addonAdvicePresentation(zero);
	assert.match(display.rows[0].cells[2], /baseline is zero/);
	assert.doesNotMatch(display.rows[0].cells[2], /NaN|Infinity/);
});

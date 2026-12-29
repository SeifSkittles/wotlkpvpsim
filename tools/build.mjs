// Cross-platform build: npm ci && npm run build (Go 1.23.4+ on PATH).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const task = process.argv[2] || 'all';
if (!['all', 'ui', 'generate', 'test', 'test-all', 'test-ui', 'addon', 'test-addon'].includes(task)) {
	throw new Error(`Unknown build task: ${task}`);
}
const buildDir = path.join(root, '.build');
const binDir = path.join(buildDir, 'bin');
const output = path.join(root, 'dist', 'wotlk');
mkdirSync(binDir, { recursive: true });
process.env.PATH = [binDir, path.join(root, 'node_modules', '.bin'), path.dirname(process.execPath), process.env.PATH].join(path.delimiter);
const exeSuffix = process.platform === 'win32' ? '.exe' : '';

function run(command, args, extraEnv = {}) {
	console.log(`\n> ${path.basename(command)} ${args.join(' ')}`);
	const result = spawnSync(command, args, {
		cwd: root, stdio: 'inherit', env: { ...process.env, ...extraEnv }, shell: false,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) process.exit(result.status || 1);
}

function nodeScript(relativePath, args = []) {
	run(process.execPath, [path.join(root, relativePath), ...args]);
}

function generate() {
	const plugin = path.join(binDir, `protoc-gen-go${exeSuffix}`);
	if (!existsSync(plugin)) {
		run('go', ['install', 'google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.6'], { GOBIN: binDir });
	}
	const inputs = readdirSync('proto').filter(name => name.endsWith('.proto')).sort().map(name => `proto/${name}`);
	mkdirSync('sim/core/proto', { recursive: true });
	mkdirSync('ui/core/proto', { recursive: true });
	nodeScript('node_modules/@protobuf-ts/protoc/protoc.js', [
		`--plugin=protoc-gen-go=${plugin}`, '--proto_path=proto', '--go_out=sim/core', ...inputs,
	]);
	nodeScript('node_modules/@protobuf-ts/protoc/protoc.js', [
		'--proto_path=proto', '--ts_out=ui/core/proto', '--ts_opt=generate_dependencies', ...inputs,
	]);
}

function buildUI() {
	const template = readFileSync('ui/index_template.html', 'utf8');
	for (const dir of readdirSync('ui', { withFileTypes: true }).filter(dir => dir.isDirectory())) {
		if (!existsSync(`ui/${dir.name}/index.ts`)) continue;
		const title = `Onyxia WotLK ${dir.name.split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ')} Simulator`;
		writeFileSync(`ui/${dir.name}/index.html`, template.replaceAll('@@TITLE@@', title).replaceAll('@@SPEC@@', dir.name));
	}
	nodeScript('node_modules/typescript/lib/tsc.js', ['--noEmit']);
	// This fixed child path contains generated bundles only. Preserve the source and item database.
	rmSync(path.join(output, 'bundle'), { recursive: true, force: true });
	nodeScript('node_modules/vite/bin/vite.js', ['build']);
	for (const dir of readdirSync('assets', { withFileTypes: true }).filter(dir => dir.isDirectory() && dir.name !== 'db_inputs')) {
		if (dir.name === 'database') {
			mkdirSync(path.join(output, 'assets', 'database'), { recursive: true });
			for (const name of ['db.json', 'leftover_db.json']) cpSync(`assets/database/${name}`, path.join(output, 'assets', 'database', name));
		} else {
			cpSync(`assets/${dir.name}`, path.join(output, 'assets', dir.name), { recursive: true });
		}
	}
	cpSync('LICENSE', path.join(output, 'LICENSE'));
	cpSync('ui/worker/net_worker.js', path.join(output, 'net_worker.js'));
	const goRoot = spawnSync('go', ['env', 'GOROOT'], { encoding: 'utf8', env: { ...process.env, GOTOOLCHAIN: 'local' } });
	if (goRoot.error || goRoot.status !== 0) throw new Error('Go is required to build the matching WebAssembly runtime.');
	const goRootPath = goRoot.stdout.trim();
	const runtime = ['lib/wasm/wasm_exec.js', 'misc/wasm/wasm_exec.js'].map(name => path.join(goRootPath, name)).find(existsSync);
	if (!runtime) throw new Error(`wasm_exec.js was not found in ${goRootPath}`);
	writeFileSync(path.join(output, 'sim_worker.js'), readFileSync(runtime, 'utf8') + '\n' + readFileSync('ui/worker/sim_worker.js', 'utf8'));
	run('go', ['build', '-trimpath', '-o', 'dist/wotlk/lib.wasm', './sim/wasm'], { GOOS: 'js', GOARCH: 'wasm' });
	writeFileSync('dist/index.html', '<!doctype html><meta http-equiv="refresh" content="0;url=./wotlk/"><a href="./wotlk/">Open Onyxia simulator</a>\n');
}

function prepareEmbed(copyUI) {
	mkdirSync('binary_dist/wotlk', { recursive: true });
	writeFileSync('binary_dist/wotlk/embedded', '');
	cpSync('sim/web/dist.go.tmpl', 'binary_dist/dist.go');
	if (copyUI) {
		cpSync(output, path.join(root, 'binary_dist', 'wotlk'), { recursive: true });
		// The native server supplies simulation workers; the browser-only engine remains in dist/.
		rmSync(path.join(root, 'binary_dist', 'wotlk', 'lib.wasm'), { force: true });
	}
}

function testUI() {
	const tests = readdirSync('tools/tests').filter(name => name.endsWith('.test.cjs')).sort().map(name => `tools/tests/${name}`);
	if (existsSync('tools/warmane_armory_worker.test.mjs')) tests.push('tools/warmane_armory_worker.test.mjs');
	if (tests.length === 0) throw new Error('No frontend regression tests found.');
	run(process.execPath, ['--test', ...tests]);
}

function testAddon() {
	nodeScript('tools/package-addon.mjs');
	run('go', ['-C', 'addon/tests', 'test', './...']);
}

if (task === 'addon') {
	nodeScript('tools/package-addon.mjs');
} else if (task === 'test-addon') {
	testAddon();
} else if (task === 'test-ui') {
	testUI();
} else {
	generate();
	if (task === 'all' || task === 'ui') {
		buildUI();
		nodeScript('tools/package-addon.mjs');
		if (task === 'all') {
			prepareEmbed(true);
			mkdirSync('release', { recursive: true });
			run('go', ['build', '-trimpath', '-ldflags=-s -w -X main.Version=onyxia-1.1.0', '-o', `release/OnyxiaSim${exeSuffix}`, './sim/web']);
			cpSync('WARMANE_PVE_ADDON.md', 'release/START_HERE.md');
			cpSync('LICENSE', 'release/LICENSE');
			if (existsSync('VALIDATION.md')) cpSync('VALIDATION.md', 'release/VALIDATION.md');
			if (process.platform === 'win32') cpSync('tools/Start Onyxia Sim.cmd', 'release/Start Onyxia Sim.cmd');
			console.log('\nBuilt executable in release/ and browser assets in dist/.');
		}
	} else if (task === 'test' || task === 'test-all') {
		prepareEmbed(false);
		testUI();
		testAddon();
		run('go', ['test', '-tags=with_db', ...(task === 'test-all' ? ['./sim/...'] : ['./sim/core/...', './sim/web', './sim'])]);
	}
}

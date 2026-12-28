import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Cloudflare loads worker .js files as modules, independently of package.json.
const workerSource = await readFile(new URL('./warmane_armory_worker.js', import.meta.url), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`);
const request = (query, method = 'GET') => new Request(`https://importer.example/?${query}`, { method });

test('only valid public armory routes reach Warmane', async t => {
	t.mock.method(globalThis, 'fetch', async () => { throw new Error('Invalid request reached upstream'); });
	for (const query of [
		'character=..&server=Onyxia&page=profile',
		'character=Example&server=evil.example&page=profile',
		'character=Example&server=Onyxia&page=../../',
		'character=Example/name&server=Onyxia&page=talents',
	]) {
		assert.equal((await worker.fetch(request(query))).status, 400);
	}
	assert.equal((await worker.fetch(request('character=Example&server=Onyxia', 'POST'))).status, 405);
	assert.equal((await worker.fetch(request('', 'OPTIONS'))).status, 200);
});

test('valid Onyxia profiles preserve HTML as inert text', async t => {
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		assert.equal(url, 'https://armory.warmane.com/character/Example/Onyxia/profile');
		assert.equal(options.redirect, 'manual');
		return new Response('<html><script>untrusted()</script></html>');
	});
	const response = await worker.fetch(request('character=Example&server=Onyxia&page=profile'));
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=UTF-8');
	assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
	assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
	assert.equal(await response.text(), '<html><script>untrusted()</script></html>');
});

test('soft rate limits are exposed as HTTP 429 for retry', async t => {
	t.mock.method(globalThis, 'fetch', async () => new Response('Too many requests', { status: 200 }));
	assert.equal((await worker.fetch(request('character=Example&server=Onyxia'))).status, 429);
});

test('unexpected redirects are rejected', async t => {
	t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 302, headers: { Location: 'https://example.com' } }));
	assert.equal((await worker.fetch(request('character=Example&server=Onyxia'))).status, 502);
});

test('armory timeouts are exposed as HTTP 504', async t => {
	t.mock.method(globalThis, 'fetch', async () => { throw new DOMException('Timed out', 'TimeoutError'); });
	assert.equal((await worker.fetch(request('character=Example&server=Onyxia'))).status, 504);
});

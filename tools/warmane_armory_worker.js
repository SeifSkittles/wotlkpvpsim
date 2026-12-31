// Cloudflare Worker behind https://idansim.tjyeee.workers.dev/ (deployed by hand from the
// Cloudflare dashboard, this file is just the source of truth).
//
// Fetches a Warmane armory page server-side and re-serves it with CORS headers, since a
// browser fetch straight to armory.warmane.com is blocked by CORS. Used by
// IndividualWarmaneImporter in ui/core/components/importers.ts:
//   ?character=Name&server=Realm&page=profile|talents
// A rate-limited Warmane response is passed back as HTTP 429 so the importer can retry,
// and a Warmane fetch that takes over 10 s as HTTP 504.

const PAGES = new Set(['summary', 'profile', 'talents']);
const REALMS = new Set(['Onyxia', 'Icecrown', 'Lordaeron', 'Blackrock']);

const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type',
};

function textResponse(body, status) {
	return new Response(body, { status, headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=UTF-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export default {
	async fetch(request) {
		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: CORS_HEADERS });
		}
		if (request.method !== 'GET') {
			return textResponse('Use GET for armory imports', 405);
		}

		const url = new URL(request.url);
		const character = url.searchParams.get('character')?.trim();
		const server = url.searchParams.get('server');
		const page = url.searchParams.get('page') || 'summary';

		if (!character || !/^\p{L}{2,12}$/u.test(character) || !REALMS.has(server)) {
			return textResponse('Missing or invalid parameters', 400);
		}
		if (!PAGES.has(page)) {
			return textResponse(`Unsupported page '${page}'`, 400);
		}

		const targetUrl = `https://armory.warmane.com/character/${encodeURIComponent(character)}/${encodeURIComponent(server)}/${page}`;

		try {
			const response = await fetch(targetUrl, {
				signal: AbortSignal.timeout(10000),
				redirect: 'manual',
				headers: {
					'Accept': 'text/html,application/xhtml+xml',
					'User-Agent': 'Mozilla/5.0 (compatible; wowsims-warmane-importer)',
				},
			});
			if (response.status >= 300 && response.status < 400) {
				return textResponse('Unexpected Warmane armory redirect', 502);
			}
			const html = await response.text();

			// Warmane's limiter answers with a short "Too many requests" body, sometimes with a 200.
			const rateLimited = response.status === 429 || (html.length < 5000 && /too many requests/i.test(html));

			return new Response(html, {
				status: rateLimited ? 429 : response.status,
				headers: {
					...CORS_HEADERS,
					'Content-Type': 'text/plain; charset=UTF-8',
					'Cache-Control': 'no-store',
					'X-Content-Type-Options': 'nosniff',
				},
			});
		} catch (error) {
			if (error?.name === 'TimeoutError') {
				return textResponse('Warmane did not answer in time', 504);
			}
			return textResponse('Error fetching from Warmane', 502);
		}
	},
};

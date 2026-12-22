import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allExamples, agent, yearFacts } from './examples.ts';
import { CARD_IDS } from './yearFacts.ts';
import { MCP_TOOL_NAMES } from './mcp.ts';

// contracts/examples/*.json are generated from examples.ts and copied by the
// agent repo. `npm run contracts:export` rewrites them; this test fails if they
// drift from the typed examples.
const dir = join(process.cwd(), 'contracts', 'examples');
const json = (v: unknown) => JSON.stringify(v, null, '\t') + '\n';

describe('contract examples', () => {
	if (process.env.UPDATE_CONTRACTS) {
		mkdirSync(dir, { recursive: true });
		for (const [name, value] of Object.entries(allExamples)) {
			writeFileSync(join(dir, `${name}.json`), json(value));
		}
	}

	for (const [name, value] of Object.entries(allExamples)) {
		it(`${name}.json matches examples.ts`, () => {
			const file = join(dir, `${name}.json`);
			expect(existsSync(file), `missing ${file}: run npm run contracts:export`).toBe(true);
			expect(readFileSync(file, 'utf8')).toBe(json(value));
		});
	}

	it('has an example for every MCP tool', () => {
		for (const tool of MCP_TOOL_NAMES) {
			expect(allExamples[`mcp-${tool.replaceAll('_', '-')}`]).toBeDefined();
		}
	});
});

describe('year facts example is internally consistent', () => {
	it('has 12 months that add up to the totals', () => {
		expect(yearFacts.months.map((m) => m.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		const sum = (k: 'booksFinished' | 'finishedPages' | 'loggedPages') =>
			yearFacts.months.reduce((a, m) => a + m[k], 0);
		expect(sum('booksFinished')).toBe(yearFacts.booksFinished);
		expect(sum('finishedPages')).toBe(yearFacts.finishedPages);
		expect(sum('loggedPages')).toBe(yearFacts.loggedPages);
		expect(yearFacts.books).toHaveLength(yearFacts.booksFinished);
	});

	it('recap cards use only known card ids', () => {
		for (const id of Object.keys(agent.recapResponse.cards)) {
			expect(CARD_IDS).toContain(id);
		}
	});

	it('an Up next pick is the last one', () => {
		const picks = agent.picksResponse.picks;
		const i = picks.findIndex((p) => p.fromUpNext);
		expect(i).toBe(picks.length - 1);
		expect(picks.filter((p) => p.fromUpNext)).toHaveLength(1);
	});
});

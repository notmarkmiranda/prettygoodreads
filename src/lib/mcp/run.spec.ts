import { describe, expect, it } from 'vitest';
import { MCP_TOOL_NAMES } from '../contracts/mcp.ts';
import { mcp as examples, yearFacts } from '../contracts/examples.ts';
import { bookRow, fakeDb, APP_ON } from './fakeDb.ts';
import { runTool, TOOLS } from './run.ts';
import { getPickHistory } from './picks.ts';
import { loadAppSettings } from './db.ts';

describe('runTool gate', () => {
	it('has a function for every contract tool', () => {
		expect(Object.keys(TOOLS).sort()).toEqual([...MCP_TOOL_NAMES].sort());
	});

	it('refuses every tool without a verified token', async () => {
		for (const name of MCP_TOOL_NAMES) {
			expect(await runTool(name, null, {})).toMatchObject({ error: 'unauthorized' });
		}
	});

	it('refuses every tool when the admin AI switch is off, reading nothing else', async () => {
		for (const name of MCP_TOOL_NAMES) {
			const { db, log } = fakeDb({
				app_settings: [{ ...APP_ON, ai_enabled: false }],
				books: [bookRow({ id: 'b' })]
			});
			expect(await runTool(name, db, { query: 'x', year: 2026, openLibraryId: 'OL1W' })).toEqual(
				examples.error
			);
			expect(log).toEqual(['app_settings: select ai_enabled,pick_swap_days,pick_cooldown_days']);
		}
	});

	it('treats a missing settings row as off, and a failed read as upstream', async () => {
		expect(await runTool('get_up_next', fakeDb({}).db, {})).toMatchObject({ error: 'ai_disabled' });
		const broken = fakeDb({ app_settings: [APP_ON] }, { app_settings: 'boom' }).db;
		expect(await runTool('get_up_next', broken, {})).toEqual({
			error: 'upstream',
			message: "Couldn't read app settings."
		});
	});

	it("reports a failed read without the database's message", async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] }, { books: 'secret detail' });
		const out = await runTool('get_reading_history', db, {});
		expect(out).toEqual({ error: 'upstream', message: "Couldn't read books." });
	});

	it('reads the admin settings', async () => {
		expect(await loadAppSettings(fakeDb({ app_settings: [APP_ON] }).db)).toEqual({
			aiEnabled: true,
			swapDays: 14,
			cooldownDays: 56
		});
	});
});

describe('get_pick_history', () => {
	const pick = (over: Record<string, unknown>) => ({
		id: String(Math.random()),
		set_id: '6f1c2d3e-2222-4b2b-8b00-000000000001',
		position: 1,
		title: 'Jonathan Strange & Mr Norrell',
		author: 'Susanna Clarke',
		open_library_id: '/works/OL17860744W',
		shown_at: '2026-12-20T18:04:00Z',
		outcome: 'skipped',
		later_status: null,
		...over
	});

	it('lists picks within N days, newest first, with the admin timings', async () => {
		const { db } = fakeDb({
			app_settings: [{ ...APP_ON, pick_swap_days: 7, pick_cooldown_days: 30 }],
			agent_picks: [
				pick({}),
				pick({ position: 2, title: 'Older', shown_at: '2026-06-01T00:00:00Z', outcome: null }),
				pick({ title: 'Too old', shown_at: '2025-01-01T00:00:00Z' })
			]
		});
		const now = new Date('2026-12-22T12:00:00Z');
		const app = (await loadAppSettings(db))!;
		const out = await getPickHistory({ db, app, today: '2026-12-22' }, { days: 365 }, now);
		expect(out.picks.map((p) => p.title)).toEqual(['Jonathan Strange & Mr Norrell', 'Older']);
		expect(out.picks[0]).toEqual(examples.get_pick_history.picks[0]);
		expect(out.picks[1].outcome).toBeNull();
		expect(out.settings).toEqual({ swapDays: 7, cooldownDays: 30 });

		const recent = await getPickHistory({ db, app, today: '2026-12-22' }, { days: 30 }, now);
		expect(recent.picks).toHaveLength(1);
	});

	it('checks days', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] });
		expect(await runTool('get_pick_history', db, { days: 0 })).toMatchObject({
			error: 'bad_input'
		});
		expect(await runTool('get_pick_history', db, {})).toEqual({
			picks: [],
			settings: { swapDays: 14, cooldownDays: 56 }
		});
	});
});

describe('get_year_facts', () => {
	it('returns the frozen facts of a ready recap', async () => {
		const { db } = fakeDb({
			app_settings: [APP_ON],
			year_recaps: [
				{ year: 2026, status: 'ready', facts: yearFacts },
				{ year: 2025, status: 'building', facts: { ...yearFacts, year: 2025 } }
			]
		});
		expect(await runTool('get_year_facts', db, { year: 2026 })).toEqual(examples.get_year_facts);
		// Not ready yet: nothing frozen to give (computing comes with buildYearFacts).
		expect(await runTool('get_year_facts', db, { year: 2025 })).toMatchObject({
			error: 'not_found'
		});
	});

	it('checks the year', async () => {
		const { db } = fakeDb({ app_settings: [APP_ON] });
		expect(await runTool('get_year_facts', db, {})).toMatchObject({ error: 'bad_input' });
		expect(await runTool('get_year_facts', db, { year: 1999 })).toMatchObject({
			error: 'bad_input'
		});
		expect(await runTool('get_year_facts', db, { year: '2026' })).toMatchObject({
			error: 'bad_input'
		});
	});
});

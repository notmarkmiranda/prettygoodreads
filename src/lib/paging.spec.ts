import { describe, expect, it } from 'vitest';
import { PAGE_SIZE, fetchAll } from './paging';

// A fake table of n rows served in ranges, like PostgREST.
function table(n: number) {
	const calls: [number, number][] = [];
	const page = async (from: number, to: number) => {
		calls.push([from, to]);
		const rows = Array.from(
			{ length: Math.max(0, Math.min(to, n - 1) - from + 1) },
			(_, i) => from + i
		);
		return { data: rows, error: null };
	};
	return { page, calls };
}

describe('fetchAll', () => {
	it('gets every row past the 1,000-row cap', async () => {
		const t = table(2 * PAGE_SIZE + 37);
		const rows = await fetchAll<number>(t.page);
		expect(rows).toHaveLength(2 * PAGE_SIZE + 37);
		expect(rows.at(-1)).toBe(2 * PAGE_SIZE + 36);
		expect(t.calls).toEqual([
			[0, 999],
			[1000, 1999],
			[2000, 2999]
		]);
	});
	it('stops after one request for a small table, and handles exactly one full page', async () => {
		const small = table(5);
		expect(await fetchAll<number>(small.page)).toHaveLength(5);
		expect(small.calls).toHaveLength(1);
		const full = table(PAGE_SIZE);
		expect(await fetchAll<number>(full.page)).toHaveLength(PAGE_SIZE);
		expect(full.calls).toHaveLength(2); // the second, empty page confirms the end
	});
	it('throws the database error', async () => {
		await expect(
			fetchAll(async () => ({ data: null, error: { message: 'boom' } }))
		).rejects.toThrow('boom');
	});
});

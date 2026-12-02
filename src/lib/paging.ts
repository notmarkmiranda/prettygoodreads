/** PostgREST returns at most 1,000 rows per request. */
export const PAGE_SIZE = 1000;

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

/**
 * Every row of a query, one page at a time. `page(from, to)` must apply a
 * stable order (ending in a unique column) and `.range(from, to)`.
 */
export async function fetchAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
	const out: T[] = [];
	for (let from = 0; ; from += PAGE_SIZE) {
		const { data, error } = await page(from, from + PAGE_SIZE - 1);
		if (error) throw new Error(error.message);
		const rows = (data ?? []) as T[];
		out.push(...rows);
		if (rows.length < PAGE_SIZE) return out;
	}
}

/**
 * A tiny in-memory stand-in for the `reading` schema client, for unit tests.
 * Supports the query calls the MCP tools use. Rows are whatever the test gives:
 * like the real client under row-level security, it returns only those.
 */
import type { ReaderDb } from './db.ts';

type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

class Query implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
	private filters: Filter[] = [];
	private orders: { col: string; asc: boolean }[] = [];
	private from = 0;
	private to = Infinity;
	private single = false;

	constructor(
		private table: string,
		private rows: Row[],
		private error: string | null,
		private log: string[]
	) {}

	select(cols?: string) {
		this.log.push(`${this.table}: select ${cols ?? '*'}`);
		return this;
	}
	eq(col: string, v: unknown) {
		this.filters.push((r) => r[col] === v);
		return this;
	}
	in(col: string, vs: unknown[]) {
		this.filters.push((r) => vs.includes(r[col]));
		return this;
	}
	gte(col: string, v: string) {
		this.filters.push((r) => String(r[col]) >= v);
		return this;
	}
	order(col: string, opts: { ascending?: boolean } = {}) {
		this.orders.push({ col, asc: opts.ascending !== false });
		return this;
	}
	range(from: number, to: number) {
		this.from = from;
		this.to = to;
		return this;
	}
	maybeSingle() {
		this.single = true;
		return this;
	}

	private run() {
		if (this.error) return { data: null, error: { message: this.error } };
		let out = this.rows.filter((r) => this.filters.every((f) => f(r)));
		out = [...out].sort((a, b) => {
			for (const { col, asc } of this.orders) {
				const x = String(a[col] ?? '');
				const y = String(b[col] ?? '');
				if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
			}
			return 0;
		});
		out = out.slice(this.from, this.to + 1);
		if (this.single) {
			if (out.length > 1) return { data: null, error: { message: 'more than one row' } };
			return { data: out[0] ?? null, error: null };
		}
		return { data: out, error: null };
	}

	then<A, B>(
		ok?: ((v: { data: unknown; error: { message: string } | null }) => A | PromiseLike<A>) | null,
		fail?: ((e: unknown) => B | PromiseLike<B>) | null
	) {
		return Promise.resolve(this.run()).then(ok, fail);
	}
}

export interface FakeDb {
	db: ReaderDb;
	/** Every select made, e.g. "books: select id,title". */
	log: string[];
}

/** tables: rows per table. errors: tables whose queries fail. */
export function fakeDb(tables: Record<string, Row[]>, errors: Record<string, string> = {}): FakeDb {
	const log: string[] = [];
	const db = {
		from(table: string) {
			return new Query(table, tables[table] ?? [], errors[table] ?? null, log);
		},
		rpc() {
			throw new Error('fakeDb: rpc not supported');
		}
	};
	return { db: db as unknown as ReaderDb, log };
}

/** A reading.books row with sensible defaults. */
export function bookRow(over: Partial<Row> & { id: string }): Row {
	return {
		title: 'A Book',
		author: null,
		cover_url: null,
		total_pages: null,
		external_id: null,
		status: 'finished',
		start_percent: '0.00',
		started_on: '2026-01-01',
		finished_on: null,
		finished_on_estimated: false,
		goal_type: null,
		goal_date: null,
		goal_pace: null,
		due_date: null,
		up_next_rank: null,
		hold_status: null,
		hold_placed_on: null,
		hold_expected_on: null,
		hold_position: null,
		library_title_id: null,
		isbn: null,
		open_library_id: null,
		tags: [],
		referred_by: null,
		reread_of: null,
		rating: null,
		created_at: '2026-01-01T00:00:00Z',
		...over
	};
}

export const APP_ON = {
	id: true,
	ai_enabled: true,
	pick_swap_days: 14,
	pick_cooldown_days: 56
};

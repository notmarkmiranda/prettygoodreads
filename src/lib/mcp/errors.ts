import type { McpError } from '../contracts/mcp.ts';

/** Thrown inside a tool to return a contract McpError instead of a result. */
export class McpFailure extends Error {
	constructor(
		readonly code: McpError['error'],
		message: string
	) {
		super(message);
		this.name = 'McpFailure';
	}
}

export const isMcpError = (v: unknown): v is McpError =>
	!!v && typeof v === 'object' && typeof (v as McpError).error === 'string';

/** A Supabase/PostgREST result, or an upstream failure (details logged, not returned). */
export function check<T>(
	res: { data: T | null; error: { message: string } | null },
	what: string
): T {
	if (res.error) {
		console.error(`mcp: ${what} failed`, res.error.message);
		throw new McpFailure('upstream', `Couldn't read ${what}.`);
	}
	return res.data as T;
}

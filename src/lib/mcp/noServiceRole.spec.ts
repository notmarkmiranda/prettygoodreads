import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The MCP server and api/ functions read as the caller, never with the service
// role (see CLAUDE.md). This fails if any file there so much as mentions it.
const FORBIDDEN = /service[_-]?role|SUPABASE_SERVICE_ROLE_KEY|serviceRole/i;

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? files(p) : [p];
	});
}

describe('no service-role key in api/ or src/lib/mcp/', () => {
	const root = process.cwd();
	const checked = [...files(join(root, 'api')), ...files(join(root, 'src/lib/mcp'))].filter(
		// This file has to name what it forbids.
		(f) => !f.endsWith('noServiceRole.spec.ts')
	);

	it('checks the MCP server files', () => {
		expect(checked.some((f) => f.endsWith(join('api', 'mcp.ts')))).toBe(true);
		expect(checked.some((f) => f.endsWith(join('mcp', 'client.ts')))).toBe(true);
	});

	for (const f of checked) {
		it(`${f.slice(root.length + 1)} has no service-role reference`, () => {
			expect(readFileSync(f, 'utf8')).not.toMatch(FORBIDDEN);
		});
	}

	it('the pattern catches the usual spellings', () => {
		for (const s of [
			'service_role',
			'SERVICE_ROLE',
			'SUPABASE_SERVICE_ROLE_KEY',
			'serviceRoleKey'
		]) {
			expect(s).toMatch(FORBIDDEN);
		}
	});
});

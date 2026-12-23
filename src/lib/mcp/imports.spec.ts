import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

// Vercel's Node runtime compiles api/mcp.ts and what it imports file by file,
// without bundling, and Node's ES modules need real file names. So every
// relative import reachable from api/mcp.ts must name its .ts file (emitted as
// .js thanks to api/tsconfig.json). An extensionless
// import works in tests and type checks but fails in production.
const root = process.cwd();
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/g;

function graph(entry: string) {
	const seen = new Set<string>();
	const bad: string[] = [];
	const visit = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		const src = readFileSync(file, 'utf8');
		for (const m of src.matchAll(IMPORT)) {
			// Type-only imports are erased.
			if (/^\s*(import|export)\s+type\s/.test(m[0].trim())) continue;
			const spec = m[1];
			const target = resolve(dirname(file), spec);
			if (!spec.endsWith('.ts') || !existsSync(target)) {
				bad.push(`${relative(root, file)}: '${spec}'`);
				continue;
			}
			visit(target);
		}
	};
	visit(entry);
	return { seen, bad };
}

describe('api/mcp.ts imports', () => {
	it('names the .ts file in every relative import it reaches', () => {
		const { seen, bad } = graph(join(root, 'api', 'mcp.ts'));
		expect(seen.size).toBeGreaterThan(10);
		expect(bad).toEqual([]);
	});
});

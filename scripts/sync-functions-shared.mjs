#!/usr/bin/env node
// Copies the matching code the Edge Function needs from src/lib into
// supabase/functions/_shared (Deno can't import from the app). A unit test fails
// if the copies drift, so run this after editing those files.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const files = ['matching.ts', 'openlibrary.ts', 'matchJob.ts', 'googlebooks.ts', 'isbn.ts'];
mkdirSync('supabase/functions/_shared', { recursive: true });
for (const f of files) {
	const src = readFileSync(`src/lib/${f}`, 'utf8');
	writeFileSync(
		`supabase/functions/_shared/${f}`,
		`// GENERATED from src/lib/${f} by scripts/sync-functions-shared.mjs. Do not edit.\n${src}`
	);
	console.log(`synced ${f}`);
}

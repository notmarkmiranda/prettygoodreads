/**
 * The Good Pages MCP server: eight read-only tools for the reading agent
 * (contract C2, src/lib/contracts/mcp.ts), at POST /api/mcp (Streamable HTTP).
 *
 * Every call carries the reader's own Supabase access token
 * (Authorization: Bearer …). The token is verified with Supabase Auth, and each
 * tool reads with a client built from it and the public anon key, so the
 * owner-only row rules decide what it sees. No tool writes. When the admin AI
 * switch (reading.app_settings.ai_enabled) is off, every tool refuses.
 *
 * Env: PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY (publishable values).
 * All tool logic lives in src/lib/mcp/ (unit-tested).
 *
 * Unlike api/b.ts (edge, bundled), the Node runtime compiles each file on its
 * own, so every relative import reachable from here names its .ts file
 * (rewritten to .js by api/tsconfig.json). A test in
 * src/lib/mcp/imports.spec.ts checks this.
 */
import { configureOpenLibrary } from '../src/lib/openlibrary.ts';
import { goodPagesMcpHandler } from '../src/lib/mcp/server.ts';

// Node runtime: the MCP SDK and supabase-js need Node APIs.
export const config = { runtime: 'nodejs', maxDuration: 30 };

// A generic client name for Open Library; no personal details.
configureOpenLibrary({ userAgent: 'GoodPages/1.0 (+https://goodpages.app)', timeoutMs: 8000 });

const handler = goodPagesMcpHandler();

export { handler as GET, handler as POST, handler as DELETE };

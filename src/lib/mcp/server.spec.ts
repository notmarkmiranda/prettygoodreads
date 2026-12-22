import { describe, expect, it } from 'vitest';
import { MCP_TOOL_NAMES } from '../contracts/mcp.ts';
import { goodPagesMcpHandler, toCallResult } from './server.ts';

const env = () => ({ url: 'https://example.supabase.co', anonKey: 'test-anon-key' });

async function rpc(body: unknown, headers: Record<string, string> = {}) {
	const handler = goodPagesMcpHandler(env);
	const res = await handler(
		new Request('https://goodpages.app/api/mcp', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				...headers
			},
			body: JSON.stringify(body)
		})
	);
	const text = await res.text();
	// Streamable HTTP may answer as an SSE stream: take the data line.
	const json = text.startsWith('{') ? text : (text.match(/^data: (.*)$/m)?.[1] ?? text);
	return { status: res.status, body: JSON.parse(json) };
}

describe('MCP handler', () => {
	it('lists the eight read-only tools', async () => {
		const { body } = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
		const tools = body.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
		expect(tools.map((t) => t.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
		expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
	});

	it("answers 'unauthorized' without a token", async () => {
		const { body } = await rpc({
			jsonrpc: '2.0',
			id: 2,
			method: 'tools/call',
			params: { name: 'get_up_next', arguments: {} }
		});
		expect(body.result.isError).toBe(true);
		expect(body.result.structuredContent).toMatchObject({ error: 'unauthorized' });
		expect(JSON.parse(body.result.content[0].text)).toMatchObject({ error: 'unauthorized' });
	});

	it('wraps results and errors', () => {
		expect(toCallResult({ books: [] })).toMatchObject({
			isError: false,
			structuredContent: { books: [] }
		});
		expect(toCallResult({ error: 'not_found', message: 'x' }).isError).toBe(true);
	});
});

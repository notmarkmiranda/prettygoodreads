/** The app's agent client (see agentClient.ts). */
import { PUBLIC_AGENT_URL } from '$app/env/public';
import { supabase } from './supabase';
import { loadAppSettings } from './appSettings.svelte.ts';
import { createAgentClient } from './agentClient.ts';

export { AiDisabledError, type AgentConversation } from './agentClient.ts';

export const agentClient = createAgentClient({
	url: PUBLIC_AGENT_URL,
	// Sample picks only in `npm run dev`; the live app shows none until the agent is connected.
	allowStub: import.meta.env.DEV,
	aiEnabled: async () => (await loadAppSettings()).ai_enabled,
	accessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null
});

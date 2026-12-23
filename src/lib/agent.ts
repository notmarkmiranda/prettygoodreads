/** The app's agent client (see agentClient.ts). */
import { PUBLIC_AGENT_URL } from '$app/env/public';
import { supabase } from './supabase';
import { loadAppSettings } from './appSettings.svelte.ts';
import { createAgentClient } from './agentClient.ts';

export { AiDisabledError } from './agentClient.ts';

export const agentClient = createAgentClient({
	url: PUBLIC_AGENT_URL,
	aiEnabled: async () => (await loadAppSettings()).ai_enabled,
	accessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null
});

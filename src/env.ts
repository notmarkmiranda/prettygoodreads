import { defineEnvVars } from '@sveltejs/kit/env';

// Static + public: inlined into the browser bundle at build time (set them in Vercel).
// Only publishable values belong here — never the service-role key.
export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		static: true,
		description: 'Supabase project URL'
	},
	PUBLIC_SUPABASE_ANON_KEY: {
		public: true,
		static: true,
		description: 'Supabase publishable (anon) key'
	}
});

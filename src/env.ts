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
	},
	PUBLIC_GOOGLE_BOOKS_KEY: {
		public: true,
		static: true,
		description:
			'Google Books API key, restricted to the app site. Optional: without it search uses Open Library only.',
		schema: (value: string | undefined) => value ?? ''
	},
	PUBLIC_AGENT_URL: {
		public: true,
		static: true,
		description:
			'The picks and recap agent endpoint (POST). Optional: without it the app uses a stub that returns the contract examples.',
		schema: (value: string | undefined) => value ?? ''
	}
});

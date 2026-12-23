import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { withPwa } from '@vite-pwa/sveltekit';

export default defineConfig({
	plugins: [
		withPwa(
			{
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				// Browser-only SPA: every route falls back to index.html (see src/routes/+layout.ts).
				adapter: adapter({ fallback: 'index.html' })
			},
			{
				kit: { adapterFallback: 'index.html', spa: true },
				registerType: 'autoUpdate',
				injectRegister: false, // registered in src/app.html from the site root
				manifest: {
					name: 'Good Pages',
					short_name: 'Good Pages',
					description: 'Personal reading progress tracker',
					start_url: '/',
					scope: '/',
					display: 'standalone',
					background_color: '#faf7f2',
					theme_color: '#7a3e1d',
					icons: [
						{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
						{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
						{
							src: '/icons/icon-512-maskable.png',
							sizes: '512x512',
							type: 'image/png',
							purpose: 'maskable'
						}
					]
				},
				generateSW: {
					globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
					// Browser-only SPA: nothing is prerendered, so the plugin's default prerendered/ glob is empty.
					globStrict: false,
					// Public book pages and functions are served by Vercel, not the app shell.
					navigateFallbackDenylist: [/^\/b(\/|$)/, /^\/api\//]
				}
			}
		)
	],
	build: {
		rollupOptions: {
			// The LangGraph SDK's entry re-exports everything (streaming, @langchain/core),
			// and declares no sideEffects, so without this the agent client's lazy chunk
			// carries ~440 KB the app never runs. Its modules have no import-time effects.
			treeshake: {
				moduleSideEffects: (id) => !/node_modules[\\/]@langchain[\\/]/.test(id)
			}
		}
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});

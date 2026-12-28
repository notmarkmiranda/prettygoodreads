<script lang="ts">
	import StatisticGroup from '@lostgradient/cinder/statistic-group';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import { db } from '#lib/supabase.ts';
	import { formatDate, timeAgo } from '#lib/format.ts';
	import { localToday, daysBetween } from '#lib/progress.ts';
	import Button from '@lostgradient/cinder/button';
	import Input from '@lostgradient/cinder/input';
	import { supabase } from '#lib/supabase.ts';
	import { auth } from '#lib/auth.svelte.ts';
	import { startActAs } from '#lib/actAs.svelte.ts';
	import Toggle from '@lostgradient/cinder/toggle';
	import NumberInput from '@lostgradient/cinder/number-input';
	import { appSettings, applyAppSettings, loadAppSettings } from '#lib/appSettings.svelte.ts';
	import { appSettingsProblem, type AppSettings } from '#lib/appSettings.ts';
	import { saveAppSettings } from '#lib/data.ts';

	// Owner-only usage overview. Access is enforced by reading.admin_stats(), which
	// refuses anyone not in reading.admins; this page only displays what it returns.
	interface UserStats {
		user_id: string;
		email: string;
		joined_on: string;
		last_sign_in: string | null;
		books: number;
		reading: number;
		finished: number;
		up_next: number;
		abandoned: number;
		logs: number;
		last_log_on: string | null;
		days_logged_30d: number;
		pages_30d: number;
		library_holds: boolean;
		allow_admin_view: boolean;
		last_seen: string | null;
	}

	let users = $state<UserStats[] | null>(null);
	let denied = $state(false);
	let error = $state('');

	const loadStats = () =>
		db()
			.rpc('admin_stats')
			.then(({ data, error: e }) => {
				if (e) {
					if (e.code === '42501' || /not authorized/i.test(e.message)) denied = true;
					else error = e.message;
					return;
				}
				users = (data as Record<string, unknown>[]).map((r) => ({
					...(r as unknown as UserStats),
					books: Number(r.books),
					reading: Number(r.reading),
					finished: Number(r.finished),
					up_next: Number(r.up_next),
					abandoned: Number(r.abandoned),
					logs: Number(r.logs),
					days_logged_30d: Number(r.days_logged_30d),
					pages_30d: Number(r.pages_30d)
				}));
			});
	loadStats();

	const today = localToday();
	const recapYear = Number(today.slice(0, 4));
	const activeIn = (u: UserStats, days: number) =>
		!!u.last_log_on && daysBetween(u.last_log_on, today) <= days;

	const totals = $derived(
		users && {
			users: users.length,
			active7: users.filter((u) => activeIn(u, 7)).length,
			books: users.reduce((s, u) => s + u.books, 0),
			finished: users.reduce((s, u) => s + u.finished, 0),
			logs: users.reduce((s, u) => s + u.logs, 0),
			pages30: users.reduce((s, u) => s + u.pages_30d, 0)
		}
	);

	// Read-only View as; only offered to people who turned it on in their Settings.
	// Add someone by email: the reading-add-user function (owner only) creates the
	// account if needed, with no email sent, and makes it a Good Pages user.
	let newEmail = $state('');
	let adding = $state(false);
	let addResult = $state<{ ok: boolean; text: string } | null>(null);
	async function addUser(e: SubmitEvent) {
		e.preventDefault();
		const email = newEmail.trim();
		if (!email.includes('@')) {
			addResult = { ok: false, text: 'Enter an email address.' };
			return;
		}
		adding = true;
		addResult = null;
		try {
			const { data, error } = await supabase.functions.invoke('reading-add-user', {
				body: { email }
			});
			if (error) {
				const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
				throw new Error(body?.error ?? error.message);
			}
			const status = (data as { status: string }).status;
			addResult = {
				ok: true,
				text:
					status === 'already'
						? `${email} already has Good Pages.`
						: `Added ${email}. They can sign in at goodpages.app with an emailed code.`
			};
			newEmail = '';
			await loadStats();
		} catch (err) {
			addResult = { ok: false, text: `Couldn't add ${email}: ${(err as Error).message}` };
		} finally {
			adding = false;
		}
	}

	let viewError = $state('');
	let opening = $state<string | null>(null);
	// Full read-and-write session as them (admin only; the function checks).
	async function actAsUser(u: UserStats) {
		if (!confirm(`Spoof ${u.email}? Anything you change is saved to their library.`)) return;
		opening = u.user_id;
		viewError = '';
		try {
			await startActAs({ userId: u.user_id, email: u.email });
			// Full reload so nothing of yours stays in memory.
			location.assign('/');
		} catch (e) {
			viewError = `Couldn't spoof ${u.email}: ${(e as Error).message}`;
			opening = null;
		}
	}

	// App-wide AI settings (reading.app_settings). The row rules let only admins save.
	let ai = $state<AppSettings | null>(null);
	let aiBusy = $state(false);
	let aiResult = $state<{ ok: boolean; text: string } | null>(null);
	loadAppSettings().then((s) => (ai = { ...s }));
	const saved = (): AppSettings => ({
		ai_enabled: appSettings.ai_enabled,
		pick_swap_days: appSettings.pick_swap_days,
		pick_cooldown_days: appSettings.pick_cooldown_days,
		recap_cutoff_month: appSettings.recap_cutoff_month,
		recap_cutoff_day: appSettings.recap_cutoff_day
	});
	async function saveAi(next: AppSettings, done: string, fromForm = false) {
		aiBusy = true;
		aiResult = null;
		try {
			const s = await saveAppSettings(next, auth.session?.user.id ?? null);
			applyAppSettings(s);
			if (fromForm) ai = { ...s };
			aiResult = { ok: true, text: done };
		} catch (e) {
			aiResult = { ok: false, text: (e as Error).message };
		} finally {
			aiBusy = false;
		}
	}
	// The switch saves at once; the numbers save with the button.
	const toggleAi = (on: boolean) =>
		saveAi(
			{ ...saved(), ai_enabled: on },
			on ? 'AI features turned on.' : 'AI features turned off.'
		);
	function saveTimings(e: SubmitEvent) {
		e.preventDefault();
		if (!ai) return;
		const next = { ...ai, ai_enabled: appSettings.ai_enabled };
		const problem = appSettingsProblem(next);
		if (problem) aiResult = { ok: false, text: problem };
		else saveAi(next, 'Saved.', true);
	}

	const lastLogged = (u: UserStats) => {
		if (!u.last_log_on) return 'Never logged';
		const d = daysBetween(u.last_log_on, today);
		return d === 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`;
	};
</script>

<a class="back" href="/settings">← Settings</a>
<h1 class="page-title">Admin</h1>

{#if denied}
	<Alert variant="warning">This page is only available to the app's owner.</Alert>
{:else if error}
	<Alert variant="danger">{error}</Alert>
{:else if !users || !totals}
	<Spinner label="Loading stats" />
{:else}
	<StatisticGroup label="Overview" columns={2} variant="cards">
		<StatisticGroup.Statistic label="Users" value={totals.users} />
		<StatisticGroup.Statistic label="Active last 7 days" value={totals.active7} />
		<StatisticGroup.Statistic
			label="Books"
			value={totals.books}
			caption={`${totals.finished} finished`}
		/>
		<StatisticGroup.Statistic label="Pages, last 30 days" value={totals.pages30} />
	</StatisticGroup>

	<section>
		<h2>AI features</h2>
		{#if !ai}
			<Spinner label="Loading settings" />
		{:else if !appSettings.available}
			<Alert variant="warning">
				App settings aren't in the database yet (migration 20261222000000_app_settings). AI features
				stay off until it's applied.
			</Alert>
		{:else}
			<Toggle
				id="ai-enabled"
				label="AI features"
				description="Picks for what to read next, Ask on Add book, and AI copy in Year in Pages, for everyone. Off: no picks or Ask anywhere, template copy only, and nothing is sent to the agent."
				descriptionPlacement="below"
				checked={appSettings.ai_enabled}
				disabled={aiBusy}
				onValueChange={toggleAi}
			/>
			<form class="ai-form" onsubmit={saveTimings}>
				<NumberInput
					id="swap-days"
					label="Swap unanswered picks after"
					adornment="days"
					description="A set nobody reacts to is replaced. 1 to 90."
					commitWhileTyping
					min={1}
					max={90}
					value={ai.pick_swap_days}
					onValueChange={(v) => ai && (ai.pick_swap_days = v ?? 0)}
				/>
				<NumberInput
					id="cooldown-days"
					label="Cool-down"
					adornment="days"
					description="A hidden or swapped book can be picked again after this. 0 to 365."
					commitWhileTyping
					min={0}
					max={365}
					value={ai.pick_cooldown_days}
					onValueChange={(v) => ai && (ai.pick_cooldown_days = v ?? -1)}
				/>
				<div class="cutoff">
					<NumberInput
						id="cutoff-month"
						label="Year in Pages cutoff month"
						commitWhileTyping
						min={1}
						max={12}
						value={ai.recap_cutoff_month}
						onValueChange={(v) => ai && (ai.recap_cutoff_month = v ?? 0)}
					/>
					<NumberInput
						id="cutoff-day"
						label="Day"
						commitWhileTyping
						min={1}
						max={31}
						value={ai.recap_cutoff_day}
						onValueChange={(v) => ai && (ai.recap_cutoff_day = v ?? 0)}
					/>
				</div>
				<Button type="submit" variant="secondary" loading={aiBusy} label="Save" />
			</form>
			<div class="recap-demo">
				<h3>Year in Pages copy</h3>
				<p class="muted note">
					Compare your {recapYear} recap's AI copy with the template copy. The year page also has an admin-only
					switch (AI copy / Template copy) next to Share; under View as it uses the viewed reader's saved
					recap (opted-in readers only). With AI off, everyone sees template copy.
				</p>
				<div class="recap-links">
					<Button
						size="sm"
						variant="secondary"
						href={`/year/${recapYear}?copy=ai`}
						label="AI copy"
					/>
					<Button
						size="sm"
						variant="secondary"
						href={`/year/${recapYear}?copy=template`}
						label="Template copy"
					/>
				</div>
			</div>
		{/if}
		{#if aiResult}
			<Alert variant={aiResult.ok ? 'success' : 'danger'}>{aiResult.text}</Alert>
		{/if}
	</section>

	<section>
		<h2>Add someone</h2>
		<form class="add" onsubmit={addUser}>
			<Input
				id="add-email"
				type="email"
				label="Email"
				bind:value={newEmail}
				autocomplete="off"
				inputmode="email"
				required
			/>
			<Button type="submit" variant="primary" loading={adding} label="Add user" />
		</form>
		<p class="muted note">
			No email is sent. Tell them to sign in at goodpages.app with this address; they'll get a
			6-digit code.
		</p>
		{#if addResult}
			<Alert variant={addResult.ok ? 'success' : 'danger'}>{addResult.text}</Alert>
		{/if}
	</section>

	<section>
		<h2>Users</h2>
		{#if viewError}<Alert variant="danger">{viewError}</Alert>{/if}
		<ul class="users">
			{#each users as u (u.user_id)}
				<li class="user">
					<details>
						<summary>
							<strong class="email">{u.email}</strong>
							<span class="seen">{timeAgo(u.last_seen)}</span>
						</summary>
						<div class="body">
							<span class="muted joined">
								Joined {formatDate(u.joined_on)} · Last log {lastLogged(u).toLowerCase()}
							</span>
							<dl class="nums">
								<div>
									<dt>Reading</dt>
									<dd>{u.reading}</dd>
								</div>
								<div>
									<dt>Finished</dt>
									<dd>{u.finished}</dd>
								</div>
								<div>
									<dt>Up next</dt>
									<dd>{u.up_next}</dd>
								</div>
								<div>
									<dt>Logs</dt>
									<dd>{u.logs}</dd>
								</div>
								<div>
									<dt>Days, 30d</dt>
									<dd>{u.days_logged_30d}</dd>
								</div>
								<div>
									<dt>Pages, 30d</dt>
									<dd>{u.pages_30d.toLocaleString()}</dd>
								</div>
								<div>
									<dt>Holds</dt>
									<dd>{u.library_holds ? 'On' : 'Off'}</dd>
								</div>
							</dl>
							{#if u.user_id !== auth.session?.user.id}
								<div class="actions">
									<Button
										variant="danger"
										size="sm"
										label="Spoof"
										loading={opening === u.user_id}
										onclick={() => actAsUser(u)}
									/>
								</div>
							{/if}
						</div>
					</details>
				</li>
			{/each}
		</ul>
		<p class="muted note">
			Spoof signs you in as that person (changes are real) until you press Exit in the red bar.
			Lists people who have opened Good Pages, not every account in the shared Supabase project.
		</p>
	</section>
{/if}

<style>
	.back {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--cinder-text-muted);
		text-decoration: none;
	}
	section {
		display: grid;
		gap: 0.75rem;
		margin-top: 1.5rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	.add {
		display: grid;
		gap: 0.75rem;
		justify-items: start;
		max-width: 26rem;
	}
	.add > :global(:first-child) {
		justify-self: stretch;
	}
	.ai-form {
		display: grid;
		gap: 0.75rem;
		justify-items: start;
		max-width: 26rem;
	}
	.ai-form > :global(*:not(button)) {
		justify-self: stretch;
	}
	.cutoff {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}
	.users {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* One bordered table of users: a row per person (email, last seen), tap to open. */
	.users {
		gap: 0;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
		overflow: hidden;
	}
	.user + .user {
		border-top: 1px solid var(--cinder-border-muted);
	}
	summary {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 0.75rem;
		align-items: center;
		min-height: 3rem;
		padding: 0.5rem 1rem;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::after {
		content: '';
		width: 0.5rem;
		height: 0.5rem;
		border-right: 2px solid var(--cinder-text-muted);
		border-bottom: 2px solid var(--cinder-text-muted);
		transform: rotate(45deg);
		transition: transform 0.15s;
	}
	details[open] summary::after {
		transform: rotate(-135deg);
	}
	.body {
		display: grid;
		gap: 0.75rem;
		padding: 0 1rem 1rem;
	}
	.email {
		overflow-wrap: anywhere;
	}
	.seen {
		font-size: var(--cinder-text-sm);
		color: var(--cinder-text-muted);
		white-space: nowrap;
	}
	.joined {
		font-size: var(--cinder-text-sm);
	}
	.nums {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
		gap: 0.75rem;
		margin: 0;
	}
	/* Buttons sized to their labels, side by side (wrapping on narrow screens). */
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.nums dt {
		font-size: var(--cinder-text-xs);
		color: var(--cinder-text-muted);
	}
	.nums dd {
		margin: 0;
		font-weight: 700;
		font-size: 1.1rem;
		font-variant-numeric: tabular-nums;
	}
	.note {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
	.recap-demo {
		margin-top: 1.25rem;
	}
	.recap-demo h3 {
		margin: 0 0 0.25rem;
		font-size: 1rem;
	}
	.recap-links {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
</style>

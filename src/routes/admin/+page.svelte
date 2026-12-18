<script lang="ts">
	import StatisticGroup from '@lostgradient/cinder/statistic-group';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import { db } from '#lib/supabase.ts';
	import { formatDate, timeAgo } from '#lib/format.ts';
	import { localToday, daysBetween } from '#lib/progress.ts';
	import Button from '@lostgradient/cinder/button';
	import { goto } from '$app/navigation';
	import { auth } from '#lib/auth.svelte.ts';
	import { startViewAs } from '#lib/viewAs.svelte.ts';
	import { startActAs } from '#lib/actAs.svelte.ts';
	import { applyViewedSettings } from '#lib/settings.svelte.ts';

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

	const today = localToday();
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
	let viewError = $state('');
	let opening = $state<string | null>(null);
	async function viewAsUser(u: UserStats) {
		opening = u.user_id;
		viewError = '';
		try {
			applyViewedSettings(await startViewAs({ userId: u.user_id, email: u.email }));
			await goto('/');
		} catch (e) {
			viewError = `Couldn't open ${u.email}: ${(e as Error).message}`;
		} finally {
			opening = null;
		}
	}

	// Full read-and-write session as them (admin only; the function checks).
	async function actAsUser(u: UserStats) {
		if (!confirm(`Sign in as ${u.email}? Anything you change is saved to their library.`)) return;
		opening = u.user_id;
		viewError = '';
		try {
			await startActAs({ userId: u.user_id, email: u.email });
			// Full reload so nothing of yours stays in memory.
			location.assign('/');
		} catch (e) {
			viewError = `Couldn't act as ${u.email}: ${(e as Error).message}`;
			opening = null;
		}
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
		<h2>Users</h2>
		{#if viewError}<Alert variant="danger">{viewError}</Alert>{/if}
		<ul class="users">
			{#each users as u (u.user_id)}
				<li class="user">
					<div class="who">
						<strong class="email">{u.email}</strong>
						<span class="seen">Last seen {timeAgo(u.last_seen)}</span>
						<span class="muted">
							Joined {formatDate(u.joined_on)} · Last log {lastLogged(u).toLowerCase()}
						</span>
					</div>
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
							{#if u.allow_admin_view}
								<Button
									variant="secondary"
									size="sm"
									label="View as · read-only"
									loading={opening === u.user_id}
									onclick={() => viewAsUser(u)}
								/>
							{/if}
							<Button
								variant="danger"
								size="sm"
								label="Act as · can edit"
								disabled={opening === u.user_id}
								onclick={() => actAsUser(u)}
							/>
						</div>
						{#if !u.allow_admin_view}
							<span class="muted hint">View as is off (they can turn it on in Settings)</span>
						{/if}
						<Button
							variant="danger"
							size="sm"
							label="Act as (can edit)"
							disabled={opening === u.user_id}
							onclick={() => actAsUser(u)}
						/>
					{/if}
				</li>
			{/each}
		</ul>
		<p class="muted note">
			Counts only. Book titles and reading details stay private unless someone turns on admin
			viewing in their Settings, which allows a read-only View as. Lists people who have opened Good
			Pages, not every account in the shared Supabase project.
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
	.users {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.user {
		display: grid;
		gap: 0.75rem;
		padding: 1rem;
		border: 1px solid var(--cinder-border-muted);
		border-radius: 0.75rem;
		background: var(--cinder-surface-raised);
	}
	.who {
		display: grid;
		gap: 0.25rem;
	}
	.email {
		overflow-wrap: anywhere;
	}
	.seen {
		font-size: var(--cinder-text-sm);
		font-weight: 600;
	}
	.who .muted {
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
	.hint {
		font-size: var(--cinder-text-sm);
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
</style>

<script lang="ts">
	import StatisticGroup from '@lostgradient/cinder/statistic-group';
	import Table from '@lostgradient/cinder/table';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import { db } from '#lib/supabase.ts';
	import { formatDate } from '#lib/format.ts';
	import { localToday, daysBetween } from '#lib/progress.ts';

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

	const lastSeen = (u: UserStats) => {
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
		<Table caption="Users" density="condensed" fit>
			<Table.Header>
				<Table.Row>
					<Table.HeaderCell>User</Table.HeaderCell>
					<Table.HeaderCell>Joined</Table.HeaderCell>
					<Table.HeaderCell>Last log</Table.HeaderCell>
					<Table.HeaderCell align="right">Reading</Table.HeaderCell>
					<Table.HeaderCell align="right">Finished</Table.HeaderCell>
					<Table.HeaderCell align="right">Up next</Table.HeaderCell>
					<Table.HeaderCell align="right">Logs</Table.HeaderCell>
					<Table.HeaderCell align="right">Days (30d)</Table.HeaderCell>
					<Table.HeaderCell align="right">Pages (30d)</Table.HeaderCell>
					<Table.HeaderCell>Holds</Table.HeaderCell>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each users as u (u.user_id)}
					<Table.Row>
						<Table.Cell as="th">{u.email}</Table.Cell>
						<Table.Cell>{formatDate(u.joined_on)}</Table.Cell>
						<Table.Cell>{lastSeen(u)}</Table.Cell>
						<Table.Cell align="right">{u.reading}</Table.Cell>
						<Table.Cell align="right">{u.finished}</Table.Cell>
						<Table.Cell align="right">{u.up_next}</Table.Cell>
						<Table.Cell align="right">{u.logs}</Table.Cell>
						<Table.Cell align="right">{u.days_logged_30d}</Table.Cell>
						<Table.Cell align="right">{u.pages_30d}</Table.Cell>
						<Table.Cell>{u.library_holds ? 'On' : 'Off'}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table>
		<p class="muted note">
			Counts only. Book titles and reading details stay private to each person. Lists people who
			have opened Pretty Good Reads, not every account in the shared Supabase project.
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
	.note {
		margin: 0;
		font-size: var(--cinder-text-sm);
	}
</style>

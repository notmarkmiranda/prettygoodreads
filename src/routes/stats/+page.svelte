<script lang="ts">
	import Table from '@lostgradient/cinder/table';
	import StatisticGroup from '@lostgradient/cinder/statistic-group';
	import PagesChart from '#lib/components/PagesChart.svelte';
	import SegmentedControl, { Segment } from '@lostgradient/cinder/segmented-control';
	import Spinner from '@lostgradient/cinder/spinner';
	import Alert from '@lostgradient/cinder/alert';
	import Button from '@lostgradient/cinder/button';
	import { listBooks, listProgress, listAllLogs, type Book, type ProgressRow } from '#lib/data.ts';
	import { toCsv, downloadCsv } from '#lib/export.ts';
	import { monthly, yearly, bestDay, perBook, chartSeries, type ChartRange } from '#lib/stats.ts';
	import { localToday } from '#lib/progress.ts';
	import { formatDate, formatMonth, formatMonthShort, pct } from '#lib/format.ts';

	// Stats cover started books only; up-next books haven't begun.
	type StartedBook = Book & { status: 'reading' | 'finished' | 'abandoned' };
	let books = $state<StartedBook[] | null>(null);
	let days = $state<ProgressRow[]>([]);
	let error = $state('');
	let view = $state<'month' | 'year'>('month');
	let exporting = $state(false);
	let exportError = $state('');

	// Fresh data at click time, so the backup is never stale.
	async function exportCsv() {
		exporting = true;
		exportError = '';
		try {
			const [b, logs] = await Promise.all([listBooks(), listAllLogs()]);
			downloadCsv(`good-pages-${localToday()}.csv`, toCsv(b, logs));
		} catch (e) {
			exportError = (e as Error).message;
		} finally {
			exporting = false;
		}
	}

	Promise.all([listBooks(), listProgress()])
		.then(([b, d]) => {
			days = d;
			books = b.filter((x): x is StartedBook => x.status !== 'up_next');
		})
		.catch((e) => (error = (e as Error).message));

	const months = $derived(books ? monthly(books, days) : []);
	const years = $derived(books ? yearly(books, days) : []);
	const best = $derived(bestDay(days));
	const perBookStats = $derived(books ? perBook(books, days, localToday()) : []);
	const allTime = $derived({
		finished: books?.filter((b) => b.status === 'finished').length ?? 0,
		pages: years.reduce((s, y) => s + y.pages, 0),
		days: years.reduce((s, y) => s + y.daysLogged, 0)
	});

	// The chart's range, remembered on this device.
	const RANGE_KEY = 'pgr-stats-range';
	let range = $state<ChartRange>(
		(() => {
			try {
				const v = localStorage.getItem(RANGE_KEY);
				if (v === 'week' || v === 'month' || v === '6m' || v === 'all') return v;
			} catch {
				/* storage blocked: use the default */
			}
			return '6m';
		})()
	);
	$effect(() => {
		try {
			localStorage.setItem(RANGE_KEY, range);
		} catch {
			/* not remembered this time */
		}
	});
	const chartData = $derived(chartSeries(range, days, months, years, localToday()));
	const rows = $derived(view === 'month' ? months : years);
	const fmtNum = (n: number) => n.toLocaleString();
	// Year in Pages: this year, plus past years with a finished book.
	const thisYear = Number(localToday().slice(0, 4));
	// No link to an empty recap: this year shows only once something is finished or logged.
	const hasThisYear = $derived(
		years.some((y) => Number(y.period) === thisYear && (y.booksFinished > 0 || y.daysLogged > 0))
	);
	const pastYears = $derived(
		years
			.filter((y) => y.booksFinished > 0 && Number(y.period) < thisYear)
			.map((y) => Number(y.period))
	);
</script>

<header class="stats-bar">
	<h1 class="page-title">Stats</h1>
	<a class="challenges-link" href="/challenges">Challenges →</a>
</header>

{#if error}
	<Alert variant="danger">{error}</Alert>
{:else if !books}
	<Spinner label="Loading stats" />
{:else}
	<StatisticGroup label="All time" columns={2} variant="cards">
		<StatisticGroup.Statistic label="Books finished" value={allTime.finished} />
		<StatisticGroup.Statistic label="Pages read" value={allTime.pages} />
		<StatisticGroup.Statistic label="Days logged" value={allTime.days} />
		<StatisticGroup.Statistic
			label="Best day"
			value={best ? `${best.pages} pages` : '–'}
			caption={best ? formatDate(best.date) : undefined}
		/>
	</StatisticGroup>

	{#if hasThisYear || pastYears.length}
		<section class="year-in-pages">
			{#if hasThisYear}
				<a class="year-link" href={`/year/${thisYear}`}>Your {thisYear} in Pages →</a>
			{/if}
			{#if pastYears.length}
				<p class="past-years">
					Past years:
					{#each pastYears as y, i (y)}{i ? ' · ' : ''}<a href={`/year/${y}`}>{y}</a>{/each}
				</p>
			{/if}
		</section>
	{/if}

	{#if months.length}
		<section class="chart-section">
			<SegmentedControl
				id="chart-range"
				label="Chart period"
				labelVisible={false}
				selectionMode="single"
				bind:value={range}
				fullWidth
			>
				<Segment value="week">Week</Segment>
				<Segment value="month">Month</Segment>
				<Segment value="6m">6 months</Segment>
				<Segment value="all">All</Segment>
			</SegmentedControl>
			<PagesChart data={chartData} />
		</section>
	{/if}

	<section>
		<h2>Summary</h2>
		<SegmentedControl
			id="period"
			label="Group by"
			labelVisible={false}
			selectionMode="single"
			bind:value={view}
		>
			<Segment value="month">Monthly</Segment>
			<Segment value="year">Yearly</Segment>
		</SegmentedControl>
		<Table
			caption={view === 'month' ? 'Monthly summary' : 'Yearly summary'}
			density="condensed"
			fit
			stackBelow={false}
		>
			<Table.Header>
				<Table.Row>
					<Table.HeaderCell>{view === 'month' ? 'Month' : 'Year'}</Table.HeaderCell>
					<Table.HeaderCell align="right">Books</Table.HeaderCell>
					<Table.HeaderCell align="right">Pages</Table.HeaderCell>
					<Table.HeaderCell align="right">Days</Table.HeaderCell>
					<Table.HeaderCell align="right">Avg/day</Table.HeaderCell>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as r (r.period)}
					<Table.Row>
						<Table.Cell>{view === 'month' ? formatMonthShort(r.period) : r.period}</Table.Cell>
						<Table.Cell align="right">{r.booksFinished}</Table.Cell>
						<Table.Cell align="right">{fmtNum(r.pages)}</Table.Cell>
						<Table.Cell align="right">{r.days ?? ''}</Table.Cell>
						<Table.Cell align="right">{r.avgPagesPerDay?.toFixed(1) ?? ''}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table>
	</section>

	<section>
		<h2>Per book</h2>
		<Table caption="Per book" density="condensed" fit>
			<Table.Header>
				<Table.Row>
					<Table.HeaderCell>Book</Table.HeaderCell>
					<Table.HeaderCell>Started</Table.HeaderCell>
					<Table.HeaderCell>Finished</Table.HeaderCell>
					<Table.HeaderCell align="right">Days</Table.HeaderCell>
					<Table.HeaderCell align="right">%/day</Table.HeaderCell>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each perBookStats as b (b.id)}
					<Table.Row>
						<Table.Cell as="th"><a href={`/book/${b.id}`}>{b.title}</a></Table.Cell>
						<Table.Cell>{formatDate(b.startedOn)}</Table.Cell>
						<Table.Cell>
							{b.finishedOn
								? formatDate(b.finishedOn)
								: b.status === 'abandoned'
									? 'Abandoned'
									: 'Reading'}
						</Table.Cell>
						<Table.Cell align="right">{b.daysTaken ?? '–'}</Table.Cell>
						<Table.Cell align="right">{pct(b.avgPercentPerDay, 1)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table>
	</section>
	<section class="export write-only" id="backup">
		<h2>Backup</h2>
		<p class="muted">
			Download every book and log as a CSV you can open in Numbers, Excel or Google Sheets.
		</p>
		<Button
			variant="secondary"
			fullWidth
			loading={exporting}
			label="Export CSV"
			onclick={exportCsv}
		/>
		{#if exportError}<Alert variant="danger">{exportError}</Alert>{/if}
	</section>
{/if}

<style>
	.stats-bar {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
	}
	.challenges-link {
		color: var(--cinder-accent-text);
		font-weight: 600;
		text-decoration: none;
	}
	section {
		display: grid;
		gap: 0.75rem;
		margin-top: 1.5rem;
	}
	a {
		color: inherit;
	}
	.year-in-pages {
		gap: 0.25rem;
	}
	.year-link {
		color: var(--cinder-accent-text);
		font-weight: 700;
		font-size: 1.05rem;
		text-decoration: none;
	}
	.past-years {
		margin: 0;
		color: var(--cinder-text-muted);
		font-size: 0.9rem;
	}
	.export p {
		margin: 0;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
</style>

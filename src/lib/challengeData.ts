/** Everything challenge progress needs, loaded together. */
import { listBooks, listChallenges, listProgress, listPrompts, type Book } from './data.ts';
import {
	PROMPTS_ENABLED,
	progressOf,
	stateOf,
	type Challenge,
	type ChallengeProgress,
	type Prompt
} from './challenges.ts';
import { localToday } from './progress.ts';

export interface ChallengeData {
	books: Book[];
	days: { book_id: string; logged_on: string; pages: number | null }[];
	challenges: Challenge[];
	prompts: Prompt[];
}

export async function loadChallengeData(): Promise<ChallengeData> {
	const [books, days, challenges, prompts] = await Promise.all([
		listBooks(),
		listProgress(),
		listChallenges(),
		listPrompts()
	]);
	return { books, days, challenges, prompts };
}

export interface ChallengeWithProgress {
	challenge: Challenge;
	progress: ChallengeProgress;
}

/** Progress for every challenge, grouped: active (soonest ending first), upcoming, past. */
export function withProgress(data: ChallengeData, today = localToday()) {
	const shown = PROMPTS_ENABLED
		? data.challenges
		: data.challenges.filter((c) => c.kind !== 'checklist');
	const all = shown.map((challenge) => ({
		challenge,
		progress: progressOf(
			challenge,
			data.books,
			data.days,
			data.prompts.filter((p) => p.challenge_id === challenge.id),
			today
		)
	}));
	const by = (s: string) => all.filter((x) => stateOf(x.challenge, today) === s);
	return {
		active: by('active').sort((a, b) => a.challenge.ends_on.localeCompare(b.challenge.ends_on)),
		upcoming: by('upcoming').sort((a, b) =>
			a.challenge.starts_on.localeCompare(b.challenge.starts_on)
		),
		past: by('ended').sort((a, b) => b.challenge.ends_on.localeCompare(a.challenge.ends_on))
	};
}

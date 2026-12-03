/** A starting point for someone's display name: their email before the @, tidied. */
export function nameFromEmail(email: string | null | undefined): string {
	const local = (email ?? '').split('@')[0].split('+')[0];
	const words = local.split(/[._-]+/).filter(Boolean);
	return words
		.map((w) => w.replace(/\d+$/, ''))
		.filter(Boolean)
		.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
		.join(' ')
		.slice(0, 60);
}

export function cleanName(name: string): string | null {
	const n = name.trim().replace(/\s+/g, ' ').slice(0, 60);
	return n || null;
}

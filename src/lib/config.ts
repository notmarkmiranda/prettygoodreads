/** Who runs this Good Pages, for the sign-ups-paused note and feedback emails. */
export const OWNER_NAME = 'Mark';
export const CONTACT_EMAIL = 'markmiranda@sent.com';

/** An email to the owner for feedback, with a few prompts to fill in. */
export const FEEDBACK_HREF = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Good Pages feedback')}&body=${encodeURIComponent(
	"What's working well:\n\n\nWhat's annoying or confusing:\n\n\nWhat I wish it did:\n\n"
)}`;

/** The address people should share. Links made while testing locally keep the local address. */
export const SITE_ORIGIN = 'https://goodpages.app';
export function shareOrigin(host: string = location.hostname, origin: string = location.origin) {
	return host === 'localhost' || host === '127.0.0.1' ? origin : SITE_ORIGIN;
}

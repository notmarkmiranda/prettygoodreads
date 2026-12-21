/** Who runs this Good Pages, for the invite-only sign-in message. */
export const OWNER_NAME = 'Mark';
export const CONTACT_EMAIL = 'markmiranda@sent.com';

/** An email to the owner for feedback, with a few prompts to fill in. */
export const FEEDBACK_HREF = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Good Pages feedback')}&body=${encodeURIComponent(
	"What's working well:\n\n\nWhat's annoying or confusing:\n\n\nWhat I wish it did:\n\n"
)}`;

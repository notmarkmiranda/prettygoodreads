// Add someone to Good Pages by email, for the owner's admin page.
//
// Called by the app with the owner's sign-in token and an email. Only Mark's
// account (OWNER_ID, which must also be in reading.admins) gets through. If no
// account has that email, it creates one (confirmed, no email sent); either way
// it gives the account a reading.settings row, which makes it a Good Pages user
// (sign-in only lets existing accounts in, and the admin page lists people with
// a settings row). The person then signs in at goodpages.app with an email code.
//
// The auth project is shared with another app, so an existing account there
// just gets added to Good Pages; nothing outside the reading schema changes.
// Uses the project's built-in service role (Supabase provides it to functions;
// it never reaches the app).
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
	'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { ...CORS, 'Content-Type': 'application/json' }
	});

// The one account allowed to add people: Mark, the app's owner.
const OWNER_ID = '1ea4a59d-029a-4faa-9994-a3ae95d1dc5a';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Find an existing account by email (the admin API has no lookup by email). */
async function findUser(email: string) {
	for (let page = 1; page <= 50; page++) {
		const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
		if (error) throw error;
		const hit = data.users.find((u) => u.email?.toLowerCase() === email);
		if (hit) return hit;
		if (data.users.length < 200) return null;
	}
	return null;
}

Deno.serve(async (req) => {
	if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
	if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

	const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
	const { data: caller, error: callerError } = await admin.auth.getUser(token);
	if (callerError || !caller.user) return json({ error: 'Not signed in' }, 401);
	if (caller.user.id !== OWNER_ID) return json({ error: 'Not authorized' }, 403);

	// Also on the admin list, read with the caller's own sign-in (RLS shows them
	// their own admins row; the service role has no grant on reading.admins).
	const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
		auth: { persistSession: false },
		global: { headers: { Authorization: `Bearer ${token}` } }
	});
	const { data: isAdmin } = await asCaller
		.schema('reading')
		.from('admins')
		.select('user_id')
		.eq('user_id', caller.user.id)
		.maybeSingle();
	if (!isAdmin) return json({ error: 'Not authorized' }, 403);

	let email = '';
	try {
		email = String((await req.json())?.email ?? '')
			.trim()
			.toLowerCase();
	} catch {
		/* handled below */
	}
	if (!EMAIL.test(email) || email.length > 254)
		return json({ error: 'Enter a valid email address' }, 400);

	try {
		let user = await findUser(email);
		let created = false;
		if (!user) {
			const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
			if (error || !data.user) return json({ error: error?.message ?? 'Could not add them' }, 500);
			user = data.user;
			created = true;
		}

		const { data: existing } = await admin
			.schema('reading')
			.from('settings')
			.select('user_id')
			.eq('user_id', user.id)
			.maybeSingle();
		if (existing) return json({ status: 'already', email });

		const { error: insertError } = await admin
			.schema('reading')
			.from('settings')
			.insert({ user_id: user.id });
		if (insertError) return json({ error: insertError.message }, 500);

		console.log(
			`add-user: ${caller.user.id} added ${user.id} (${created ? 'new' : 'existing'} account)`
		);
		return json({ status: created ? 'created' : 'added', email });
	} catch (e) {
		return json({ error: (e as Error).message }, 500);
	}
});

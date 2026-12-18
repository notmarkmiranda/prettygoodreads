// "Act as" for the Good Pages admin.
//
// Called by the app with the owner's sign-in token and a target user id. Only
// Mark's account (OWNER_ID, which must also be in reading.admins) gets through,
// and only for Good Pages users. It returns a one-time sign-in token for the
// target, like an admin console's "sign in as user". The app exchanges it
// (auth.verifyOtp) for a normal session as that person, so every read and
// write goes through the person's own RLS. No email is sent.
//
// Uses the project's built-in service role (Supabase provides it to functions;
// it never reaches the app).
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const reading = () => admin.schema('reading');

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

// The one account allowed to act as others: Mark, the app's owner. Pinned here so
// adding someone to reading.admins later never grants this.
const OWNER_ID = '1ea4a59d-029a-4faa-9994-a3ae95d1dc5a';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
	if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
	if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

	const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
	const { data: caller, error: callerError } = await admin.auth.getUser(token);
	if (callerError || !caller.user) return json({ error: 'Not signed in' }, 401);

	if (caller.user.id !== OWNER_ID) return json({ error: 'Not authorized' }, 403);

	let target = '';
	try {
		target = String((await req.json())?.user_id ?? '');
	} catch {
		/* handled below */
	}
	if (!UUID.test(target)) return json({ error: 'Missing user' }, 400);
	if (target === caller.user.id) return json({ error: "That's you" }, 400);

	// Also on the admin list. Read with the caller's own sign-in (RLS shows them
	// their own admins row); the service role has no grant on reading.admins.
	const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
		auth: { persistSession: false },
		global: { headers: { Authorization: `Bearer ${token}` } }
	});
	const { data: isAdmin, error: adminError } = await asCaller
		.schema('reading')
		.from('admins')
		.select('user_id')
		.eq('user_id', caller.user.id)
		.maybeSingle();
	if (adminError) console.error(`act-as: admin check failed: ${adminError.message}`);
	if (!isAdmin) return json({ error: 'Not authorized' }, 403);

	// Only Good Pages users (the auth project is shared with another app).
	const { data: member } = await reading()
		.from('settings')
		.select('user_id')
		.eq('user_id', target)
		.maybeSingle();
	if (!member) return json({ error: 'Not a Good Pages user' }, 404);

	const { data: person, error: personError } = await admin.auth.admin.getUserById(target);
	if (personError || !person.user?.email) return json({ error: 'User not found' }, 404);

	const { data: link, error: linkError } = await admin.auth.admin.generateLink({
		type: 'magiclink',
		email: person.user.email
	});
	if (linkError || !link.properties?.hashed_token)
		return json({ error: linkError?.message ?? 'Could not sign in as them' }, 500);

	console.log(`act-as: admin ${caller.user.id} -> ${target}`);

	return json({ token_hash: link.properties.hashed_token, email: person.user.email });
});

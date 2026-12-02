// One-time bootstrap: creates the first L0 (platform admin) login.
// Usage:  node --env-file=.env.local scripts/create-platform-admin.mjs <loginId> "<Full Name>" <password>
import { createClient } from "@supabase/supabase-js";

const [loginIdRaw, fullName, password] = process.argv.slice(2);
if (!loginIdRaw || !fullName || !password) {
  console.error('Usage: node --env-file=.env.local scripts/create-platform-admin.mjs <loginId> "<Full Name>" <password>');
  process.exit(1);
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters");
  process.exit(1);
}

const loginId = loginIdRaw.trim().toLowerCase();
if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(loginId)) {
  console.error("Login ID must be 3-32 chars: a-z, 0-9, dot, dash, underscore");
  process.exit(1);
}

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: existing } = await admin.from("profiles").select("id").ilike("login_id", loginId).maybeSingle();
if (existing) {
  console.error(`Login ID "${loginId}" already exists.`);
  process.exit(1);
}

const { data, error } = await admin.auth.admin.createUser({
  email: `${loginId}@login.invalid`,
  password,
  email_confirm: true,
});
if (error) {
  console.error("Could not create auth user:", error.message);
  process.exit(1);
}

const { error: profileError } = await admin.from("profiles").insert({
  id: data.user.id,
  login_id: loginId,
  full_name: fullName,
  is_platform_admin: true,
  must_change_password: true,
});
if (profileError) {
  await admin.auth.admin.deleteUser(data.user.id);
  console.error("Could not create profile:", profileError.message);
  process.exit(1);
}

console.log(`Platform admin created. Sign in with login ID "${loginId}" and the password you chose (you will be asked to change it).`);

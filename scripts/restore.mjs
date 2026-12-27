// Restores a backup made by scripts/backup.mjs into an EMPTY Supabase project.
// Steps (see docs/DEPLOY.md): 1) create the new project  2) npm run db:push  3) npm run restore -- <backup folder>
// Usage: node --env-file=.env.local scripts/restore.mjs <backup-folder> [--check | --rehearse]
//   --check     only verifies the backup files are intact
//   --rehearse  runs the whole restore inside a transaction and ROLLS IT BACK (safe on a live database; proves the restore works)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const dir = process.argv[2];
const checkOnly = process.argv.includes("--check");
const rehearse = process.argv.includes("--rehearse");
if (!dir || !fs.existsSync(path.join(dir, "manifest.json"))) { console.error("Give the backup folder (it must contain manifest.json)"); process.exit(1); }
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));

// 1) verify the backup is intact
let bad = 0;
for (const [t, sum] of Object.entries(manifest.checksums)) {
  const data = fs.readFileSync(path.join(dir, `${t}.json`));
  const ok = crypto.createHash("sha256").update(data).digest("hex") === sum && JSON.parse(data).length === manifest.tables[t];
  if (!ok) { console.error(`  CORRUPT: ${t}`); bad++; }
}
if (bad) { console.error(`${bad} table file(s) do not match the manifest. Do not restore from this backup.`); process.exit(1); }
console.log(`Backup is intact (${Object.keys(manifest.tables).length} tables, made ${manifest.createdAt}).`);
if (checkOnly) process.exit(0);

const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const existing = (await client.query("select count(*)::int as n from public.organizations")).rows[0].n;
if (existing > 0 && !process.argv.includes("--force") && !rehearse) {
  console.error(`The target already has ${existing} organization(s). Restore only into an empty project (or pass --force).`);
  process.exit(1);
}

await client.query("begin");
try {
  // Constraints and triggers are paused while rows go back in, so order does not matter and receipt numbers,
  // audit rows and history are restored exactly as they were rather than regenerated.
  await client.query("set local session_replication_role = replica");
  const order = [...Object.keys(manifest.tables).filter((t) => t.startsWith("auth.")), ...Object.keys(manifest.tables).filter((t) => t.startsWith("public."))];
  for (const t of order) {
    const rows = JSON.parse(fs.readFileSync(path.join(dir, `${t}.json`), "utf8"));
    if (!rows.length) continue;
    const [schema, name] = t.split(".");
    const cols = (await client.query(
      "select column_name from information_schema.columns where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' and (identity_generation is null or identity_generation <> 'ALWAYS' or true) order by ordinal_position", [schema, name])).rows
      .map((r) => `"${r.column_name}"`);
    const present = new Set(Object.keys(rows[0]).map((k) => `"${k}"`));
    const use = cols.filter((c) => present.has(c)).join(", ");
    for (let i = 0; i < rows.length; i += 1000) {
      await client.query(
        `insert into ${schema}."${name}" (${use}) overriding system value select ${use} from jsonb_populate_recordset(null::${schema}."${name}", $1::jsonb)
         on conflict do nothing`, [JSON.stringify(rows.slice(i, i + 1000))]);
    }
    console.log(`  restored ${t}: ${rows.length}`);
  }
  await client.query(rehearse ? "rollback" : "commit");
} catch (e) {
  await client.query("rollback");
  console.error("Restore failed and was rolled back:", e.message);
  process.exit(1);
}
await client.end();
if (rehearse) { console.log("Rehearsal finished: every table restored without errors, and everything was rolled back."); process.exit(0); }

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const attachments = JSON.parse(fs.readFileSync(path.join(dir, "public.attachments.json"), "utf8"));
let uploaded = 0;
for (const a of attachments) {
  const file = path.join(dir, "files", a.storage_path);
  if (!fs.existsSync(file)) continue;
  const { error } = await admin.storage.from("attachments").upload(a.storage_path, fs.readFileSync(file), { contentType: a.mime_type, upsert: true });
  if (error) console.error(`  could not upload ${a.storage_path}: ${error.message}`); else uploaded++;
}
const qrDir = path.join(dir, "payment-qr"); // not there in older backups
for (const f of fs.existsSync(qrDir) ? fs.readdirSync(qrDir) : []) {
  const { error } = await admin.storage.from("payment-qr").upload(f, fs.readFileSync(path.join(qrDir, f)), { contentType: "image/jpeg", upsert: true });
  if (error) console.error(`  could not upload QR picture ${f}: ${error.message}`);
}
console.log(`Restore complete. ${uploaded}/${attachments.length} files uploaded.`);
